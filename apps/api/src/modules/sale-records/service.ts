import type { Knex } from "knex";
import { z } from "zod";
import { db } from "../../db/client.js";
import { generateId } from "../../lib/ids.js";
import { writeAuditEntry } from "../../lib/audit.js";
import { isUniqueViolation } from "../../lib/pg-errors.js";
import { notify } from "../../lib/notifications.js";
import { decodeCursor, encodeCursor } from "../../lib/pagination.js";
import { countWaiting, type InboxCount } from "../../lib/inbox-count.js";
import { enqueueNotificationDelivery } from "../../jobs/notification-delivery.js";
import { raiseSaleFee, voidSaleFeeInvoice } from "../sale-fees/service.js";
import { getOrCreateMerchant, type RequestContext } from "../merchant/service.js";
import {
  audit as auditViewing,
  carName,
  closeOpenViewingsForListing,
  enqueueClosedViewingEmails,
  fail,
  flush,
  newOutbox,
  partiesFor,
  serializeMany,
  tellBuyer,
  tellSeller,
  type Outbox,
  type Party,
  type SaleViewingRow,
} from "../sale-viewings/service.js";

/**
 * Who bought the car (Phase 6 CS3d, docs/plans/buy-and-sell-cars.md "From
 * viewing to sold, and the fee", docs/decisions/car-sales.md "Sales").
 *
 * The rules this file carries:
 * - **Either yes records the sale.** The buyer's "I bought it" counts even
 *   on a withdrawn listing, so a seller can't dodge CS3e's fee by
 *   withdrawing. The seller's "sold to them" or "Mark sold" counts too.
 * - **A disagreement holds the listing** (`held`, hidden from buyers) and
 *   marks the record `disputed` for Ops, who record or dismiss it with a
 *   note. Dismissing puts the listing back as it was.
 * - One record per listing that isn't dismissed (partial unique index).
 *
 * Every change is conditional, audited in its transaction, and tells the
 * other side; delivery is enqueued after the commit.
 */

export const BUYER_ANSWERS = ["bought", "deciding", "not_bought"] as const;
export const SELLER_ANSWERS = ["sold", "available"] as const;
export const BuyerAnswerSchema = z.object({ answer: z.enum(BUYER_ANSWERS) });
export const SellerAnswerSchema = z.object({ answer: z.enum(SELLER_ANSWERS) });
export const DecideSaleSchema = z.object({
  action: z.enum(["record", "dismiss"]),
  note: z.string().trim().min(2, "Write what you found.").max(500),
});
export const AdminRecordQuerySchema = z.object({
  status: z.enum(["disputed", "recorded", "dismissed", "all"]).default("disputed"),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().optional(),
});

/** A sale can be recorded on a listing in one of these. */
const SELLABLE = ["live", "paused", "withdrawn"];
const ACTIVE = ["recorded", "disputed"];
/** The buyer is asked once more this long after "still deciding". */
const REASK_DAYS = 7;
const DAY_MS = 86_400_000;

type RecordSource = "seller_marked" | "seller_answered" | "buyer_answered";
export interface SaleRecordRow {
  id: string;
  sale_listing_id: string;
  merchant_id: string;
  buyer_user_id: string | null;
  sale_viewing_id: string | null;
  source: RecordSource;
  status: "recorded" | "disputed" | "dismissed";
  asking_price_amount: string | number;
  asking_price_currency: string;
  listing_status_before: string;
  disputed_by: "buyer" | "seller" | null;
  disputed_at: Date | null;
  decided_by: string | null;
  decided_at: Date | null;
  decision_note: string | null;
  created_at: Date;
  updated_at: Date;
}

interface ListingRow {
  id: string;
  merchant_id: string;
  status: string;
  ref: string;
  make: string;
  model: string;
  year: number;
  asking_price_amount: string | number;
  asking_price_currency: string;
}

const LISTING_COLS = ["id", "merchant_id", "status", "ref", "make", "model", "year", "asking_price_amount", "asking_price_currency"];
const title = (l: Pick<ListingRow, "make" | "model" | "year">) => `${l.make} ${l.model} ${l.year}`;

