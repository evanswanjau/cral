import type { Knex } from "knex";
import { ApiError } from "@cral/types";
import { db } from "../../db/client.js";
import { generateId } from "../../lib/ids.js";
import { writeAuditEntry } from "../../lib/audit.js";
import { notify } from "../../lib/notifications.js";
import { executeRefund } from "../../lib/refunds.js";
import { limitRefund } from "../../lib/refund-room.js";
import { enqueueNotificationDelivery } from "../../jobs/notification-delivery.js";
import { getOrCreateMerchant } from "../merchant/service.js";
import type { OrderItemRow, StoreOrderRow } from "./orders.js";
import { checkStockAlerts } from "../parts-products/stock-alerts.js";

/**
 * Fulfilment, problems and refunds for parts store orders (Phase 5 PT8,
 * docs/decisions/parts.md, "Fulfilment" and "Problems, refunds and Ops").
 *
 * ```
 * paid -> in_progress (sent / ready to collect) -> ready (delivered / collected) -> completed
 *                                                    |
 *                                   problem (items) -> seller refunds, or Ops
 * ```
 *
 * - The shop marks an order sent (or ready to collect), then handed over.
 *   The 72 h clock starts at handed over; the customer confirms sooner or
 *   it confirms itself (`autoConfirmStoreOrders`).
 * - A shop that hasn't sent or readied an order 3 days after payment: the
 *   customer may cancel it for the whole amount back, and the stock returns.
 * - **Problems are per item**, within the 72 h: wrong part, damaged, not as
 *   described, or not received (the whole order). The order waits; other
 *   shops' orders from the same checkout don't. The shop has 48 h to refund
 *   the items (once the part is back, at its cost) or dispute; after a
 *   dispute or 48 h, Ops decides. Ops can refund some items and release the
 *   rest.
 * - **Money:** an item refund sends back its line; the delivery fee goes
 *   back only when the whole order is refunded. A partly refunded order's
 *   money columns drop by the refunded items, so its payout is what is
 *   left; a fully refunded order pays nothing. One refund per payment,
 *   reason and scope (`refunds.scope_key`), so nothing is refunded twice.
 *
 * Every move is a conditional update on the status it checked (409 when it
 * moved), audited in its transaction, and tells the other side.
 */

export const CANCEL_AFTER_MS = 3 * 24 * 60 * 60 * 1000;
export const AUTO_CONFIRM_MS = 72 * 60 * 60 * 1000;
export const SELLER_ANSWER_MS = 48 * 60 * 60 * 1000;
export const PROBLEM_REASONS = ["wrong_part", "damaged", "not_as_described", "not_received"] as const;
export type ProblemReason = (typeof PROBLEM_REASONS)[number];

interface Ctx {
  ip: string | null;
  requestId: string | null;
}
type Actor = { id: string | null; type: "user" | "admin" | "system" };
type Notice = { merchantId: string; id: string };

const kesText = (cents: number) => `KES ${Math.round(cents / 100).toLocaleString("en-KE")}`;

function notFound(): never {
  throw new ApiError({ status: 404, type: "not_found", code: "order_not_found", message: "That order isn't on your account." });
}
function conflict(code: string, message: string): never {
  throw new ApiError({ status: 409, type: "conflict", code, message });
}
function invalid(code: string, message: string, field?: string): never {
  throw new ApiError({ status: 422, type: "validation_error", code, message, ...(field ? { field } : {}) });
}

async function audit(trx: Knex.Transaction, actor: Actor, action: string, orderId: string, ctx: Ctx, before?: unknown, after?: unknown) {
  await writeAuditEntry(trx, { actorId: actor.id, actorType: actor.type, action, entityType: "order", entityId: orderId, before, after, requestId: ctx.requestId, ip: ctx.ip });
}

async function lock(trx: Knex.Transaction, orderId: string): Promise<StoreOrderRow> {
  const o = (await trx("orders").where({ id: orderId }).whereNotNull("checkout_id").forUpdate().first()) as StoreOrderRow | undefined;
  if (!o) notFound();
  return o;
}

async function itemsOf(trx: Knex.Transaction | Knex, orderId: string): Promise<OrderItemRow[]> {
  return (await trx("order_items").where({ order_id: orderId }).orderBy("id")) as OrderItemRow[];
}

