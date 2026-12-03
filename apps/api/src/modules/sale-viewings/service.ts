import { ApiError } from "@cral/types";
import type { Knex } from "knex";
import { z } from "zod";
import { db } from "../../db/client.js";
import { generateId } from "../../lib/ids.js";
import { writeAuditEntry } from "../../lib/audit.js";
import { isUniqueViolation } from "../../lib/pg-errors.js";
import { notify } from "../../lib/notifications.js";
import { nairobiDayKey, nairobiDayStartUtc } from "../../lib/dates.js";
import { assertNotSample } from "../../lib/sample-listings.js";
import { decodeCursor, encodeCursor } from "../../lib/pagination.js";
import { enqueueNotificationDelivery, enqueueRenterNotificationDelivery } from "../../jobs/notification-delivery.js";
import { getOrCreateMerchant, type RequestContext } from "../merchant/service.js";
import { basePublicSaleQuery } from "../sale-listings/public.js";

/**
 * Viewing requests for cars for sale (Phase 6 CS3c,
 * docs/plans/buy-and-sell-cars.md "How a viewing works",
 * docs/decisions/car-sales.md "Viewings").
 *
 * The load-bearing rule: **a phone number is only ever in a response once
 * the viewing is `confirmed`** - the buyer's to the seller, the seller's to
 * the buyer. `serializeFor` is the one place that decides it.
 *
 * Every state change is a conditional update on the status read, with its
 * `audit_log` row and `notify()` in the same transaction; delivery is
 * enqueued after the commit. A buyer is emailed at each step and texted
 * only on a confirmation; the seller follows their own "New booking
 * request" alert settings.
 */

export const SLOTS = ["morning", "afternoon", "evening"] as const;
export const VIEWING_STATUSES = ["requested", "confirmed", "declined", "cancelled", "lapsed", "done"] as const;
type ViewingStatus = (typeof VIEWING_STATUSES)[number];
const OPEN: ViewingStatus[] = ["requested", "confirmed"];

/** Unanswered this long, a request lapses. */
export const LAPSE_DAYS = 7;
/** How far ahead a buyer may ask, and a seller may book. */
const MAX_AHEAD_DAYS = 30;
const DAY_MS = 86_400_000;
const ONE_OPEN_INDEX = "sale_viewings_one_open";

export const RequestViewingSchema = z.object({
  preferred_day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a day."),
  preferred_slot: z.enum(SLOTS),
  message: z.string().trim().max(500).nullable().optional(),
});
export const ConfirmViewingSchema = z.object({
  scheduled_at: z.coerce.date(),
  place: z.string().trim().min(2, "Say where the buyer should come.").max(160),
});
export const DeclineViewingSchema = z.object({ reason: z.string().trim().min(2, "Give the buyer a short reason.").max(300) });
export const CancelViewingSchema = z.object({ reason: z.string().trim().max(300).nullable().optional() });

