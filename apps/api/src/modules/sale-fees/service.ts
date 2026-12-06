import type { Knex } from "knex";
import { z } from "zod";
import { ApiError, kes } from "@cral/types";
import { db } from "../../db/client.js";
import { generateId } from "../../lib/ids.js";
import { writeAuditEntry } from "../../lib/audit.js";
import { notify } from "../../lib/notifications.js";
import { normalizePhone } from "../../lib/identifier.js";
import { decodeCursor, encodeCursor } from "../../lib/pagination.js";
import { enqueueNotificationDelivery } from "../../jobs/notification-delivery.js";
import { getOrCreateMerchant, type RequestContext } from "../merchant/service.js";
import { startStkPush, type PaymentRequestRow } from "../payments/service.js";
import { getBoostPackages, getListingFee, grantBoost, serializePackages } from "./boosts.js";

/**
 * The success fee on a car sale (Phase 6 CS3e, docs/plans/buy-and-sell-cars.md
 * "From viewing to sold, and the fee", docs/decisions/car-sales.md
 * "Success fee").
 *
 * - A fixed shilling amount by the car's asking price band, set by Ops
 *   (`platform_settings` `sales.fee_bands`). Never a percentage, anywhere.
 * - The seller pays, never the buyer. Raised when a sale is `recorded`,
 *   frozen on the invoice, due in 7 days, paid by M-Pesa from the portal.
 * - Reminders on day 3 and on the due day. Unpaid past the due day: the
 *   seller can't submit a new car for sale and their other sale listings
 *   are hidden from buyers. Hire is untouched. Ops can waive with a reason.
 * - While the bands are not marked agreed (they ship as placeholders), no
 *   invoice is raised and no fee is shown.
 */

export const INVOICE_DUE_DAYS = 7;
const DAY_MS = 86_400_000;

export interface FeeBand {
  /** Upper bound of the asking price, inclusive, in cents; null for the last band. */
  up_to_amount: number | null;
  fee_amount: number;
}
export interface FeeBands {
  agreed: boolean;
  bands: FeeBand[];
}

/** sale_fee (CS3e); listing_fee and boost (CS4). */
export type InvoiceKind = "sale_fee" | "listing_fee" | "boost";

export interface InvoiceRow {
  id: string;
  merchant_id: string;
  kind: InvoiceKind;
  status: "open" | "paid" | "waived" | "void";
  amount_amount: number;
  amount_currency: string;
  description: string;
  sale_record_id: string | null;
  sale_listing_id: string | null;
  ref: string;
  due_at: Date;
  reminded_day3_at: Date | null;
  reminded_due_at: Date | null;
  paid_at: Date | null;
  payment_request_id: string | null;
  waived_by: string | null;
  waived_at: Date | null;
  waive_reason: string | null;
  voided_at: Date | null;
  void_reason: string | null;
  boost_days: number | null;
  created_at: Date;
  updated_at: Date;
}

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

// ---------------------------------------------------------------------
// Bands
// ---------------------------------------------------------------------

const EMPTY: FeeBands = { agreed: false, bands: [] };

export const FeeBandsSchema = z
  .object({
    agreed: z.boolean(),
    bands: z
      .array(
        z.object({
          up_to_amount: z.number().int().positive().nullable(),
          fee_amount: z.number().int().positive(),
        }),
      )
      .min(1)
      .max(12),
  })
  .superRefine((v, ctx) => {
    const last = v.bands.length - 1;
    v.bands.forEach((b, i) => {
      if (i === last && b.up_to_amount !== null) {
        ctx.addIssue({ code: "custom", path: ["bands", i, "up_to_amount"], message: "The last band has no upper limit." });
      }
      if (i < last && b.up_to_amount === null) {
        ctx.addIssue({ code: "custom", path: ["bands", i, "up_to_amount"], message: "Only the last band can be open-ended." });
      }
      const prev = v.bands[i - 1]?.up_to_amount;
      if (i > 0 && i < last + 1 && b.up_to_amount !== null && prev !== null && prev !== undefined && b.up_to_amount <= prev) {
        ctx.addIssue({ code: "custom", path: ["bands", i, "up_to_amount"], message: "Each band must start above the one before." });
      }
      if (b.fee_amount % 100 !== 0) {
        ctx.addIssue({ code: "custom", path: ["bands", i, "fee_amount"], message: "Fees are whole shillings." });
      }
    });
  });