async function lockListing(trx: Knex.Transaction, id: string): Promise<ListingRow> {
  const l = (await trx("sale_listings").where({ id }).forUpdate().first(LISTING_COLS)) as ListingRow | undefined;
  if (!l) fail(404, "sale_listing_not_found", "That listing isn't on CRAL any more.");
  return l;
}

async function activeRecord(trx: Knex.Transaction, listingId: string): Promise<SaleRecordRow | undefined> {
  return (await trx("sale_records").where({ sale_listing_id: listingId }).whereIn("status", ACTIVE).forUpdate().first()) as SaleRecordRow | undefined;
}

async function moveListing(trx: Knex.Transaction, l: ListingRow, from: string, to: string): Promise<void> {
  const now = new Date();
  const n = await trx("sale_listings")
    .where({ id: l.id, status: from })
    .update({ status: to, updated_at: now, ...(to === "sold" ? { sold_at: now } : {}) });
  if (!n) fail(409, "sale_listing_changed", "This listing changed. Reload and try again.");
  l.status = to;
}

async function auditRecord(
  trx: Knex.Transaction,
  actor: { id: string | null; type: "user" | "admin" | "system" },
  action: string,
  listingId: string,
  after: object,
  ctx: RequestContext | null,
) {
  await writeAuditEntry(trx, {
    actorId: actor.id,
    actorType: actor.type,
    action,
    entityType: "sale_listing",
    entityId: listingId,
    after,
    requestId: ctx?.requestId ?? null,
    ip: ctx?.ip ?? null,
  });
}

/**
 * Write the sale. `recorded` moves the listing to sold and closes its open
 * viewing requests; `disputed` holds it. Returns the record and the buyer
 * emails to send for the closed requests.
 */
export async function insertSaleRecord(
  trx: Knex.Transaction,
  l: ListingRow,
  input: {
    buyerUserId: string | null;
    viewingId: string | null;
    source: RecordSource;
    status: "recorded" | "disputed";
    disputedBy?: "buyer" | "seller";
    statusBefore?: string;
    moveListing?: boolean;
  },
  actor: { id: string | null; type: "user" | "admin" | "system" },
  ctx: RequestContext | null,
): Promise<{ record: SaleRecordRow; closedEmails: string[] }> {
  const before = input.statusBefore ?? l.status;
  const now = new Date();
  let record: SaleRecordRow;
  try {
    [record] = (await trx("sale_records")
      .insert({
        id: generateId("saleRecord"),
        sale_listing_id: l.id,
        merchant_id: l.merchant_id,
        buyer_user_id: input.buyerUserId,
        sale_viewing_id: input.viewingId,
        source: input.source,
        status: input.status,
        asking_price_amount: l.asking_price_amount,
        asking_price_currency: l.asking_price_currency,
        listing_status_before: before,
        ...(input.status === "disputed" ? { disputed_by: input.disputedBy, disputed_at: now } : {}),
      })
      .returning("*")) as [SaleRecordRow];
  } catch (err) {
    if (isUniqueViolation(err)) fail(409, "sale_already_recorded", "A sale is already recorded for this car.");
    throw err;
  }
  if (input.moveListing !== false) await moveListing(trx, l, before, input.status === "recorded" ? "sold" : "held");
  const closedEmails = input.status === "recorded" ? await closeOpenViewingsForListing(trx, l.id, "sold") : [];
  // CS3e: a recorded sale is invoiced (no-op while the fee bands aren't agreed).
  if (input.status === "recorded") await raiseSaleFee(trx, record, l);
  await auditRecord(trx, actor, `sale_record.${input.status}`, l.id, { record_id: record.id, source: input.source, buyer_user_id: input.buyerUserId, listing_status_before: before }, ctx);
  return { record, closedEmails };
}

