import type { Knex } from "knex";
import { z } from "zod";
import { ApiError, kes } from "@cral/types";
import { db } from "../../db/client.js";
import { writeAuditEntry } from "../../lib/audit.js";
import { notify } from "../../lib/notifications.js";
import { normalizePhone } from "../../lib/identifier.js";
import { decodeCursor, encodeCursor } from "../../lib/pagination.js";
import { enqueueNotificationDelivery } from "../../jobs/notification-delivery.js";
import { getOrCreateMerchant, type RequestContext } from "../merchant/service.js";
import { startStkPush, type PaymentRequestRow } from "../payments/service.js";
import { getBoostPackages, getListingFee, grantBoost, serializePackages } from "./boosts.js";

/**
 * What a seller owes CRAL for a car listed for sale: the listing fee and
 * boosts (`boosts.ts`), paid by M-Pesa from the portal's Fees page
 * (docs/decisions/car-sales.md "Listing fees and boosts").
 *
 * `sale_fee` invoices are the success fee CRAL stopped charging on
 * 2026-12-10: none is raised, reminded about or locks anything any more.
 * One raised before that stays listed, payable and waivable.
 */

/** sale_fee (no longer raised); listing_fee and boost (CS4). */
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
  const [packages, listingFee] = await Promise.all([getBoostPackages(), getListingFee()]);
  return {
    data: rows.map((r) => serializeInvoice(r)),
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