async function move(trx: Knex.Transaction, o: StoreOrderRow, from: string[], patch: Record<string, unknown>): Promise<StoreOrderRow> {
  const [next] = (await trx("orders")
    .where({ id: o.id })
    .whereIn("status", from)
    .update({ ...patch, updated_at: new Date() })
    .returning("*")) as StoreOrderRow[];
  if (!next) conflict("order_changed", "This order changed. Reload and try again.");
  return next;
}

function customerNotice(trx: Knex.Transaction, o: StoreOrderRow, title: string, body: string) {
  return notify(trx, { userId: o.user_id, category: "booking", title, body, ref: o.ref, subjectType: "parts_order", subjectId: o.id });
}
async function shopNotice(trx: Knex.Transaction, o: StoreOrderRow, category: "booking" | "payout", title: string, body: string): Promise<Notice> {
  const id = await notify(trx, { merchantId: o.merchant_id, category, title, body, ref: o.ref, subjectType: "parts_order", subjectId: o.id });
  return { merchantId: o.merchant_id, id };
}
async function deliver(notices: Notice[]) {
  for (const n of notices) await enqueueNotificationDelivery(n.merchantId, [n.id]);
}

/**
 * The checkout payment this order's money came from. A checkout can hold
 * others that went back whole (paid twice, or landed after it closed):
 * refunding against one of those would either pay it back twice or, now
 * that refunds are limited to their payment, pay the customer nothing.
 */
async function paymentOf(trx: Knex.Transaction, o: StoreOrderRow) {
  const paid = (await trx("payment_requests").where({ checkout_id: o.checkout_id, status: "success" }).orderBy("created_at", "asc")) as Array<{
    id: string;
    amount_amount: number;
    amount_currency: string;
    phone: string;
    provider: string;
  }>;
  const sentBack = (await trx("refunds")
    .where({ checkout_id: o.checkout_id })
    .whereIn("reason", ["checkout_duplicate", "checkout_closed"])
    .pluck("payment_request_id")) as string[];
  const p = paid.find((x) => !sentBack.includes(x.id)) ?? paid[0];
  if (!p) throw new Error(`order ${o.id} has no settled checkout payment`);
  return p;
}

/** Records one refund of part of the checkout payment, once per scope; null when already recorded. */
async function recordRefund(
  trx: Knex.Transaction,
  o: StoreOrderRow,
  amount: number,
  reason: "item_refunded" | "fee_refunded" | "order_not_sent",
  scope: string,
  actor: Actor,
  ctx: Ctx,
): Promise<string | null> {
  if (amount <= 0) return null;
  if (await trx("refunds").where({ order_id: o.id, reason, scope_key: scope }).first("id")) return null;
  const p = await paymentOf(trx, o);
  const cents = await limitRefund(trx, {
    paymentRequestId: p.id,
    asked: Math.min(amount, p.amount_amount),
    reason,
    scope,
    entityType: "order",
    entityId: o.id,
    actorId: actor.id,
    actorType: actor.type,
    requestId: ctx.requestId,
    ip: ctx.ip,
  });
  if (!cents) return null;
  const id = generateId("refund");
  const inserted = await trx.raw<{ rows: Array<{ id: string }> }>(
    `INSERT INTO refunds
       (id, booking_id, order_id, checkout_id, payment_request_id, amount_amount, amount_currency, phone, reason, scope_key, status, provider, created_at, updated_at)
     VALUES (?, NULL, ?, NULL, ?, ?, ?, ?, ?, ?, 'pending', ?, now(), now())
     ON CONFLICT (payment_request_id, reason, scope_key) WHERE scope_key IS NOT NULL DO NOTHING
     RETURNING id`,
    [id, o.id, p.id, cents, p.amount_currency, p.phone, reason, scope, p.provider],
  );
  if (!inserted.rows[0]) return null;
  await audit(trx, actor, "refund.recorded", o.id, ctx, undefined, { refund_id: id, reason, scope, amount: cents });
  return id;
}

// ---------------------------------------------------------------------
// The shop
// ---------------------------------------------------------------------