export interface SaleViewingRow {
  id: string;
  sale_listing_id: string;
  merchant_id: string;
  buyer_user_id: string;
  status: ViewingStatus;
  preferred_day: Date | string;
  preferred_slot: (typeof SLOTS)[number];
  message: string | null;
  scheduled_at: Date | null;
  place: string | null;
  decline_reason: string | null;
  cancelled_by: "buyer" | "seller" | "system" | null;
  cancel_reason: string | null;
  responded_at: Date | null;
  closed_at: Date | null;
  // CS3d: the after-viewing questions.
  asked_at: Date | null;
  buyer_answer: "bought" | "deciding" | "not_bought" | null;
  buyer_answered_at: Date | null;
  buyer_reasked_at: Date | null;
  seller_answer: "sold" | "available" | null;
  seller_answered_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export interface Party {
  listing: { id: string; ref: string; make: string; model: string; year: number; county: string; status: string };
  merchant: { id: string; user_id: string; owner_type: string; first_name: string | null; surname: string | null; company_name: string | null; trading_name: string | null };
  sellerPhone: string | null;
  buyer: { full_name: string; phone: string | null };
}

export function fail(status: number, code: string, message: string, field?: string): never {
  throw new ApiError({ status, type: status === 404 ? "not_found" : status === 409 ? "conflict" : "validation_error", code, message, ...(field ? { field } : {}) });
}

// A `date` column comes back from node-pg as local midnight, so read its
// local parts rather than converting the instant.
const pad = (n: number) => String(n).padStart(2, "0");
const dayKey = (d: Date | string) =>
  typeof d === "string" ? d.slice(0, 10) : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const firstName = (full: string) => full.trim().split(/\s+/)[0] || "A buyer";
export const carName = (l: Party["listing"]) => `${l.make} ${l.model} ${l.year}`;

/** The seller as a buyer sees them once confirmed: "Jane W." or a trading name. */
export function sellerName(m: Party["merchant"]): string {
  if (m.owner_type === "company") return m.trading_name || m.company_name || "The dealer";
  const initial = m.surname?.trim()[0];
  return [m.first_name, initial ? `${initial}.` : null].filter(Boolean).join(" ") || "The seller";
}

export async function partiesFor(rows: SaleViewingRow[], trx: Knex | Knex.Transaction = db): Promise<Map<string, Party>> {
  const out = new Map<string, Party>();
  if (!rows.length) return out;
  const listings = await trx("sale_listings as l")
    .join("merchants as m", "m.id", "l.merchant_id")
    .join("users as mu", "mu.id", "m.user_id")
    .whereIn("l.id", [...new Set(rows.map((r) => r.sale_listing_id))])
    .select(
      "l.id", "l.ref", "l.make", "l.model", "l.year", "l.county", "l.status",
      "m.id as m_id", "m.user_id as m_user_id", "m.owner_type", "m.first_name", "m.surname", "m.company_name", "m.trading_name",
      "mu.phone as seller_phone",
    );
  const byListing = new Map(listings.map((l: Record<string, unknown>) => [l.id as string, l]));
  const buyers = await trx("users").whereIn("id", [...new Set(rows.map((r) => r.buyer_user_id))]).select("id", "full_name", "phone");
  const byBuyer = new Map(buyers.map((u: { id: string; full_name: string; phone: string | null }) => [u.id, u]));
  for (const r of rows) {
    const l = byListing.get(r.sale_listing_id) as Record<string, unknown> | undefined;
    const b = byBuyer.get(r.buyer_user_id);
    if (!l || !b) continue;
    out.set(r.id, {
      listing: { id: l.id as string, ref: l.ref as string, make: l.make as string, model: l.model as string, year: l.year as number, county: l.county as string, status: l.status as string },
      merchant: {
        id: l.m_id as string, user_id: l.m_user_id as string, owner_type: l.owner_type as string,
        first_name: l.first_name as string | null, surname: l.surname as string | null,
        company_name: l.company_name as string | null, trading_name: l.trading_name as string | null,
      },
      sellerPhone: (l.seller_phone as string | null) ?? null,
      buyer: { full_name: b.full_name, phone: b.phone },
    });
  }
  return out;
}

/** The one place a phone number can enter a response: only when `confirmed`. */
export function serializeFor(viewer: "buyer" | "seller" | "ops", r: SaleViewingRow, p: Party) {
  const confirmed = r.status === "confirmed";
  return {
    id: r.id,
    status: r.status,
    listing: { id: p.listing.id, ref: p.listing.ref, title: carName(p.listing), county: p.listing.county },
    preferred_day: dayKey(r.preferred_day),
    preferred_slot: r.preferred_slot,
    message: r.message,
    scheduled_at: r.scheduled_at ? r.scheduled_at.toISOString() : null,
    place: r.place,
    decline_reason: r.decline_reason,
    cancelled_by: r.cancelled_by,
    cancel_reason: r.cancel_reason,
    lapses_at: r.status === "requested" ? new Date(r.created_at.getTime() + LAPSE_DAYS * DAY_MS).toISOString() : null,
    created_at: r.created_at.toISOString(),
    responded_at: r.responded_at ? r.responded_at.toISOString() : null,
    // CS3d: the after-viewing answers. Each side sees both; that is what a dispute is about.
    asked_at: r.asked_at ? r.asked_at.toISOString() : null,
    buyer_answer: r.buyer_answer,
    seller_answer: r.seller_answer,
    ...(viewer !== "seller"
      ? { seller: { name: confirmed || viewer === "ops" ? sellerName(p.merchant) : firstOrTrading(p.merchant), phone: confirmed && viewer === "buyer" ? p.sellerPhone : null } }
      : {}),
    ...(viewer !== "buyer"
      ? { buyer: { name: confirmed || viewer === "ops" ? p.buyer.full_name : firstName(p.buyer.full_name), phone: confirmed && viewer === "seller" ? p.buyer.phone : null } }
      : {}),
  };
}

function firstOrTrading(m: Party["merchant"]): string {
  return m.owner_type === "company" ? m.trading_name || m.company_name || "The dealer" : m.first_name || "The seller";
}

export async function serializeMany(viewer: "buyer" | "seller" | "ops", rows: SaleViewingRow[]) {
  const parties = await partiesFor(rows);
  return rows.flatMap((r) => {
    const p = parties.get(r.id);
    return p ? [serializeFor(viewer, r, p)] : [];
  });
}

export async function audit(trx: Knex.Transaction, actorId: string | null, actorType: "user" | "system", action: string, v: { id: string; sale_listing_id: string }, ctx: RequestContext | null, after: object) {
  await writeAuditEntry(trx, {
    actorId,
    actorType,
    action,
    entityType: "sale_viewing",
    entityId: v.id,
    after: { sale_listing_id: v.sale_listing_id, ...after },
    requestId: ctx?.requestId ?? null,
    ip: ctx?.ip ?? null,
  });
}

export interface Outbox {
  merchant: Array<{ merchantId: string; ids: string[] }>;
  buyerFull: string[];
  buyerEmail: string[];
}
export const newOutbox = (): Outbox => ({ merchant: [], buyerFull: [], buyerEmail: [] });

export async function flush(o: Outbox): Promise<void> {
  for (const m of o.merchant) await enqueueNotificationDelivery(m.merchantId, m.ids);
  await enqueueRenterNotificationDelivery(o.buyerFull);
  await enqueueRenterNotificationDelivery(o.buyerEmail, { emailOnly: true });
}

export async function tellBuyer(trx: Knex.Transaction, o: Outbox, r: SaleViewingRow, p: Party, title: string, body: string, sms = false) {
  const id = await notify(trx, { userId: r.buyer_user_id, category: "booking", title, body, ref: p.listing.ref, subjectType: "sale_viewing", subjectId: r.id });
  (sms ? o.buyerFull : o.buyerEmail).push(id);
}

export async function tellSeller(trx: Knex.Transaction, o: Outbox, r: SaleViewingRow, p: Party, title: string, body: string) {
  const id = await notify(trx, { merchantId: r.merchant_id, category: "booking", title, body, ref: p.listing.ref, subjectType: "sale_listing", subjectId: r.sale_listing_id });
  o.merchant.push({ merchantId: r.merchant_id, ids: [id] });
}

// ---------------------------------------------------------------------
// Buyer
// ---------------------------------------------------------------------

export async function requestViewing(userId: string, listingId: string, input: z.infer<typeof RequestViewingSchema>, ctx: RequestContext) {
  const listing = (await basePublicSaleQuery().where("l.id", listingId).first("l.id", "l.merchant_id", "m.user_id as m_user_id")) as
    | { id: string; merchant_id: string; m_user_id: string }
    | undefined;
  if (!listing) fail(404, "sale_listing_not_found", "That car isn't for sale any more.");
  await assertNotSample([listing.merchant_id]);
  if (listing.m_user_id === userId) fail(409, "own_listing", "This is your own listing.");

  const account = await db("users").where({ id: userId }).first("phone", "phone_verified");
  if (!account?.phone) fail(422, "phone_required", "Add the phone number the seller should reach you on.", "phone");
  if (!account.phone_verified) fail(422, "phone_verification_required", "Confirm your phone number. The seller gets it once they confirm a viewing.", "phone");

  const today = nairobiDayKey(new Date());
  const last = nairobiDayKey(new Date(Date.now() + MAX_AHEAD_DAYS * DAY_MS));
  if (input.preferred_day < today || input.preferred_day > last) {
    fail(422, "preferred_day_out_of_range", `Pick a day between today and ${MAX_AHEAD_DAYS} days from now.`, "preferred_day");
  }

  const id = generateId("saleViewing");
  const now = new Date();
  const outbox = newOutbox();
  try {
    await db.transaction(async (trx) => {
      const [row] = (await trx("sale_viewings")
        .insert({
          id,
          sale_listing_id: listing.id,
          merchant_id: listing.merchant_id,
          buyer_user_id: userId,
          status: "requested",
          preferred_day: input.preferred_day,
          preferred_slot: input.preferred_slot,
          message: input.message?.trim() || null,
          created_at: now,
          updated_at: now,
        })
        .returning("*")) as SaleViewingRow[];
      await audit(trx, userId, "user", "sale_viewing.requested", row!, ctx, { preferred_day: input.preferred_day, preferred_slot: input.preferred_slot });
      const p = (await partiesFor([row!], trx)).get(id)!;
      await tellSeller(
        trx,
        outbox,
        row!,
        p,
        `Viewing request: ${carName(p.listing)}`,
        `${firstName(p.buyer.full_name)} would like to see it on ${input.preferred_day}, ${input.preferred_slot}. Confirm a time and place or decline.`,
      );
    });
  } catch (err) {
    if (isUniqueViolation(err, ONE_OPEN_INDEX)) {
      fail(409, "viewing_already_requested", "You already have a viewing request open for this car. See it under My viewings.");
    }
    throw err;
  }
  await flush(outbox);
  return getMyViewing(userId, id);
}

const ListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().optional(),
});
export { ListQuerySchema as ViewingListQuerySchema };