/** An existing recorded sale becomes disputed: the listing is held. */
async function disputeRecord(trx: Knex.Transaction, rec: SaleRecordRow, l: ListingRow, by: "buyer" | "seller", actorId: string, ctx: RequestContext) {
  const now = new Date();
  const n = await trx("sale_records").where({ id: rec.id, status: "recorded" }).update({ status: "disputed", disputed_by: by, disputed_at: now, updated_at: now });
  if (!n) fail(409, "sale_record_changed", "This sale changed. Reload and try again.");
  if (l.status === "sold") await moveListing(trx, l, "sold", "held");
  rec.status = "disputed";
  await voidSaleFeeInvoice(trx, rec.id, `The sale was disputed by the ${by}.`);
  await auditRecord(trx, { id: actorId, type: "user" }, "sale_record.disputed", l.id, { record_id: rec.id, by }, ctx);
}

const HOLD_BODY = "You and the other side answered differently, so the listing is hidden for now. CRAL's team will call you both and decide.";

// ---------------------------------------------------------------------
// The buyer: "Did you buy it?"
// ---------------------------------------------------------------------

export async function answerAsBuyer(userId: string, viewingId: string, input: z.infer<typeof BuyerAnswerSchema>, ctx: RequestContext) {
  const outbox = newOutbox();
  let closed: string[] = [];
  const row = await db.transaction(async (trx) => {
    const v = (await trx("sale_viewings").where({ id: viewingId, buyer_user_id: userId }).forUpdate().first()) as SaleViewingRow | undefined;
    if (!v) fail(404, "sale_viewing_not_found", "That viewing request isn't on your account.");
    if (v.status !== "done") fail(409, "sale_viewing_not_done", "You can answer once the viewing day has passed.");
    const now = new Date();
    const [updated] = (await trx("sale_viewings")
      .where({ id: v.id })
      .update({ buyer_answer: input.answer, buyer_answered_at: now, updated_at: now })
      .returning("*")) as [SaleViewingRow];
    await auditViewing(trx, userId, "user", "sale_viewing.buyer_answered", v, ctx, { answer: input.answer });
    const p = (await partiesFor([updated], trx)).get(v.id)!;
    const l = await lockListing(trx, v.sale_listing_id);
    const rec = await activeRecord(trx, l.id);

    if (input.answer === "bought") {
      if (rec) {
        // Someone else is on the record: Ops sorts out who bought it.
        if (rec.buyer_user_id !== userId && rec.status === "recorded") {
          await disputeRecord(trx, rec, l, "buyer", userId, ctx);
          await tellSeller(trx, outbox, v, p, `CRAL will call you about the ${carName(p.listing)}`, HOLD_BODY);
          await tellBuyer(trx, outbox, v, p, `CRAL will call you about the ${carName(p.listing)}`, HOLD_BODY);
        }
      } else if (SELLABLE.includes(l.status)) {
        const disputed = v.seller_answer === "available";
        const r = await insertSaleRecord(
          trx,
          l,
          { buyerUserId: userId, viewingId: v.id, source: "buyer_answered", status: disputed ? "disputed" : "recorded", ...(disputed ? { disputedBy: "seller" as const } : {}) },
          { id: userId, type: "user" },
          ctx,
        );
        closed = r.closedEmails;
        if (disputed) {
          await tellSeller(trx, outbox, v, p, `CRAL will call you about the ${carName(p.listing)}`, HOLD_BODY);
          await tellBuyer(trx, outbox, v, p, `CRAL will call you about the ${carName(p.listing)}`, HOLD_BODY);
        } else {
          await tellSeller(
            trx, outbox, v, p,
            `Sale recorded: ${carName(p.listing)}`,
            `${p.buyer.full_name} says they bought it, so CRAL has marked it sold. If that's not right, answer "Still available" on the listing.`,
          );
          await tellBuyer(trx, outbox, v, p, `Sale recorded: ${carName(p.listing)}`, "Thanks for telling us. Remember to do the logbook transfer together on the NTSA portal.");
        }
      }
    } else if (input.answer === "not_bought" && rec && rec.buyer_user_id === userId && rec.status === "recorded" && rec.source !== "buyer_answered") {
      // The seller named this buyer; the buyer says no.
      await disputeRecord(trx, rec, l, "buyer", userId, ctx);
      await tellSeller(trx, outbox, v, p, `CRAL will call you about the ${carName(p.listing)}`, HOLD_BODY);
      await tellBuyer(trx, outbox, v, p, `CRAL will call you about the ${carName(p.listing)}`, HOLD_BODY);
    }
    return updated;
  });
  await flush(outbox);
  await enqueueClosedViewingEmails(closed);
  return (await serializeMany("buyer", [row]))[0]!;
}