async function shopOrder(trx: Knex.Transaction, userId: string, orderId: string): Promise<StoreOrderRow> {
  const merchant = await getOrCreateMerchant(userId);
  const o = await lock(trx, orderId);
  if (o.merchant_id !== merchant.id) notFound();
  return o;
}

/** Sent (delivery) or ready to collect (pickup). */
export async function markSent(userId: string, orderId: string, ctx: Ctx) {
  await db.transaction(async (trx) => {
    const o = await shopOrder(trx, userId, orderId);
    if (o.status !== "paid") conflict("order_not_paid", "Only a paid order that hasn't been sent can be marked sent.");
    const next = await move(trx, o, ["paid"], { status: "in_progress", started_at: new Date() });
    await audit(trx, { id: userId, type: "user" }, o.fulfilment === "delivery" ? "order.sent" : "order.ready_to_collect", o.id, ctx, { status: "paid" }, { status: "in_progress" });
    await customerNotice(
      trx,
      next,
      o.fulfilment === "delivery" ? `${o.ref} · on its way` : `${o.ref} · ready to collect`,
      o.fulfilment === "delivery" ? "The shop has sent your parts with its rider." : "Your parts are ready at the shop. Its address and hours are on the order.",
    );
  });
}

/** Delivered (delivery) or collected (pickup): the 72 h clock starts. */
export async function markHandedOver(userId: string, orderId: string, ctx: Ctx) {
  await db.transaction(async (trx) => {
    const o = await shopOrder(trx, userId, orderId);
    if (o.status !== "paid" && o.status !== "in_progress") conflict("order_not_open", "This order has already been handed over or closed.");
    const next = await move(trx, o, ["paid", "in_progress"], { status: "ready", ready_at: new Date(), ...(o.started_at ? {} : { started_at: new Date() }) });
    await audit(trx, { id: userId, type: "user" }, o.fulfilment === "delivery" ? "order.delivered" : "order.collected", o.id, ctx, { status: o.status }, { status: "ready" });
    await customerNotice(
      trx,
      next,
      `${o.ref} · ${o.fulfilment === "delivery" ? "delivered" : "collected"}`,
      "Check the parts. Confirm they're right, or report a problem within 72 hours; after that the order confirms itself and the shop is paid.",
    );
  });
}

/** The shop refunds problem items (after the part is back, or with no return needed). */
export async function shopRefundItems(userId: string, orderId: string, itemIds: string[], ctx: Ctx) {
  const refunds: string[] = [];
  const notices: Notice[] = [];
  let ref = "";
  await db.transaction(async (trx) => {
    const o = await shopOrder(trx, userId, orderId);
    ref = o.ref;
    if (o.status !== "problem") conflict("order_not_in_problem", "There's no open problem on this order.");
    const items = await itemsOf(trx, o.id);
    const chosen = items.filter((i) => itemIds.includes(i.id) && i.status === "problem");
    if (!chosen.length) invalid("items_required", "Pick the problem items to refund.", "item_ids");
    refunds.push(...(await refundItems(trx, o, chosen, { id: userId, type: "user" }, ctx)));
    const done = await settleIfDone(trx, o, "customer", { id: userId, type: "user" }, ctx, null);
    refunds.push(...done.refunds);
    notices.push(...done.notices);
    await customerNotice(trx, o, `${o.ref} · refund on its way`, `The shop is refunding ${chosen.length === 1 ? "the part" : `${chosen.length} parts`}. The money goes back to the M-Pesa number you paid from.`);
  });
  for (const r of refunds) await executeRefund(r, ref);
  await deliver(notices);
}

/** The shop disputes the problem: it goes to Ops. */
export async function shopDispute(userId: string, orderId: string, note: string, ctx: Ctx) {
  const text = note.trim();
  if (text.length < 5) invalid("note_required", "Say why you disagree, for CRAL to read.", "note");
  await db.transaction(async (trx) => {
    const o = await shopOrder(trx, userId, orderId);
    if (o.status !== "problem") conflict("order_not_in_problem", "There's no open problem on this order.");
    if (o.seller_disputed_at) conflict("already_disputed", "You've already sent this to CRAL.");
    await trx("orders").where({ id: o.id }).update({ seller_disputed_at: new Date(), seller_dispute_note: text, updated_at: new Date() });
    await audit(trx, { id: userId, type: "user" }, "order.problem_disputed", o.id, ctx, undefined, { note: text });
    await customerNotice(trx, o, `${o.ref} · with CRAL`, "The shop disagrees, so CRAL support is looking at it. Your money stays with CRAL meanwhile.");
  });
}

