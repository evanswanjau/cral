import type { Knex } from "knex";
import { z } from "zod";
import { ApiError, kes } from "@cral/types";
import { db } from "../../db/client.js";
import { generateId } from "../../lib/ids.js";
import { writeAuditEntry } from "../../lib/audit.js";
import { normalizePhone } from "../../lib/identifier.js";
import { getOrCreateMerchant, type RequestContext } from "../merchant/service.js";
import { startStkPush, type PaymentRequestRow } from "../payments/service.js";
import type { InvoiceRow } from "./service.js";

/**
 * Listing fees and paid boosts on cars for sale (Phase 6 CS4,
 * docs/decisions/car-sales.md "Listing fees and boosts"). Both are
 * invoices paid by M-Pesa through the shared settlement.
 *
 * - **Boost**: a live car shows first in the buy pages' "Boosted" strip,
 *   with the skewed boosted pill, for the days paid for. Prices are
 *   `platform_settings` `sales.boost_packages`, placeholders shipped with
 *   `agreed: false`: until the owner agrees them, no boost is offered.
 *   Only a settled payment creates a `sale_boosts` row, so the pill is
 *   never shown without a real payment behind it.
 * - **Listing fee**: `sales.listing_fee` (cents, 0 = off, the owner's
 *   launch call). When set, a listing is sent to CRAL only once its
 *   listing fee is paid (once per listing; a resubmission after changes
 *   doesn't charge again).
 */

const DAY_MS = 86_400_000;
/** An unpaid boost or listing fee invoice is voided after this. */
export const UNPAID_PURCHASE_HOURS = 24;

function fail(status: number, code: string, message: string, field?: string): never {
  throw new ApiError({
    status,
    type: status === 404 ? "not_found" : status === 409 ? "conflict" : "validation_error",
    code,
    message,
    ...(field ? { field } : {}),
  });
}

const shillings = (cents: number) => `KES ${Math.round(cents / 100).toLocaleString("en-KE")}`;
type AdminCtx = { adminId: string; requestId: string | null; ip: string | null };

// ---------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------

export interface BoostPackages {
  agreed: boolean;
  packages: Array<{ days: number; price_amount: number }>;
}

export const BoostPackagesSchema = z
  .object({
    agreed: z.boolean(),
    packages: z
      .array(z.object({ days: z.number().int().min(1).max(90), price_amount: z.number().int().positive() }))
      .min(1)
      .max(6),
  })
  .superRefine((v, ctx) => {
    const seen = new Set<number>();
    v.packages.forEach((p, i) => {
      if (seen.has(p.days)) ctx.addIssue({ code: "custom", path: ["packages", i, "days"], message: "Each package needs its own number of days." });
      seen.add(p.days);
      if (p.price_amount % 100 !== 0) ctx.addIssue({ code: "custom", path: ["packages", i, "price_amount"], message: "Prices are whole shillings." });
    });
  });

export async function getBoostPackages(trx: Knex | Knex.Transaction = db): Promise<BoostPackages> {
  const row = await trx<{ key: string; value: unknown }>("platform_settings").where({ key: "sales.boost_packages" }).first();
  const r = BoostPackagesSchema.safeParse(row?.value);
  return r.success ? { ...r.data, packages: [...r.data.packages].sort((a, b) => a.days - b.days) } : { agreed: false, packages: [] };
}

export function serializePackages(p: BoostPackages) {
  return { agreed: p.agreed, packages: p.packages.map((x) => ({ days: x.days, price: kes(x.price_amount) })) };
}

export async function putBoostPackages(input: z.infer<typeof BoostPackagesSchema>, admin: AdminCtx) {
  await db.transaction(async (trx) => {
    const before = await getBoostPackages(trx);
    const value = JSON.stringify(input);
    await trx("platform_settings").insert({ key: "sales.boost_packages", value }).onConflict("key").merge({ value });
    await writeAuditEntry(trx, {
      actorId: admin.adminId,
      actorType: "admin",
      action: "settings.sale_boost_packages_updated",
      entityType: "platform_setting",
      entityId: "sales.boost_packages",
      before: before as unknown as Record<string, unknown>,
      after: input as unknown as Record<string, unknown>,
      requestId: admin.requestId,
      ip: admin.ip,
    });
  });
  return serializePackages(await getBoostPackages());
}

/** The listing fee in cents; 0 means off. */
export async function getListingFee(trx: Knex | Knex.Transaction = db): Promise<number> {
  const row = await trx<{ key: string; value: unknown }>("platform_settings").where({ key: "sales.listing_fee" }).first();
  const n = Number(row?.value ?? 0);
  return Number.isInteger(n) && n > 0 ? n : 0;
}

export const ListingFeeSchema = z.object({
  amount: z
    .number()
    .int()
    .min(0)
    .max(1_000_000 * 100)
    .refine((n) => n % 100 === 0, "Whole shillings only."),
});