// ---------------------------------------------------------------------
// The seller: "Did you sell it to them?"
// ---------------------------------------------------------------------

export async function answerAsSeller(userId: string, viewingId: string, input: z.infer<typeof SellerAnswerSchema>, ctx: RequestContext) {
  const merchant = await getOrCreateMerchant(userId);
  const outbox = newOutbox();
  let closed: string[] = [];
  const row = await db.transaction(async (trx) => {
    const v = (await trx("sale_viewings").where({ id: viewingId, merchant_id: merchant.id }).forUpdate().first()) as SaleViewingRow | undefined;
    if (!v) fail(404, "sale_viewing_not_found", "That viewing request isn't on your account.");
    if (v.status !== "done") fail(409, "sale_viewing_not_done", "You can answer once the viewing day has passed.");
    const now = new Date();
    const [updated] = (await trx("sale_viewings")
      .where({ id: v.id })
      .update({ seller_answer: input.answer, seller_answered_at: now, updated_at: now })
      .returning("*")) as [SaleViewingRow];
    await auditViewing(trx, userId, "user", "sale_viewing.seller_answered", v, ctx, { answer: input.answer });
    const p = (await partiesFor([updated], trx)).get(v.id)!;
    const l = await lockListing(trx, v.sale_listing_id);
    const rec = await activeRecord(trx, l.id);

    if (input.answer === "sold") {
      if (!rec) {
        if (!SELLABLE.includes(l.status)) fail(409, "sale_listing_not_sellable", "This listing can't be marked sold.");
        const r = await insertSaleRecord(trx, l, { buyerUserId: v.buyer_user_id, viewingId: v.id, source: "seller_answered", status: "recorded" }, { id: userId, type: "user" }, ctx);
        closed = r.closedEmails;
        await tellBuyer(trx, outbox, v, p, `Sale recorded: ${carName(p.listing)}`, "The seller says they sold it to you. If that's not right, answer \"No\" in My viewings.");
      } else if (rec.buyer_user_id !== v.buyer_user_id) {
        fail(409, "sale_already_recorded", "A sale is already recorded for this car.");
      } else if (rec.status === "disputed" && rec.disputed_by === "seller") {
        // The seller now agrees with the buyer: the sale stands.
        await trx("sale_records").where({ id: rec.id, status: "disputed" }).update({ status: "recorded", disputed_by: null, disputed_at: null, updated_at: now });
        if (l.status === "held") await moveListing(trx, l, "held", "sold");
        closed = await closeOpenViewingsForListing(trx, l.id, "sold");
        await raiseSaleFee(trx, rec, l);
        await auditRecord(trx, { id: userId, type: "user" }, "sale_record.recorded", l.id, { record_id: rec.id, source: "seller_answered" }, ctx);
      }
    } else if (rec && rec.buyer_user_id === v.buyer_user_id && rec.status === "recorded" && rec.source === "buyer_answered") {
      // The buyer said they bought it; the seller says it's still for sale.
      await disputeRecord(trx, rec, l, "seller", userId, ctx);
      await tellBuyer(trx, outbox, v, p, `CRAL will call you about the ${carName(p.listing)}`, HOLD_BODY);
      await tellSeller(trx, outbox, v, p, `CRAL will call you about the ${carName(p.listing)}`, HOLD_BODY);
    }
    return updated;
  });
  await flush(outbox);
  await enqueueClosedViewingEmails(closed);
  return (await serializeMany("seller", [row]))[0]!;
}

/**
 * "Mark sold" names who bought it (called inside `setSaleStatus`, after it
 * has moved the listing to sold): a buyer who viewed the car, or nobody
 * for "someone else".
 */