// ---------------------------------------------------------------------
// The customer
// ---------------------------------------------------------------------

async function myOrder(trx: Knex.Transaction, userId: string, orderId: string): Promise<StoreOrderRow> {
  const o = await lock(trx, orderId);
  if (o.user_id !== userId) notFound();
  return o;
}

export async function confirmOrder(userId: string, orderId: string, ctx: Ctx) {
  const notices: Notice[] = [];
  await db.transaction(async (trx) => {
    const o = await myOrder(trx, userId, orderId);
    if (o.status !== "ready") conflict("order_not_ready", "You can confirm once the shop has handed the parts over.");
    const next = await move(trx, o, ["ready"], { status: "completed", completed_at: new Date(), confirmed_by: "customer" });
    await audit(trx, { id: userId, type: "user" }, "order.confirmed", o.id, ctx, { status: "ready" }, { status: "completed", confirmed_by: "customer" });
    notices.push(await shopNotice(trx, next, "payout", `${o.ref} · confirmed · ${kesText(next.merchant_net_amount)} to you`, "The customer confirmed the parts are right. It joins your next payout."));
  });
  await deliver(notices);
}

export async function reportProblem(
  userId: string,
  orderId: string,
  input: { items: { item_id: string; reason: ProblemReason }[]; note: string },
  ctx: Ctx,
) {
  const notices: Notice[] = [];
  await db.transaction(async (trx) => {
    const o = await myOrder(trx, userId, orderId);
    if (o.status !== "ready") conflict("order_not_ready", "You can report a problem once the shop says it handed the parts over, and before the order is confirmed.");
    const items = await itemsOf(trx, o.id);
    const notReceived = input.items.some((i) => i.reason === "not_received");
    // Not received covers the whole order.
    const picked = notReceived
      ? items.map((i) => ({ item: i, reason: "not_received" as ProblemReason }))
      : input.items.map((p) => ({ item: items.find((i) => i.id === p.item_id), reason: p.reason }));
    if (!picked.length || picked.some((p) => !p.item)) invalid("items_required", "Pick which parts have the problem.", "items");
    const now = new Date();
    for (const p of picked) {
      await trx("order_items")
        .where({ id: p.item!.id, status: "ok" })
        .update({ status: "problem", problem_reason: p.reason, problem_note: input.note.trim() || null, problem_raised_at: now, updated_at: now });
    }
    const next = await move(trx, o, ["ready"], { status: "problem", problem_raised_at: now, problem_note: input.note.trim() || null });
    await audit(trx, { id: userId, type: "user" }, "order.problem_raised", o.id, ctx, { status: "ready" }, { status: "problem", items: picked.map((p) => ({ id: p.item!.id, reason: p.reason })) });
    notices.push(
      await shopNotice(
        trx,
        next,
        "booking",
        `${o.ref} · problem reported`,
        `The customer says ${notReceived ? "the order didn't arrive" : `${picked.length === 1 ? "a part has" : `${picked.length} parts have`} a problem`}. Refund it or tell CRAL why not within 48 hours, or CRAL decides.`,
      ),
    );
  });
  await deliver(notices);
}