export async function putListingFee(input: z.infer<typeof ListingFeeSchema>, admin: AdminCtx) {
  await db.transaction(async (trx) => {
    const before = await getListingFee(trx);
    const value = JSON.stringify(input.amount);
    await trx("platform_settings").insert({ key: "sales.listing_fee", value }).onConflict("key").merge({ value });
    await writeAuditEntry(trx, {
      actorId: admin.adminId,
      actorType: "admin",
      action: "settings.sale_listing_fee_updated",
      entityType: "platform_setting",
      entityId: "sales.listing_fee",
      before: { amount: before },
      after: { amount: input.amount },
      requestId: admin.requestId,
      ip: admin.ip,
    });
  });
  return { amount: kes(await getListingFee()) };
}

// ---------------------------------------------------------------------
// Buying a boost
// ---------------------------------------------------------------------

export const BuyBoostSchema = z.object({ days: z.number().int().min(1).max(90), phone: z.string().min(9).max(15) });

/** Starts (or reuses) the M-Pesa prompt for an open purchase invoice. */
async function promptFor(inv: InvoiceRow, phone: string, userId: string, ctx: RequestContext) {
  const live = (await db("payment_requests").where({ invoice_id: inv.id }).whereIn("status", ["pending", "success"]).orderBy("created_at", "desc").first()) as
    | PaymentRequestRow
    | undefined;
  if (live?.status === "success") fail(409, "invoice_not_payable", "This is already paid.");
  if (live?.status === "pending" && live.expires_at.getTime() > Date.now()) {
    return { invoice_id: inv.id, payment_request_id: live.id, status: live.status };
  }
  const started = await startStkPush({ subject: { invoiceId: inv.id }, purpose: "invoice", amountCents: Number(inv.amount_amount), phone, ref: inv.ref, userId, ctx });
  return { invoice_id: inv.id, ...started };
}

export async function buyBoost(userId: string, listingId: string, input: z.infer<typeof BuyBoostSchema>, ctx: RequestContext) {
  const merchant = await getOrCreateMerchant(userId);
  const listing = (await db("sale_listings").where({ id: listingId, merchant_id: merchant.id }).first("id", "ref", "status", "make", "model", "year")) as
    | { id: string; ref: string; status: string; make: string; model: string; year: number }
    | undefined;
  if (!listing) fail(404, "sale_listing_not_found", "That listing isn't on your account.");
  if (listing.status !== "live") fail(409, "sale_listing_not_live", "Only a car that's for sale now can be boosted.");
  const packages = await getBoostPackages();
  if (!packages.agreed) fail(409, "boosts_unavailable", "Boosts aren't on offer yet.");
  const pkg = packages.packages.find((p) => p.days === input.days);
  if (!pkg) fail(422, "boost_package_unknown", "Pick one of the boost options shown.", "days");
  const phone = normalizePhone(input.phone);
  if (!phone) fail(422, "invalid_phone", "That doesn't look like a valid phone number.", "phone");

  // One open boost purchase per car at a time: the same choice reuses it,
  // a different one replaces it.
  const open = (await db("invoices").where({ sale_listing_id: listing.id, kind: "boost", status: "open" }).first()) as InvoiceRow | undefined;
  if (open && open.boost_days === pkg.days && Number(open.amount_amount) === pkg.price_amount) {
    return promptFor(open, phone, userId, ctx);
  }
  const inv = await db.transaction(async (trx) => {
    const now = new Date();
    if (open) {
      await trx("invoices")
        .where({ id: open.id, status: "open" })
        .update({ status: "void", voided_at: now, void_reason: "replaced", updated_at: now });
    }
    const [row] = (await trx("invoices")
      .insert({
        id: generateId("invoice"),
        merchant_id: merchant.id,
        kind: "boost",
        status: "open",
        amount_amount: pkg.price_amount,
        amount_currency: "KES",
        description: `Boost for ${pkg.days} days: ${listing.year} ${listing.make} ${listing.model}`,
        sale_listing_id: listing.id,
        ref: listing.ref,
        boost_days: pkg.days,
        due_at: new Date(now.getTime() + UNPAID_PURCHASE_HOURS * 3_600_000),
      })
      .returning("*")) as InvoiceRow[];
    await writeAuditEntry(trx, {
      actorId: userId,
      actorType: "user",
      action: "invoice.raised",
      entityType: "invoice",
      entityId: row!.id,
      after: { kind: "boost", amount_amount: pkg.price_amount, boost_days: pkg.days, sale_listing_id: listing.id },
      requestId: ctx.requestId,
      ip: ctx.ip,
    });
    return row!;
  });
  return promptFor(inv, phone, userId, ctx);
}

/**
 * A paid boost invoice becomes a boost (inside the settlement
 * transaction). It starts now, or when the car's current boost ends.
 */