export async function recordMarkedSold(
  trx: Knex.Transaction,
  listingId: string,
  statusBefore: string,
  buyerViewingId: string | null,
  userId: string,
  ctx: RequestContext,
): Promise<string[]> {
  const l = await lockListing(trx, listingId);
  let buyer: string | null = null;
  const outbox = newOutbox();
  let v: SaleViewingRow | undefined;
  if (buyerViewingId) {
    v = (await trx("sale_viewings").where({ id: buyerViewingId, sale_listing_id: listingId }).whereIn("status", ["confirmed", "done"]).first()) as SaleViewingRow | undefined;
    if (!v) fail(422, "buyer_viewing_invalid", "Pick a buyer who viewed this car, or \"someone else\".", "buyer_viewing_id");
    buyer = v.buyer_user_id;
    // They met (or were about to): the viewing is done, so the open-request
    // close below leaves it alone and the buyer can still answer "No".
    const now = new Date();
    [v] = (await trx("sale_viewings")
      .where({ id: v.id })
      .update({ status: "done", closed_at: v.closed_at ?? now, asked_at: now, seller_answer: "sold", seller_answered_at: now, updated_at: now })
      .returning("*")) as [SaleViewingRow];
  }
  const r = await insertSaleRecord(trx, l, { buyerUserId: buyer, viewingId: v?.id ?? null, source: "seller_marked", status: "recorded", statusBefore, moveListing: false }, { id: userId, type: "user" }, ctx);
  if (v) {
    const p = (await partiesFor([v], trx)).get(v.id);
    if (p) await tellBuyer(trx, outbox, v, p, `Sale recorded: ${carName(p.listing)}`, "The seller says they sold it to you. If that's not right, answer \"No\" in My viewings.");
  }
  return [...r.closedEmails, ...outbox.buyerEmail];
}

/** The sale on one of the merchant's listings, for its page. */
export async function getListingSale(userId: string, listingId: string) {
  const merchant = await getOrCreateMerchant(userId);
  const l = await db("sale_listings").where({ id: listingId, merchant_id: merchant.id }).first("id");
  if (!l) fail(404, "sale_listing_not_found", "That listing isn't on your account.");
  const rec = (await db("sale_records").where({ sale_listing_id: listingId }).whereIn("status", ACTIVE).first()) as SaleRecordRow | undefined;
  if (!rec) return { sale: null };
  const buyer = rec.buyer_user_id ? await db("users").where({ id: rec.buyer_user_id }).first("full_name") : null;
  return {
    sale: {
      id: rec.id,
      status: rec.status,
      source: rec.source,
      buyer_name: buyer?.full_name ?? null,
      disputed_by: rec.disputed_by,
      created_at: rec.created_at.toISOString(),
    },
  };
}

// ---------------------------------------------------------------------
// The sweep: ask both sides the day after the viewing
// ---------------------------------------------------------------------

export async function askAfterViewings(now = new Date()): Promise<{ asked: number; reasked: number }> {
  const outbox = newOutbox();
  let asked = 0;
  let reasked = 0;
  await db.transaction(async (trx) => {
    const rows = (await trx("sale_viewings").where({ status: "done" }).whereNull("asked_at").update({ asked_at: now, updated_at: now }).returning("*")) as SaleViewingRow[];
    const parties = await partiesFor(rows, trx);
    for (const v of rows) {
      const p = parties.get(v.id);
      // Sold to someone, or off CRAL: nothing to ask.
      if (!p || !SELLABLE.includes(p.listing.status)) continue;
      asked++;
      await tellBuyer(trx, outbox, v, p, `Did you buy the ${carName(p.listing)}?`, "Tell us in My viewings: you bought it, you're still deciding, or you didn't.");
      await tellSeller(trx, outbox, v, p, `Did you sell the ${carName(p.listing)} to ${p.buyer.full_name}?`, "Answer on the listing: sold to them, or still available.");
      await auditViewing(trx, null, "system", "sale_viewing.asked", v, null, {});
    }

    const again = (await trx("sale_viewings")
      .where({ status: "done", buyer_answer: "deciding" })
      .whereNull("buyer_reasked_at")
      .where("buyer_answered_at", "<=", new Date(now.getTime() - REASK_DAYS * DAY_MS))
      .update({ buyer_reasked_at: now, updated_at: now })
      .returning("*")) as SaleViewingRow[];
    const againParties = await partiesFor(again, trx);
    for (const v of again) {
      const p = againParties.get(v.id);
      if (!p || !SELLABLE.includes(p.listing.status)) continue;
      reasked++;
      await tellBuyer(trx, outbox, v, p, `Still thinking about the ${carName(p.listing)}?`, "If you bought it, tell us in My viewings. We won't ask again.");
    }
  });
  await flush(outbox);
  return { asked, reasked };
}