function parseBands(value: unknown): FeeBands {
  const r = FeeBandsSchema.safeParse(value);
  return r.success ? r.data : EMPTY;
}

export async function getFeeBands(trx: Knex | Knex.Transaction = db): Promise<FeeBands> {
  const row = await trx<{ key: string; value: unknown }>("platform_settings").where({ key: "sales.fee_bands" }).first();
  return parseBands(row?.value);
}

/** The fee for an asking price, or null while the bands aren't agreed. */
export function feeFor(bands: FeeBands, askingCents: number): { amount: number; description: string } | null {
  if (!bands.agreed || bands.bands.length === 0) return null;
  const band = bands.bands.find((b) => b.up_to_amount === null || askingCents <= b.up_to_amount);
  if (!band) return null;
  const idx = bands.bands.indexOf(band);
  const from = idx === 0 ? 0 : (bands.bands[idx - 1]!.up_to_amount ?? 0) + 100;
  const range =
    band.up_to_amount === null ? `asking price over ${shillings(from - 100)}` : `asking price ${shillings(from)} to ${shillings(band.up_to_amount)}`;
  return { amount: band.fee_amount, description: `Sale fee, ${range}` };
}

export async function putFeeBands(input: z.infer<typeof FeeBandsSchema>, admin: { adminId: string; requestId: string | null; ip: string | null }) {
  await db.transaction(async (trx) => {
    const before = await getFeeBands(trx);
    await trx("platform_settings")
      .insert({ key: "sales.fee_bands", value: JSON.stringify(input) })
      .onConflict("key")
      .merge({ value: JSON.stringify(input) });
    await writeAuditEntry(trx, {
      actorId: admin.adminId,
      actorType: "admin",
      action: "settings.sale_fee_bands_updated",
      entityType: "platform_setting",
      entityId: "sales.fee_bands",
      before: before as unknown as Record<string, unknown>,
      after: input as unknown as Record<string, unknown>,
      requestId: admin.requestId,
      ip: admin.ip,
    });
  });
  return serializeBands(await getFeeBands());
}

export function serializeBands(b: FeeBands) {
  return {
    agreed: b.agreed,
    bands: b.bands.map((x) => ({ up_to: x.up_to_amount === null ? null : kes(x.up_to_amount), fee: kes(x.fee_amount) })),
  };
}

// ---------------------------------------------------------------------
// Raising and voiding (called from sale-records, inside its transaction)
// ---------------------------------------------------------------------

interface SaleLike {
  id: string;
  merchant_id: string;
  sale_listing_id: string;
  asking_price_amount: string | number;
}

/**
 * Raises the fee for a sale that has just become `recorded`. Returns the
 * notification id to deliver after the commit, or null when nothing was
 * raised (bands not agreed, or this sale already has a live invoice).
 */
export async function raiseSaleFeeInvoice(
  trx: Knex.Transaction,
  record: SaleLike,
  listing: { ref: string; make: string; model: string; year: number },
  now = new Date(),
): Promise<string | null> {
  const bands = await getFeeBands(trx);
  const fee = feeFor(bands, Number(record.asking_price_amount));
  if (!fee) return null;
  const live = await trx("invoices").where({ sale_record_id: record.id }).whereNot("status", "void").first("id");
  if (live) return null;
  const id = generateId("invoice");
  const dueAt = new Date(now.getTime() + INVOICE_DUE_DAYS * DAY_MS);
  await trx("invoices").insert({
    id,
    merchant_id: record.merchant_id,
    kind: "sale_fee",
    status: "open",
    amount_amount: fee.amount,
    amount_currency: "KES",
    description: fee.description,
    sale_record_id: record.id,
    sale_listing_id: record.sale_listing_id,
    ref: listing.ref,
    due_at: dueAt,
  });
  await writeAuditEntry(trx, {
    actorId: null,
    actorType: "system",
    action: "invoice.raised",
    entityType: "invoice",
    entityId: id,
    after: { kind: "sale_fee", amount_amount: fee.amount, sale_record_id: record.id, due_at: dueAt.toISOString() },
  });
  return notify(trx, {
    merchantId: record.merchant_id,
    category: "payout",
    title: `CRAL's fee for the ${listing.make} ${listing.model} ${listing.year}: ${shillings(fee.amount)}`,
    body: `The car is recorded as sold. Pay ${shillings(fee.amount)} by M-Pesa from Sales -> Fees within ${INVOICE_DUE_DAYS} days.`,
    ref: listing.ref,
    subjectType: "invoice",
    subjectId: id,
  });
}