/** The shop didn't send or ready it within 3 days of payment: everything goes back, the stock returns. */
export async function cancelUnsent(userId: string, orderId: string, ctx: Ctx) {
  const refunds: string[] = [];
  const notices: Notice[] = [];
  let ref = "";
  await db.transaction(async (trx) => {
    const o = await myOrder(trx, userId, orderId);
    ref = o.ref;
    if (o.status !== "paid") conflict("order_not_cancellable", "The shop has already sent or readied this order.");
    if (!o.paid_at || Date.now() - o.paid_at.getTime() < CANCEL_AFTER_MS) {
      conflict("too_soon_to_cancel", "You can cancel if the shop hasn't sent or readied it 3 days after you paid.");
    }
    const items = await itemsOf(trx, o.id);
    const r = await recordRefund(trx, o, o.gross_amount, "order_not_sent", `order:${o.id}`, { id: userId, type: "user" }, ctx);
    if (r) refunds.push(r);
    const now = new Date();
    await trx("order_items").where({ order_id: o.id }).update({ status: "refunded", resolved_at: now, updated_at: now });
    for (const i of items) {
      const [row] = (await trx("parts_products")
        .where({ id: i.product_id })
        .update({ stock_on_hand: trx.raw("stock_on_hand + ?", [i.qty]), updated_at: now })
        .returning(["id", "merchant_id", "stock_on_hand", "stock_reserved"])) as { id: string; merchant_id: string; stock_on_hand: number; stock_reserved: number }[];
      if (row) {
        await trx("parts_stock_movements").insert({
          id: generateId("stockMovement"),
          product_id: row.id,
          merchant_id: row.merchant_id,
          kind: "return",
          on_hand_change: i.qty,
          reserved_change: 0,
          on_hand_after: row.stock_on_hand,
          reserved_after: row.stock_reserved,
          reason: `${o.ref} cancelled, not sent`,
          actor_type: "system",
          actor_id: null,
          checkout_id: o.checkout_id,
        });
      }
    }
    // PT9: stock coming back resets a low-stock alert.
    notices.push(...(await checkStockAlerts(trx, items.map((i) => i.product_id))));
    const next = await move(trx, o, ["paid"], { status: "refunded", cancelled_at: now });
    await audit(trx, { id: userId, type: "user" }, "order.cancelled_not_sent", o.id, ctx, { status: "paid" }, { status: "refunded", refund: o.gross_amount });
    notices.push(await shopNotice(trx, next, "booking", `${o.ref} · cancelled`, "It wasn't sent or readied within 3 days of payment, so the customer cancelled and was refunded. The stock is back in your count."));
  });
  for (const r of refunds) await executeRefund(r, ref);
  await deliver(notices);
}

// ---------------------------------------------------------------------
// Settling problems (shared by the shop's refund and Ops)
// ---------------------------------------------------------------------

/** Refunds the given items' lines; lowers the order's money unless everything goes. */
async function refundItems(trx: Knex.Transaction, o: StoreOrderRow, items: OrderItemRow[], actor: Actor, ctx: Ctx): Promise<string[]> {
  const ids: string[] = [];
  const now = new Date();
  for (const i of items) {
    const r = await recordRefund(trx, o, i.line_amount, "item_refunded", i.id, actor, ctx);
    if (r) ids.push(r);
    await trx("order_items").where({ id: i.id }).update({ status: "refunded", resolved_at: now, updated_at: now });
  }
  return ids;
}

/**
 * Once no item is in `problem`: a fully refunded order is `refunded` (its
 * delivery fee goes back too); otherwise it completes, its money lowered by
 * the refunded items, and is payable.
 */
async function settleIfDone(
  trx: Knex.Transaction,
  o: StoreOrderRow,
  confirmedBy: "customer" | "ops",
  actor: Actor,
  ctx: Ctx,
  note: string | null,
): Promise<{ refunds: string[]; notices: Notice[] }> {
  const items = await itemsOf(trx, o.id);
  if (items.some((i) => i.status === "problem")) return { refunds: [], notices: [] };
  const refunded = items.filter((i) => i.status === "refunded");
  const now = new Date();
  const common = { resolved_at: now, resolution_note: note, resolved_by: actor.type === "admin" ? actor.id : null };
  if (refunded.length === items.length) {
    const fee = await recordRefund(trx, o, o.delivery_fee_amount, "fee_refunded", `fee:${o.id}`, actor, ctx);
    const next = await move(trx, o, ["problem"], { status: "refunded", ...common });
    await audit(trx, actor, "order.refunded", o.id, ctx, { status: "problem" }, { status: "refunded", note });
    const n = await shopNotice(trx, next, "booking", `${o.ref} · refunded`, note ?? "Every part on this order was refunded to the customer.");
    return { refunds: fee ? [fee] : [], notices: [n] };
  }
  const minus = refunded.reduce(
    (acc, i) => ({ gross: acc.gross + i.line_amount, commission: acc.commission + i.commission_amount, net: acc.net + i.merchant_net_amount }),
    { gross: 0, commission: 0, net: 0 },
  );
  const next = await move(trx, o, ["problem"], {
    status: "completed",
    completed_at: now,
    confirmed_by: confirmedBy,
    gross_amount: o.gross_amount - minus.gross,
    commission_amount: o.commission_amount - minus.commission,
    merchant_net_amount: o.merchant_net_amount - minus.net,
    ...common,
  });
  await audit(trx, actor, "order.problem_settled", o.id, ctx, { status: "problem", gross: o.gross_amount }, { status: "completed", gross: next.gross_amount, refunded_items: refunded.map((i) => i.id), note });
  const n = await shopNotice(trx, next, "payout", `${o.ref} · settled · ${kesText(next.merchant_net_amount)} to you`, note ?? "The problem is settled. What's left of the order joins your next payout.");
  return { refunds: [], notices: [n] };
}

