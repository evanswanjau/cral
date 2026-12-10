import type { Knex } from "knex";
import { generateId } from "../../lib/ids.js";
import { writeAuditEntry } from "../../lib/audit.js";
import { limitRefund } from "../../lib/refund-room.js";
import { notify } from "../../lib/notifications.js";
import { nextOrderRef } from "../garage/orders.js";
import type { CheckoutItemRow, CheckoutRow, CheckoutShopRow } from "./checkout.js";
import { reserveLine, sellAll } from "./stock.js";
import { checkStockAlerts } from "../parts-products/stock-alerts.js";

/**
 * What a settled payment does to a parts checkout (Phase 5 PT7). Called
 * only from `modules/payments/service.ts#applySettlement`, inside its
 * transaction, after it matched the row, checked the amount and marked the
 * payment `success`. Those settle rules are not repeated here. Imports
 * nothing from `modules/payments`.
 *
 * - **Open checkout:** its held stock becomes a sale and it splits into one
 *   part order per shop (`orders kind='part'`, `P-` ref, `checkout_id`,
 *   status `paid`), each with its `order_items`. Gross = items + the shop's
 *   delivery fee; commission = the items' snapshots only (the seller keeps
 *   the whole delivery fee); net = gross - commission.
 * - **Money after the hold ran out** (expired or cancelled): each line is
 *   held again if the stock is still there. Lines that can't be are
 *   refunded (with their shop's delivery fee when nothing of that shop is
 *   left); if none can be, the whole payment goes back.
 * - **Paid twice:** the second payment goes back.
 *
 * Money that can't be applied is never kept: it is recorded as a refund
 * here and sent by the caller after commit.
 */

export interface SettledCheckoutPayment {
  id: string;
  checkout_id: string | null;
  amount_amount: number;
  amount_currency: string;
  phone: string;
  provider: string;
}

export interface CheckoutPaymentOutcome {
  refundIds: string[];
  merchantNotices: Array<{ merchantId: string; id: string }>;
}

type RefundReason = "checkout_duplicate" | "checkout_closed" | "checkout_short";

const kesText = (cents: number) => `KES ${Math.round(cents / 100).toLocaleString("en-KE")}`;

async function recordCheckoutRefund(
  trx: Knex.Transaction,
  payment: SettledCheckoutPayment,
  amount: number,
  reason: RefundReason,
  ctx: { ip: string | null; requestId: string | null },
): Promise<string | null> {
  const replay = await trx("refunds").where({ payment_request_id: payment.id, reason }).whereNotNull("checkout_id").first("id");
  if (replay) return null;
  const cents = await limitRefund(trx, {
    paymentRequestId: payment.id,
    asked: Math.min(amount, payment.amount_amount),
    reason,
    entityType: "checkout",
    entityId: payment.checkout_id!,
    actorId: `${payment.provider}-settlement`,
    actorType: "system",
    requestId: ctx.requestId,
    ip: ctx.ip,
  });
  if (!cents) return null;
  const id = generateId("refund");
  const inserted = await trx.raw<{ rows: Array<{ id: string }> }>(
    `INSERT INTO refunds
       (id, booking_id, order_id, checkout_id, payment_request_id, amount_amount, amount_currency, phone, reason, status, provider, created_at, updated_at)
     VALUES (?, NULL, NULL, ?, ?, ?, ?, ?, ?, 'pending', ?, now(), now())
     ON CONFLICT (payment_request_id, reason) WHERE checkout_id IS NOT NULL DO NOTHING
     RETURNING id`,
    [id, payment.checkout_id, payment.id, cents, payment.amount_currency, payment.phone, reason, payment.provider],
  );
  if (!inserted.rows[0]) return null;
  await writeAuditEntry(trx, {
    actorId: `${payment.provider}-settlement`,
    actorType: "system",
    action: "refund.recorded",
    entityType: "checkout",
    entityId: payment.checkout_id!,
    after: { refund_id: id, reason, amount: cents, payment_request_id: payment.id },
    requestId: ctx.requestId,
    ip: ctx.ip,
  });
  return id;
}