/**
 * `raiseSaleFeeInvoice` plus delivery of its notice once the surrounding
 * transaction commits (nothing is sent for a rolled-back sale).
 */
export async function raiseSaleFee(
  trx: Knex.Transaction,
  record: SaleLike,
  listing: { ref: string; make: string; model: string; year: number },
): Promise<void> {
  const noticeId = await raiseSaleFeeInvoice(trx, record, listing);
  if (!noticeId) return;
  trx.executionPromise
    .then(() => enqueueNotificationDelivery(record.merchant_id, [noticeId]))
    .catch(() => {
      /* rolled back: nothing to send */
    });
}

/** The sale stopped being a sale (disputed or dismissed): an unpaid invoice is voided. */
export async function voidSaleFeeInvoice(trx: Knex.Transaction, recordId: string, reason: string): Promise<void> {
  const now = new Date();
  const rows = (await trx("invoices")
    .where({ sale_record_id: recordId, status: "open" })
    .update({ status: "void", voided_at: now, void_reason: reason, updated_at: now })
    .returning("id")) as Array<{ id: string }>;
  for (const r of rows) {
    await writeAuditEntry(trx, {
      actorId: null,
      actorType: "system",
      action: "invoice.voided",
      entityType: "invoice",
      entityId: r.id,
      after: { reason },
    });
  }
}

// ---------------------------------------------------------------------
// The lock
// ---------------------------------------------------------------------

/**
 * Merchants with an open sale fee past its due date. Only the sale fee
 * locks: an unpaid boost or listing fee just isn't bought.
 */
export function overdueMerchantIds(trx: Knex | Knex.Transaction = db, now = new Date()) {
  return trx("invoices").where({ status: "open", kind: "sale_fee" }).where("due_at", "<", now).distinct("merchant_id");
}

export async function assertNoOverdueFee(trx: Knex | Knex.Transaction, merchantId: string, now = new Date()): Promise<void> {
  const row = await trx("invoices").where({ merchant_id: merchantId, status: "open", kind: "sale_fee" }).where("due_at", "<", now).first("id", "amount_amount");
  if (row) {
    fail(
      409,
      "sale_fee_overdue",
      `CRAL's fee of ${shillings(Number(row.amount_amount))} for a car you sold is overdue. Pay it under Sales -> Fees to list another car for sale.`,
    );
  }
}

// ---------------------------------------------------------------------
// Merchant: list, pay
// ---------------------------------------------------------------------

export function serializeInvoice(r: InvoiceRow, now = new Date()) {
  // Only the sale fee goes overdue; an unpaid boost or listing fee lapses.
  const overdue = r.kind === "sale_fee" && r.status === "open" && r.due_at.getTime() < now.getTime();
  return {
    id: r.id,
    kind: r.kind,
    status: overdue ? "overdue" : r.status,
    amount: kes(Number(r.amount_amount)),
    description: r.description,
    ref: r.ref,
    sale_listing_id: r.sale_listing_id,
    boost_days: r.boost_days,
    due_at: r.due_at.toISOString(),
    paid_at: r.paid_at?.toISOString() ?? null,
    waived_at: r.waived_at?.toISOString() ?? null,
    waive_reason: r.waive_reason,
    created_at: r.created_at.toISOString(),
  };
}