// ---------------------------------------------------------------------
// The 72 h sweep
// ---------------------------------------------------------------------

/** Completes store orders handed over 72 h ago with no problem raised. Run with the garage sweep. */
export async function autoConfirmStoreOrders(now: Date = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - AUTO_CONFIRM_MS);
  const due = (await db("orders").where({ status: "ready" }).whereNotNull("checkout_id").where("ready_at", "<=", cutoff)) as StoreOrderRow[];
  let n = 0;
  for (const o of due) {
    const notices: Notice[] = [];
    const done = await db.transaction(async (trx) => {
      const [next] = (await trx("orders")
        .where({ id: o.id, status: "ready" })
        .where("ready_at", "<=", cutoff)
        .update({ status: "completed", completed_at: now, confirmed_by: "auto", updated_at: now })
        .returning("*")) as StoreOrderRow[];
      if (!next) return false;
      await audit(trx, { id: "parts-auto-confirm", type: "system" }, "order.auto_confirmed", o.id, { ip: null, requestId: null }, { status: "ready" }, { status: "completed", confirmed_by: "auto" });
      notices.push(await shopNotice(trx, next, "payout", `${o.ref} · confirmed · ${kesText(next.merchant_net_amount)} to you`, "72 hours passed with no problem raised, so the order confirmed itself. It joins your next payout."));
      await customerNotice(trx, next, `${o.ref} · confirmed`, "72 hours passed since your parts were handed over, so the order is confirmed and the shop will be paid.");
      return true;
    });
    if (done) {
      n += 1;
      await deliver(notices);
    }
  }
  return n;
}

// ---------------------------------------------------------------------
// Ops
// ---------------------------------------------------------------------

/** Ops settles a problem: refunds the chosen problem items, releases the rest. */
export async function opsResolve(orderId: string, input: { refund_item_ids: string[]; note: string }, admin: { adminId: string; ip: string | null; requestId: string | null }) {
  const note = input.note.trim();
  if (note.length < 3) invalid("note_required", "Write a note both sides will read.", "note");
  const refunds: string[] = [];
  const notices: Notice[] = [];
  let ref = "";
  const actor: Actor = { id: admin.adminId, type: "admin" };
  const ctx = { ip: admin.ip, requestId: admin.requestId };
  await db.transaction(async (trx) => {
    const o = await lock(trx, orderId);
    ref = o.ref;
    if (o.status !== "problem") conflict("order_not_in_problem", "This order has no open problem.");
    const items = await itemsOf(trx, o.id);
    const open = items.filter((i) => i.status === "problem");
    const toRefund = open.filter((i) => input.refund_item_ids.includes(i.id));
    refunds.push(...(await refundItems(trx, o, toRefund, actor, ctx)));
    const now = new Date();
    for (const i of open.filter((x) => !input.refund_item_ids.includes(x.id))) {
      await trx("order_items").where({ id: i.id }).update({ status: "ok", resolved_at: now, updated_at: now });
    }
    await audit(trx, actor, "order.problem_resolved", o.id, ctx, undefined, { refunded: toRefund.map((i) => i.id), released: open.length - toRefund.length, note });
    const done = await settleIfDone(trx, o, "ops", actor, ctx, note);
    refunds.push(...done.refunds);
    notices.push(...done.notices);
    await customerNotice(trx, o, `${o.ref} · CRAL decided`, note);
  });
  for (const r of refunds) await executeRefund(r, ref);
  await deliver(notices);
}