export async function applyCheckoutPayment(
  trx: Knex.Transaction,
  payment: SettledCheckoutPayment,
  ctx: { ip: string | null; requestId: string | null },
): Promise<CheckoutPaymentOutcome> {
  const out: CheckoutPaymentOutcome = { refundIds: [], merchantNotices: [] };
  if (!payment.checkout_id) return out;
  const checkout = await trx<CheckoutRow>("checkouts").where({ id: payment.checkout_id }).forUpdate().first();
  if (!checkout) return out;
  const refund = async (amount: number, reason: RefundReason) => {
    const id = await recordCheckoutRefund(trx, payment, amount, reason, ctx);
    if (id) out.refundIds.push(id);
  };

  if (checkout.status === "paid") {
    await refund(payment.amount_amount, "checkout_duplicate");
    return out;
  }

  const shops = await trx<CheckoutShopRow>("checkout_shops").where({ checkout_id: checkout.id });
  const items = await trx<CheckoutItemRow>("checkout_items").where({ checkout_id: checkout.id }).orderBy("product_id");

  // Which lines go ahead: all of an open checkout's (already held); for a
  // closed one, whatever can be held again now.
  let kept = items;
  if (checkout.status !== "awaiting_payment") {
    kept = [];
    for (const it of items) {
      if (await reserveLine(trx, { product_id: it.product_id, qty: it.qty }, checkout.id)) kept.push(it);
    }
    if (!kept.length) {
      await refund(payment.amount_amount, "checkout_closed");
      await writeAuditEntry(trx, {
        actorId: `${payment.provider}-settlement`,
        actorType: "system",
        action: "checkout.paid_too_late",
        entityType: "checkout",
        entityId: checkout.id,
        after: { status: checkout.status, payment_request_id: payment.id, refunded: payment.amount_amount },
        requestId: ctx.requestId,
        ip: ctx.ip,
      });
      return out;
    }
  }
  await sellAll(trx, kept.map((i) => ({ product_id: i.product_id, qty: i.qty })), checkout.id);
  // PT9: a sale can take a product into low or out of stock.
  out.merchantNotices.push(...(await checkStockAlerts(trx, kept.map((i) => i.product_id))));

  const now = new Date();
  const orderIds: string[] = [];
  let shortBy = 0;
  for (const shop of shops) {
    const lines = kept.filter((i) => i.outlet_id === shop.outlet_id);
    const dropped = items.filter((i) => i.outlet_id === shop.outlet_id && !kept.includes(i));
    shortBy += dropped.reduce((n, i) => n + i.line_amount, 0);
    if (!lines.length) {
      // Nothing of this shop could be held: its delivery fee goes back too.
      shortBy += shop.delivery_fee_amount;
      continue;
    }
    const items_ = lines.reduce((n, i) => n + i.line_amount, 0);
    const commission = lines.reduce((n, i) => n + i.commission_amount, 0);
    const gross = items_ + shop.delivery_fee_amount;
    const orderId = generateId("order");
    const ref = await nextOrderRef(trx, "part");
    await trx("orders").insert({
      id: orderId,
      ref,
      kind: "part",
      request_id: null,
      quote_id: null,
      car_id: null,
      checkout_id: checkout.id,
      outlet_id: shop.outlet_id,
      merchant_id: shop.merchant_id,
      user_id: checkout.user_id,
      status: "paid",
      gross_amount: gross,
      gross_currency: "KES",
      commission_amount: commission,
      commission_currency: "KES",
      merchant_net_amount: gross - commission,
      merchant_net_currency: "KES",
      fulfilment: shop.fulfilment,
      delivery_fee_amount: shop.delivery_fee_amount,
      delivery_fee_currency: "KES",
      delivery_address: shop.fulfilment === "delivery" ? checkout.delivery_address : null,
      delivery_county: shop.fulfilment === "delivery" ? checkout.delivery_county : null,
      paid_at: now,
    });
    for (const i of lines) {
      await trx("order_items").insert({
        id: generateId("orderItem"),
        order_id: orderId,
        product_id: i.product_id,
        title: i.title,
        condition: i.condition,
        unit_price_amount: i.unit_price_amount,
        unit_price_currency: "KES",
        qty: i.qty,
        line_amount: i.line_amount,
        line_currency: "KES",
        commission_amount: i.commission_amount,
        commission_currency: "KES",
        merchant_net_amount: i.line_amount - i.commission_amount,
        merchant_net_currency: "KES",
        status: "ok",
      });
    }
    orderIds.push(orderId);
    await writeAuditEntry(trx, {
      actorId: `${payment.provider}-settlement`,
      actorType: "system",
      action: "order.paid",
      entityType: "order",
      entityId: orderId,
      after: { status: "paid", checkout_id: checkout.id, payment_request_id: payment.id, gross, lines: lines.length },
      requestId: ctx.requestId,
      ip: ctx.ip,
    });
    const parts = lines.reduce((n, i) => n + i.qty, 0);
    const id = await notify(trx, {
      merchantId: shop.merchant_id,
      category: "booking",
      title: `${ref} · new order · ${parts} ${parts === 1 ? "part" : "parts"}`,
      body:
        shop.fulfilment === "delivery"
          ? `The customer has paid ${kesText(gross)} to CRAL. Deliver it with your own rider; CRAL pays you once they confirm it arrived.`
          : `The customer has paid ${kesText(gross)} to CRAL and will collect it from your shop. Get it ready; CRAL pays you once they confirm.`,
      ref,
      subjectType: "parts_order",
      subjectId: orderId,
    });
    out.merchantNotices.push({ merchantId: shop.merchant_id, id });
  }

  await trx("checkouts").where({ id: checkout.id }).update({ status: "paid", paid_at: now, closed_at: now, updated_at: now });
  if (shortBy > 0) await refund(shortBy, "checkout_short");
  await writeAuditEntry(trx, {
    actorId: `${payment.provider}-settlement`,
    actorType: "system",
    action: "checkout.paid",
    entityType: "checkout",
    entityId: checkout.id,
    before: { status: checkout.status },
    after: { status: "paid", orders: orderIds, payment_request_id: payment.id, refunded_short: shortBy },
    requestId: ctx.requestId,
    ip: ctx.ip,
  });
  await notify(trx, {
    userId: checkout.user_id,
    category: "booking",
    title: shortBy > 0 ? "Paid, but some parts had sold out" : "Paid. Your parts order is in",
    body:
      shortBy > 0
        ? `Some parts sold out while you were paying. ${kesText(shortBy)} is on its way back to your M-Pesa; the rest of your order is placed.`
        : `CRAL holds your ${kesText(checkout.total_amount)} until you confirm the parts arrived. Each shop has your order.`,
    ref: orderIds.length === 1 ? "Order" : `${orderIds.length} orders`,
    subjectType: "parts_order",
    subjectId: orderIds[0]!,
  });
  return out;
}