export async function page(q: Knex.QueryBuilder, limit: number, cursor?: string) {
  if (cursor) {
    const c = decodeCursor(cursor);
    if (c) q.whereRaw("(v.created_at < ?::timestamptz or (v.created_at = ?::timestamptz and v.id < ?))", [c.v, c.v, c.id]);
  }
  const rows = (await q.orderBy("v.created_at", "desc").orderBy("v.id", "desc").limit(limit + 1)) as SaleViewingRow[];
  const has_more = rows.length > limit;
  const data = has_more ? rows.slice(0, limit) : rows;
  const last = data[data.length - 1];
  return { data, has_more, next_cursor: has_more && last ? encodeCursor({ v: last.created_at.toISOString(), id: last.id }) : null };
}

export async function listMyViewings(userId: string, q: z.infer<typeof ListQuerySchema>) {
  const res = await page(db("sale_viewings as v").where("v.buyer_user_id", userId).select("v.*"), q.limit, q.cursor);
  return { ...res, data: await serializeMany("buyer", res.data) };
}

export async function getMyViewing(userId: string, id: string) {
  const row = await db<SaleViewingRow>("sale_viewings").where({ id, buyer_user_id: userId }).first();
  if (!row) fail(404, "sale_viewing_not_found", "That viewing request isn't on your account.");
  return (await serializeMany("buyer", [row]))[0]!;
}