// ---------------------------------------------------------------------
// Ops: disputes
// ---------------------------------------------------------------------

function serializeAdmin(r: SaleRecordRow & Record<string, unknown>) {
  const disputed = r.status === "disputed";
  return {
    id: r.id,
    status: r.status,
    source: r.source,
    disputed_by: r.disputed_by,
    listing: { id: r.sale_listing_id, ref: r.l_ref as string, title: title({ make: r.l_make as string, model: r.l_model as string, year: r.l_year as number }), status: r.l_status as string, county: r.l_county as string },
    asking_price: { amount: Number(r.asking_price_amount), currency: r.asking_price_currency },
    // Ops calls both sides on a dispute, so only then are the phones here.
    seller: { name: r.m_owner_type === "company" ? (r.m_company as string) || (r.m_trading as string) : [r.m_first, r.m_surname].filter(Boolean).join(" "), phone: disputed ? ((r.m_phone as string | null) ?? null) : null },
    buyer: r.buyer_user_id ? { name: r.b_name as string, phone: disputed ? ((r.b_phone as string | null) ?? null) : null } : null,
    viewing: r.sale_viewing_id
      ? { id: r.sale_viewing_id, scheduled_at: r.v_scheduled ? (r.v_scheduled as Date).toISOString() : null, buyer_answer: r.v_buyer_answer as string | null, seller_answer: r.v_seller_answer as string | null }
      : null,
    created_at: r.created_at.toISOString(),
    disputed_at: r.disputed_at ? r.disputed_at.toISOString() : null,
    decided_at: r.decided_at ? r.decided_at.toISOString() : null,
    decision_note: r.decision_note,
  };
}

function adminQuery(trx: Knex | Knex.Transaction = db) {
  return trx("sale_records as r")
    .join("sale_listings as l", "l.id", "r.sale_listing_id")
    .join("merchants as m", "m.id", "r.merchant_id")
    .join("users as mu", "mu.id", "m.user_id")
    .leftJoin("users as b", "b.id", "r.buyer_user_id")
    .leftJoin("sale_viewings as v", "v.id", "r.sale_viewing_id")
    .select(
      "r.*",
      "l.ref as l_ref", "l.make as l_make", "l.model as l_model", "l.year as l_year", "l.status as l_status", "l.county as l_county",
      "m.owner_type as m_owner_type", "m.company_name as m_company", "m.trading_name as m_trading", "m.first_name as m_first", "m.surname as m_surname",
      "mu.phone as m_phone", "b.full_name as b_name", "b.phone as b_phone",
      "v.scheduled_at as v_scheduled", "v.buyer_answer as v_buyer_answer", "v.seller_answer as v_seller_answer",
    );
}

/**
 * Ops Inbox (O2e): disputed sales waiting on a reviewer, the same rows
 * `adminListRecords` counts as `counts.disputed` (its default view). Oldest:
 * when the sale was disputed (else created, for rows written before the
 * `disputed_at` column existed).
 */
export function countDisputedSaleRecords(): Promise<InboxCount> {
  return countWaiting(db("sale_records").where("status", "disputed"), "coalesce(disputed_at, created_at)");
}