export async function merchantInvoices(userId: string) {
  const merchant = await getOrCreateMerchant(userId);
  const rows = (await db("invoices").where({ merchant_id: merchant.id }).whereNot("status", "void").orderBy("created_at", "desc").limit(100)) as InvoiceRow[];
  const [bands, packages, listingFee] = await Promise.all([getFeeBands(), getBoostPackages(), getListingFee()]);
  return {
    data: rows.map((r) => serializeInvoice(r)),
    // The listing form shows the fee for the price typed in.
    fee_bands: bands.agreed ? serializeBands(bands) : null,
    // CS4: what a boost costs (null while not agreed) and the listing fee (null while off).
    boost_packages: packages.agreed ? serializePackages(packages).packages : null,
    listing_fee: listingFee > 0 ? kes(listingFee) : null,
  };
}

export const PayInvoiceSchema = z.object({ phone: z.string().min(9).max(15) });

export async function payInvoice(userId: string, invoiceId: string, input: z.infer<typeof PayInvoiceSchema>, ctx: RequestContext) {
  const merchant = await getOrCreateMerchant(userId);
  const inv = (await db("invoices").where({ id: invoiceId, merchant_id: merchant.id }).first()) as InvoiceRow | undefined;
  if (!inv) fail(404, "invoice_not_found", "No such invoice on your account.");
  if (inv.status !== "open") fail(409, "invoice_not_payable", inv.status === "paid" ? "This fee is already paid." : "This fee no longer needs paying.");
  const phone = normalizePhone(input.phone);
  if (!phone) fail(422, "invalid_phone", "That doesn't look like a valid phone number.", "phone");

  const live = (await db("payment_requests").where({ invoice_id: inv.id }).whereIn("status", ["pending", "success"]).orderBy("created_at", "desc").first()) as
    | PaymentRequestRow
    | undefined;
  if (live?.status === "success") fail(409, "invoice_not_payable", "This fee is already paid.");
  if (live?.status === "pending" && live.expires_at.getTime() > Date.now()) {
    return { payment_request_id: live.id, status: live.status };
  }
  return startStkPush({
    subject: { invoiceId: inv.id },
    purpose: "invoice",
    amountCents: Number(inv.amount_amount),
    phone,
    ref: inv.ref,
    userId,
    ctx,
  });
}

export async function invoicePaymentState(userId: string, invoiceId: string) {
  const merchant = await getOrCreateMerchant(userId);
  const inv = (await db("invoices").where({ id: invoiceId, merchant_id: merchant.id }).first()) as InvoiceRow | undefined;
  if (!inv) fail(404, "invoice_not_found", "No such invoice on your account.");
  const p = (await db("payment_requests").where({ invoice_id: inv.id }).orderBy("created_at", "desc").first()) as PaymentRequestRow | undefined;
  const expired = p?.status === "pending" && p.expires_at.getTime() <= Date.now();
  return {
    invoice: serializeInvoice(inv),
    payment: p ? { id: p.id, status: expired ? "expired" : p.status, failure_reason: p.failure_reason } : null,
  };
}

// ---------------------------------------------------------------------
// Settlement (called from payments/service.ts#applySettlement, in its transaction)
// ---------------------------------------------------------------------

export async function applyInvoicePayment(trx: Knex.Transaction, payment: PaymentRequestRow): Promise<{ merchantId: string; id: string } | null> {
  const now = new Date();
  // A boost or listing fee left unpaid is voided after a day; money that
  // still lands for one buys it (it was never anything but unpaid).
  const [inv] = (await trx("invoices")
    .where({ id: payment.invoice_id! })
    .where((w) => w.where("status", "open").orWhere((x) => x.where("status", "void").whereIn("kind", ["boost", "listing_fee"])))
    .update({ status: "paid", paid_at: now, payment_request_id: payment.id, voided_at: null, void_reason: null, updated_at: now })
    .returning("*")) as InvoiceRow[];
  // Already paid, waived or voided: the money is recorded on the payment
  // row and in the audit; Ops sees it in the money view.
  if (!inv) return null;
  await writeAuditEntry(trx, {
    actorId: null,
    actorType: "system",
    action: "invoice.paid",
    entityType: "invoice",
    entityId: inv.id,
    after: { payment_request_id: payment.id },
  });
  let body = `Thank you. ${inv.ref} is settled.`;
  if (inv.kind === "boost") {
    const b = await grantBoost(trx, inv, now);
    body = `${inv.ref} is boosted until ${b.ends_at.toISOString().slice(0, 10)}.`;
  } else if (inv.kind === "listing_fee") {
    body = `Thank you. Send ${inv.ref} to CRAL for checking when it's ready.`;
  }
  const id = await notify(trx, {
    merchantId: inv.merchant_id,
    category: "payout",
    title: `${inv.kind === "boost" ? "Boost" : inv.kind === "listing_fee" ? "Listing fee" : "Fee"} paid: ${shillings(Number(inv.amount_amount))}`,
    body,
    ref: inv.ref,
    subjectType: "invoice",
    subjectId: inv.id,
  });
  return { merchantId: inv.merchant_id, id };
}