export async function cancelMyViewing(userId: string, id: string, input: z.infer<typeof CancelViewingSchema>, ctx: RequestContext) {
  const row = await db<SaleViewingRow>("sale_viewings").where({ id, buyer_user_id: userId }).first();
  if (!row) fail(404, "sale_viewing_not_found", "That viewing request isn't on your account.");
  await cancel(row, "buyer", userId, input.reason ?? null, ctx);
  return getMyViewing(userId, id);
}

// ---------------------------------------------------------------------
// Seller
// ---------------------------------------------------------------------

async function ownViewing(userId: string, id: string): Promise<SaleViewingRow> {
  const merchant = await getOrCreateMerchant(userId);
  const row = await db<SaleViewingRow>("sale_viewings").where({ id, merchant_id: merchant.id }).first();
  if (!row) fail(404, "sale_viewing_not_found", "That viewing request isn't on your account.");
  return row;
}

async function sellerView(userId: string, id: string) {
  const row = await ownViewing(userId, id);
  return (await serializeMany("seller", [row]))[0]!;
}

export async function listListingViewings(userId: string, listingId: string) {
  const merchant = await getOrCreateMerchant(userId);
  const listing = await db("sale_listings").where({ id: listingId, merchant_id: merchant.id }).first("id");
  if (!listing) fail(404, "sale_listing_not_found", "That listing isn't on your account.");
  const rows = (await db("sale_viewings").where({ sale_listing_id: listingId }).orderBy("created_at", "desc").select("*")) as SaleViewingRow[];
  return { data: await serializeMany("seller", rows) };
}

/** Requests waiting for this merchant's answer, per listing: the list badge and the nav count. */
export async function waitingCounts(merchantId: string): Promise<Map<string, number>> {
  const rows = (await db("sale_viewings")
    .where({ merchant_id: merchantId, status: "requested" })
    .select("sale_listing_id")
    .count("id as n")
    .groupBy("sale_listing_id")) as unknown as { sale_listing_id: string; n: string }[];
  return new Map(rows.map((r) => [r.sale_listing_id, Number(r.n)]));
}