export async function adminListRecords(q: z.infer<typeof AdminRecordQuerySchema>) {
  const qb = adminQuery();
  if (q.status !== "all") qb.where("r.status", q.status);
  if (q.cursor) {
    const c = decodeCursor(q.cursor);
    if (c) qb.whereRaw("(r.created_at < ?::timestamptz or (r.created_at = ?::timestamptz and r.id < ?))", [c.v, c.v, c.id]);
  }
  const rows = (await qb.orderBy("r.created_at", "desc").orderBy("r.id", "desc").limit(q.limit + 1)) as Array<SaleRecordRow & Record<string, unknown>>;
  const has_more = rows.length > q.limit;
  const data = has_more ? rows.slice(0, q.limit) : rows;
  const last = data[data.length - 1];
  const [counts] = await db("sale_records").select(
    db.raw("count(*) filter (where status = 'disputed')::int as disputed"),
    db.raw("count(*) filter (where status = 'recorded')::int as recorded"),
  );
  return {
    data: data.map(serializeAdmin),
    has_more,
    next_cursor: has_more && last ? encodeCursor({ v: last.created_at.toISOString(), id: last.id }) : null,
    counts,
  };
}

export async function decideSaleRecord(
  id: string,
  input: z.infer<typeof DecideSaleSchema>,
  admin: { adminId: string; requestId: string | null; ip: string | null },
) {
  const ctx = { requestId: admin.requestId, ip: admin.ip } as RequestContext;
  const merchantNotes: Array<{ merchantId: string; ids: string[] }> = [];
  const buyerOut: Outbox = newOutbox();
  let closed: string[] = [];
  await db.transaction(async (trx) => {
    const rec = (await trx("sale_records").where({ id }).forUpdate().first()) as SaleRecordRow | undefined;
    if (!rec) fail(404, "sale_record_not_found", "That sale isn't on CRAL.");
    if (rec.status !== "disputed") fail(409, "sale_record_not_disputed", "Someone already decided this. Reload the list.");
    const l = await lockListing(trx, rec.sale_listing_id);
    const now = new Date();
    const to = input.action === "record" ? "recorded" : "dismissed";
    await trx("sale_records").where({ id, status: "disputed" }).update({ status: to, decided_by: admin.adminId, decided_at: now, decision_note: input.note, updated_at: now });
    if (input.action === "record") {
      if (l.status === "held") await moveListing(trx, l, "held", "sold");
      closed = await closeOpenViewingsForListing(trx, l.id, "sold");
      await raiseSaleFee(trx, rec, l);
    } else {
      await voidSaleFeeInvoice(trx, rec.id, "Ops found no sale.");
    }
    if (input.action !== "record" && l.status === "held") {
      await moveListing(trx, l, "held", SELLABLE.includes(rec.listing_status_before) ? rec.listing_status_before : "paused");
    }
    await auditRecord(trx, { id: admin.adminId, type: "admin" }, `sale_record.${input.action === "record" ? "upheld" : "dismissed"}`, l.id, { record_id: id, note: input.note }, ctx);

    const head = input.action === "record" ? `CRAL recorded the sale: ${title(l)}` : `CRAL found no sale: ${title(l)}`;
    const sellerBody = input.action === "record" ? `${input.note}` : `${input.note} The listing is back as it was.`;
    merchantNotes.push({
      merchantId: l.merchant_id,
      ids: [await notify(trx, { merchantId: l.merchant_id, category: "booking", title: head, body: sellerBody, ref: l.ref, subjectType: "sale_listing", subjectId: l.id })],
    });
    if (rec.sale_viewing_id) {
      const v = (await trx("sale_viewings").where({ id: rec.sale_viewing_id }).first()) as SaleViewingRow | undefined;
      const p: Party | undefined = v ? (await partiesFor([v], trx)).get(v.id) : undefined;
      if (v && p) await tellBuyer(trx, buyerOut, v, p, head, input.note);
    }
  });
  for (const m of merchantNotes) await enqueueNotificationDelivery(m.merchantId, m.ids);
  await flush(buyerOut);
  await enqueueClosedViewingEmails(closed);
  const [row] = (await adminQuery().where("r.id", id)) as Array<SaleRecordRow & Record<string, unknown>>;
  return serializeAdmin(row!);
}