// ---------------------------------------------------------------------
// Reminders (hourly, from jobs/sale-viewing-sweep.ts)
// ---------------------------------------------------------------------

export async function remindInvoices(now = new Date()): Promise<{ day3: number; due: number }> {
  const out: Array<{ merchantId: string; ids: string[] }> = [];
  let day3 = 0;
  let due = 0;
  await db.transaction(async (trx) => {
    const d3 = (await trx("invoices")
      .where({ status: "open", kind: "sale_fee" })
      .whereNull("reminded_day3_at")
      .where("created_at", "<=", new Date(now.getTime() - 3 * DAY_MS))
      .where("due_at", ">", now)
      .update({ reminded_day3_at: now, updated_at: now })
      .returning("*")) as InvoiceRow[];
    for (const inv of d3) {
      day3 += 1;
      out.push({
        merchantId: inv.merchant_id,
        ids: [
          await notify(trx, {
            merchantId: inv.merchant_id,
            category: "payout",
            title: `Reminder: ${shillings(Number(inv.amount_amount))} fee due ${inv.due_at.toISOString().slice(0, 10)}`,
            body: `Pay CRAL's fee for ${inv.ref} by M-Pesa from Sales -> Fees.`,
            ref: inv.ref,
            subjectType: "invoice",
            subjectId: inv.id,
          }),
        ],
      });
    }
    const dueRows = (await trx("invoices")
      .where({ status: "open", kind: "sale_fee" })
      .whereNull("reminded_due_at")
      .where("due_at", "<=", now)
      .update({ reminded_due_at: now, updated_at: now })
      .returning("*")) as InvoiceRow[];
    for (const inv of dueRows) {
      due += 1;
      out.push({
        merchantId: inv.merchant_id,
        ids: [
          await notify(trx, {
            merchantId: inv.merchant_id,
            category: "payout",
            title: `Fee overdue: ${shillings(Number(inv.amount_amount))}`,
            body: `Until it's paid you can't list another car for sale, and your other cars for sale are hidden from buyers. Your hire listings aren't affected.`,
            ref: inv.ref,
            subjectType: "invoice",
            subjectId: inv.id,
          }),
        ],
      });
    }
  });
  for (const m of out) await enqueueNotificationDelivery(m.merchantId, m.ids);
  return { day3, due };
}

// ---------------------------------------------------------------------
// Ops: the money view and waive
// ---------------------------------------------------------------------