export async function confirmViewing(userId: string, id: string, input: z.infer<typeof ConfirmViewingSchema>, ctx: RequestContext) {
  const row = await ownViewing(userId, id);
  if (row.status !== "requested") fail(409, "sale_viewing_not_open", "This request was already answered or closed.");
  const at = input.scheduled_at;
  if (at.getTime() < Date.now() || at.getTime() > Date.now() + MAX_AHEAD_DAYS * DAY_MS) {
    fail(422, "scheduled_at_out_of_range", `Pick a time from now up to ${MAX_AHEAD_DAYS} days ahead.`, "scheduled_at");
  }
  const outbox = newOutbox();
  await db.transaction(async (trx) => {
    const now = new Date();
    const [updated] = (await trx("sale_viewings")
      .where({ id, status: "requested" })
      .update({ status: "confirmed", scheduled_at: at, place: input.place, responded_at: now, updated_at: now })
      .returning("*")) as SaleViewingRow[];
    if (!updated) fail(409, "sale_viewing_not_open", "This request was already answered or closed.");
    await audit(trx, userId, "user", "sale_viewing.confirmed", updated, ctx, { scheduled_at: at.toISOString(), place: input.place });
    const p = (await partiesFor([updated], trx)).get(id)!;
    const when = at.toLocaleString("en-KE", { timeZone: "Africa/Nairobi", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    await tellBuyer(
      trx,
      outbox,
      updated,
      p,
      `Viewing confirmed: ${carName(p.listing)}`,
      `${when}, ${input.place}. ${sellerName(p.merchant)}'s number is on My viewings. Bring a mechanic, and never pay to hold a car.`,
      true,
    );
  });
  await flush(outbox);
  return sellerView(userId, id);
}

export async function declineViewing(userId: string, id: string, input: z.infer<typeof DeclineViewingSchema>, ctx: RequestContext) {
  const row = await ownViewing(userId, id);
  if (row.status !== "requested") fail(409, "sale_viewing_not_open", "This request was already answered or closed.");
  const outbox = newOutbox();
  await db.transaction(async (trx) => {
    const now = new Date();
    const [updated] = (await trx("sale_viewings")
      .where({ id, status: "requested" })
      .update({ status: "declined", decline_reason: input.reason, responded_at: now, closed_at: now, updated_at: now })
      .returning("*")) as SaleViewingRow[];
    if (!updated) fail(409, "sale_viewing_not_open", "This request was already answered or closed.");
    await audit(trx, userId, "user", "sale_viewing.declined", updated, ctx, { reason: input.reason });
    const p = (await partiesFor([updated], trx)).get(id)!;
    await tellBuyer(trx, outbox, updated, p, `Viewing declined: ${carName(p.listing)}`, `The seller said: ${input.reason}`);
  });
  await flush(outbox);
  return sellerView(userId, id);
}

export async function sellerCancelViewing(userId: string, id: string, input: z.infer<typeof CancelViewingSchema>, ctx: RequestContext) {
  const row = await ownViewing(userId, id);
  await cancel(row, "seller", userId, input.reason ?? null, ctx);
  return sellerView(userId, id);
}

/** Either side cancels an open request or a confirmed viewing; the other is told. */
async function cancel(row: SaleViewingRow, by: "buyer" | "seller", userId: string, reason: string | null, ctx: RequestContext) {
  if (!OPEN.includes(row.status)) fail(409, "sale_viewing_not_open", "This viewing is already closed.");
  if (by === "seller" && row.status !== "confirmed") fail(409, "sale_viewing_not_confirmed", "Decline the request instead.");
  const outbox = newOutbox();
  await db.transaction(async (trx) => {
    const now = new Date();
    const [updated] = (await trx("sale_viewings")
      .where({ id: row.id, status: row.status })
      .update({ status: "cancelled", cancelled_by: by, cancel_reason: reason?.trim() || null, closed_at: now, updated_at: now })
      .returning("*")) as SaleViewingRow[];
    if (!updated) fail(409, "sale_viewing_not_open", "This viewing changed. Reload and try again.");
    await audit(trx, userId, "user", "sale_viewing.cancelled", updated, ctx, { by, from: row.status, reason });
    const p = (await partiesFor([updated], trx)).get(row.id)!;
    const why = reason?.trim() ? ` Reason: ${reason.trim()}` : "";
    if (by === "buyer") {
      await tellSeller(trx, outbox, updated, p, `Viewing cancelled: ${carName(p.listing)}`, `${firstName(p.buyer.full_name)} cancelled.${why}`);
    } else {
      await tellBuyer(trx, outbox, updated, p, `Viewing cancelled: ${carName(p.listing)}`, `The seller cancelled the viewing.${why}`);
    }
  });
  await flush(outbox);
}

// ---------------------------------------------------------------------
// System: a listing closes, and the sweep
// ---------------------------------------------------------------------

/**
 * Closes every open request on a listing that was sold, withdrawn or taken
 * down, inside that change's own transaction, and tells each buyer.
 * Returns the buyer notification ids: the caller enqueues them (email
 * only) after its commit.
 */
export async function closeOpenViewingsForListing(trx: Knex.Transaction, listingId: string, why: "sold" | "withdrawn" | "taken_down"): Promise<string[]> {
  const now = new Date();
  const closed = (await trx("sale_viewings")
    .where({ sale_listing_id: listingId })
    .whereIn("status", OPEN)
    .update({ status: "cancelled", cancelled_by: "system", cancel_reason: `listing_${why}`, closed_at: now, updated_at: now })
    .returning("*")) as SaleViewingRow[];
  if (!closed.length) return [];
  const parties = await partiesFor(closed, trx);
  const outbox = newOutbox();
  for (const r of closed) {
    await audit(trx, null, "system", "sale_viewing.closed", r, null, { why });
    const p = parties.get(r.id);
    if (!p) continue;
    const body =
      why === "sold" ? "The seller marked this car as sold." : why === "withdrawn" ? "The seller took this car off sale." : "This listing was taken down.";
    await tellBuyer(trx, outbox, r, p, `Viewing closed: ${carName(p.listing)}`, `${body} Your viewing request is closed.`);
  }
  return outbox.buyerEmail;
}

export async function enqueueClosedViewingEmails(ids: string[]): Promise<void> {
  await enqueueRenterNotificationDelivery(ids, { emailOnly: true });
}

/**
 * Lapses requests unanswered for `LAPSE_DAYS`, and marks confirmed
 * viewings `done` once their Nairobi day has passed. Nobody clicks "done".
 */
export async function sweepSaleViewings(now = new Date()): Promise<{ lapsed: number; done: number }> {
  const outbox = newOutbox();
  const cutoff = new Date(now.getTime() - LAPSE_DAYS * DAY_MS);
  let lapsed = 0;
  await db.transaction(async (trx) => {
    const rows = (await trx("sale_viewings")
      .where({ status: "requested" })
      .where("created_at", "<=", cutoff)
      .update({ status: "lapsed", closed_at: now, updated_at: now })
      .returning("*")) as SaleViewingRow[];
    lapsed = rows.length;
    const parties = await partiesFor(rows, trx);
    for (const r of rows) {
      await audit(trx, null, "system", "sale_viewing.lapsed", r, null, {});
      const p = parties.get(r.id);
      if (p) await tellBuyer(trx, outbox, r, p, `No answer: ${carName(p.listing)}`, `The seller didn't answer in ${LAPSE_DAYS} days, so your request has closed. Other cars are on CRAL.`);
    }
  });
  const done = await db.transaction(async (trx) => {
    const rows = (await trx("sale_viewings")
      .where({ status: "confirmed" })
      .where("scheduled_at", "<", nairobiDayStartUtc(now))
      .update({ status: "done", closed_at: now, updated_at: now })
      .returning("*")) as SaleViewingRow[];
    for (const r of rows) await audit(trx, null, "system", "sale_viewing.done", r, null, {});
    return rows.length;
  });
  await flush(outbox);
  return { lapsed, done };
}

// ---------------------------------------------------------------------
// Ops (read-only)
// ---------------------------------------------------------------------

export const AdminViewingQuerySchema = ListQuerySchema.extend({
  status: z.enum(VIEWING_STATUSES).optional(),
  waiting_over_hours: z.coerce.number().int().min(1).max(24 * 30).optional(),
});

export async function adminListViewings(q: z.infer<typeof AdminViewingQuerySchema>) {
  const qb = db("sale_viewings as v").select("v.*");
  if (q.waiting_over_hours) {
    qb.where("v.status", "requested").where("v.created_at", "<=", new Date(Date.now() - q.waiting_over_hours * 3_600_000));
  } else if (q.status) {
    qb.where("v.status", q.status);
  }
  const [counts] = await db("sale_viewings")
    .select(
      db.raw("count(*) filter (where status = 'requested')::int as requested"),
      db.raw("count(*) filter (where status = 'requested' and created_at <= ?)::int as waiting_over_24h", [new Date(Date.now() - DAY_MS)]),
      db.raw("count(*) filter (where status = 'confirmed')::int as confirmed"),
    );
  const res = await page(qb, q.limit, q.cursor);
  return { ...res, data: await serializeMany("ops", res.data), counts };
}