export async function grantBoost(trx: Knex.Transaction, inv: InvoiceRow, now: Date): Promise<{ starts_at: Date; ends_at: Date }> {
  const existing = (await trx("sale_boosts").where({ invoice_id: inv.id }).first()) as { starts_at: Date; ends_at: Date } | undefined;
  if (existing) return existing;
  const latest = (await trx("sale_boosts").where({ sale_listing_id: inv.sale_listing_id }).max("ends_at as e").first()) as { e: Date | null } | undefined;
  const startsAt = latest?.e && latest.e.getTime() > now.getTime() ? latest.e : now;
  const endsAt = new Date(startsAt.getTime() + inv.boost_days! * DAY_MS);
  await trx("sale_boosts").insert({
    id: generateId("saleBoost"),
    sale_listing_id: inv.sale_listing_id,
    merchant_id: inv.merchant_id,
    invoice_id: inv.id,
    days: inv.boost_days,
    starts_at: startsAt,
    ends_at: endsAt,
  });
  await writeAuditEntry(trx, {
    actorId: null,
    actorType: "system",
    action: "sale_listing.boosted",
    entityType: "sale_listing",
    entityId: inv.sale_listing_id!,
    after: { invoice_id: inv.id, starts_at: startsAt.toISOString(), ends_at: endsAt.toISOString() },
  });
  return { starts_at: startsAt, ends_at: endsAt };
}

/** When each listing's paid boosts end (latest), for the merchant's own view. */
export async function boostEnds(listingIds: string[], now = new Date()): Promise<Map<string, Date>> {
  const out = new Map<string, Date>();
  if (!listingIds.length) return out;
  const rows = (await db("sale_boosts")
    .whereIn("sale_listing_id", listingIds)
    .where("ends_at", ">", now)
    .groupBy("sale_listing_id")
    .select("sale_listing_id")
    .max("ends_at as e")) as Array<{ sale_listing_id: string; e: Date }>;
  for (const r of rows) out.set(r.sale_listing_id, r.e);
  return out;
}

/** SQL for "this listing (alias `l`) has a boost running now". */
export const BOOSTED_NOW_SQL = `exists (select 1 from sale_boosts b where b.sale_listing_id = l.id and b.starts_at <= now() and b.ends_at > now())`;

// ---------------------------------------------------------------------
// The listing fee gate (called from submitSaleListing)
// ---------------------------------------------------------------------

/**
 * With a listing fee set, a listing goes to CRAL only once its fee is paid
 * (or waived). Raises the invoice the first time and refuses with
 * 409 `listing_fee_due`; the merchant pays it from Sales -> Fees or the
 * listing, then sends the listing again.
 */
export async function assertListingFeePaid(
  listing: { id: string; merchant_id: string; ref: string; make: string; model: string; year: number },
  /** Tests pass the fee; everything else reads the setting. */
  feeCents?: number,
) {
  const fee = feeCents ?? (await getListingFee());
  if (fee === 0) return;
  const settled = await db("invoices").where({ sale_listing_id: listing.id, kind: "listing_fee" }).whereIn("status", ["paid", "waived"]).first("id");
  if (settled) return;
  const open = await db("invoices").where({ sale_listing_id: listing.id, kind: "listing_fee", status: "open" }).first("id", "amount_amount");
  let amount = open ? Number(open.amount_amount) : fee;
  if (!open) {
    await db.transaction(async (trx) => {
      const id = generateId("invoice");
      await trx("invoices").insert({
        id,
        merchant_id: listing.merchant_id,
        kind: "listing_fee",
        status: "open",
        amount_amount: fee,
        amount_currency: "KES",
        description: `Listing fee: ${listing.year} ${listing.make} ${listing.model}`,
        sale_listing_id: listing.id,
        ref: listing.ref,
        due_at: new Date(Date.now() + UNPAID_PURCHASE_HOURS * 3_600_000),
      });
      await writeAuditEntry(trx, {
        actorId: null,
        actorType: "system",
        action: "invoice.raised",
        entityType: "invoice",
        entityId: id,
        after: { kind: "listing_fee", amount_amount: fee, sale_listing_id: listing.id },
      });
    });
    amount = fee;
  }
  fail(409, "listing_fee_due", `Listing a car costs ${shillings(amount)}. Pay it by M-Pesa under Sales -> Fees, then send the listing again.`);
}

// ---------------------------------------------------------------------
// Sweep: unpaid purchases lapse
// ---------------------------------------------------------------------

/** Voids boost and listing fee invoices left unpaid past their window. */
export async function lapseUnpaidPurchases(now = new Date()): Promise<number> {
  return db.transaction(async (trx) => {
    const rows = (await trx("invoices")
      .where({ status: "open" })
      .whereIn("kind", ["boost", "listing_fee"])
      .where("due_at", "<", now)
      .update({ status: "void", voided_at: now, void_reason: "not_paid", updated_at: now })
      .returning("id")) as Array<{ id: string }>;
    for (const r of rows) {
      await writeAuditEntry(trx, { actorId: null, actorType: "system", action: "invoice.voided", entityType: "invoice", entityId: r.id, after: { reason: "not_paid" } });
    }
    return rows.length;
  });
}