export const AdminInvoiceQuerySchema = z.object({
  status: z.enum(["open", "overdue", "paid", "waived", "all"]).default("all"),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const WaiveInvoiceSchema = z.object({ reason: z.string().trim().min(3).max(500) });

export async function adminListInvoices(q: z.infer<typeof AdminInvoiceQuerySchema>, now = new Date()) {
  let query = db("invoices as i")
    .join("merchants as m", "m.id", "i.merchant_id")
    .whereNot("i.status", "void")
    .select("i.*", "m.company_name", "m.trading_name", "m.first_name", "m.surname", "m.owner_type");
  if (q.status === "open") query = query.where("i.status", "open").where((w) => w.where("i.due_at", ">=", now).orWhereNot("i.kind", "sale_fee"));
  if (q.status === "overdue") query = query.where("i.status", "open").where("i.kind", "sale_fee").where("i.due_at", "<", now);
  if (q.status === "paid" || q.status === "waived") query = query.where("i.status", q.status);
  if (q.cursor) {
    const c = decodeCursor(q.cursor);
    if (c && typeof c.v === "string") {
      const at = new Date(c.v);
      query = query.where((w) => w.where("i.created_at", "<", at).orWhere((x) => x.where("i.created_at", "=", at).andWhere("i.id", "<", c.id)));
    }
  }
  const rows = (await query.orderBy("i.created_at", "desc").orderBy("i.id", "desc").limit(q.limit + 1)) as Array<InvoiceRow & Record<string, string | null>>;
  const hasMore = rows.length > q.limit;
  const page = rows.slice(0, q.limit);
  const last = page[page.length - 1];

  const totals = (await db("invoices")
    .whereNot("status", "void")
    .select(
      db.raw(`count(*) filter (where status = 'open' and (due_at >= ? or kind <> 'sale_fee')) as open_n`, [now]),
      db.raw(`coalesce(sum(amount_amount) filter (where status = 'open' and (due_at >= ? or kind <> 'sale_fee')), 0) as open_sum`, [now]),
      db.raw(`count(*) filter (where status = 'open' and kind = 'sale_fee' and due_at < ?) as overdue_n`, [now]),
      db.raw(`coalesce(sum(amount_amount) filter (where status = 'open' and kind = 'sale_fee' and due_at < ?), 0) as overdue_sum`, [now]),
      db.raw(`count(*) filter (where status = 'paid') as paid_n`),
      db.raw(`coalesce(sum(amount_amount) filter (where status = 'paid'), 0) as paid_sum`),
      db.raw(`count(*) filter (where status = 'waived') as waived_n`),
      db.raw(`coalesce(sum(amount_amount) filter (where status = 'waived'), 0) as waived_sum`),
    )
    .first()) as Record<string, string>;
  const sum = (k: string) => ({ count: Number(totals[`${k}_n`]), total: kes(Number(totals[`${k}_sum`])) });

  return {
    data: page.map((r) => ({
      ...serializeInvoice(r, now),
      merchant: {
        id: r.merchant_id,
        name:
          (r.owner_type === "company" ? (r.trading_name ?? r.company_name) : [r.first_name, r.surname].filter(Boolean).join(" ")) || "Merchant",
      },
    })),
    summary: { open: sum("open"), overdue: sum("overdue"), paid: sum("paid"), waived: sum("waived") },
    next_cursor: hasMore && last ? encodeCursor({ v: last.created_at.toISOString(), id: last.id }) : null,
    has_more: hasMore,
  };
}

export async function waiveInvoice(id: string, input: z.infer<typeof WaiveInvoiceSchema>, admin: { adminId: string; requestId: string | null; ip: string | null }) {
  let note: { merchantId: string; id: string } | null = null;
  let row: InvoiceRow | undefined;
  await db.transaction(async (trx) => {
    const now = new Date();
    [row] = (await trx("invoices")
      .where({ id, status: "open" })
      .update({ status: "waived", waived_by: admin.adminId, waived_at: now, waive_reason: input.reason, updated_at: now })
      .returning("*")) as InvoiceRow[];
    if (!row) {
      const exists = await trx("invoices").where({ id }).first("id");
      fail(exists ? 409 : 404, exists ? "invoice_not_open" : "invoice_not_found", exists ? "Only an unpaid fee can be waived. Reload the list." : "No such invoice.");
    }
    await writeAuditEntry(trx, {
      actorId: admin.adminId,
      actorType: "admin",
      action: "invoice.waived",
      entityType: "invoice",
      entityId: id,
      before: { status: "open" },
      after: { status: "waived", reason: input.reason },
      requestId: admin.requestId,
      ip: admin.ip,
    });
    note = {
      merchantId: row.merchant_id,
      id: await notify(trx, {
        merchantId: row.merchant_id,
        category: "payout",
        title: `CRAL waived the fee for ${row.ref}`,
        body: input.reason,
        ref: row.ref,
        subjectType: "invoice",
        subjectId: row.id,
      }),
    };
  });
  if (note) await enqueueNotificationDelivery((note as { merchantId: string }).merchantId, [(note as { id: string }).id]);
  return serializeInvoice(row!);
}
