import type { Knex } from "knex";
import { db } from "../db/client.js";
import { generateId } from "./ids.js";
import { writeAuditEntry } from "./audit.js";
import { createRefundDisbursement, sendDisbursement } from "./disbursements.js";
import { limitRefund } from "./refund-room.js";

/**
 * Sending a renter's money back.
 *
 * Built for the 2026-09-20 call that moved payment ahead of the owner's
 * decision. That call was reversed on 2026-09-21 - a renter pays only
 * after acceptance - so the common case is now nothing to refund, and
 * `recordRefund` returns null rather than writing a row.
 *
 * It is deliberately kept, not deleted. A merchant cancelling a booking
 * they already accepted and were paid for owes the money back; so does
 * any booking taken under the brief pay-first flow. `bookings.refund_
 * amount` alone is bookkeeping, not a refund.
 *
 * Shaped like `notify()` and `writeAuditEntry`: the obligation is
 * recorded inside the caller's own transaction, and the actual send is
 * attempted only after that transaction commits. A provider timeout must
 * not roll back the decline that caused it - the same reasoning as the
 * payout-query email and the notification-delivery enqueue.
 */

/**
 * Why a booking's payment goes back. The first four end the booking and
 * are owed once per booking. The last two are money that could not be
 * applied, owed once per payment (HS1): `booking_closed` - it arrived after
 * the booking had ended; `booking_duplicate` - the booking was already paid.
 */
export type RefundReason =
  | "declined"
  | "expired"
  | "merchant_cancelled"
  | "hirer_cancelled"
  | "booking_closed"
  | "booking_duplicate";

/** The reasons that are about one payment, not the booking's ending. */
export type BookingPaymentRefundReason = Extract<RefundReason, "booking_closed" | "booking_duplicate">;

/**
 * Why a garage order's payment goes back (Phase 4 GS3):
 * `order_duplicate` - a second payment landed for a quote already paid;
 * `order_closed` - money arrived for an order that was cancelled first;
 * `order_refunded` - Ops upheld the customer's problem.
 */
export type OrderRefundReason = "order_duplicate" | "order_closed" | "order_refunded";

export interface RefundRow {
  id: string;
  booking_id: string | null;
  order_id: string | null;
  payment_request_id: string;
  amount_amount: number;
  amount_currency: string;
  phone: string;
  reason: RefundReason | OrderRefundReason;
  status: "pending" | "success" | "failed";
  provider: string;
  provider_ref: string | null;
  failure_reason: string | null;
}

/**
 * Records what is owed, in the caller's transaction. Returns the refund
 * id to hand to `executeRefund` after commit, or null when there is
 * nothing to refund - an unpaid booking is the normal case for a request
 * the owner turned down inside the window, and must not create a row.
 *
 * The payment is the one that paid for the booking
 * (`bookings.payment_request_id`), never just the newest success: that
 * could be a duplicate which has already gone back (HS1). Callers update
 * the booking first, so its row is locked and a payment landing at the same
 * moment is either seen here or refunded as `booking_closed`.
 *
 * Idempotent on `(booking_id, reason)`, by the unique index. Across
 * reasons, `limitRefund` keeps the payment from going back twice.
 */
export async function recordRefund(
  trx: Knex.Transaction,
  input: {
    bookingId: string;
    reason: Exclude<RefundReason, BookingPaymentRefundReason>;
    actorId: string | null;
    requestId: string | null;
    ip: string | null;
    /**
     * Partial refund, in cents. A merchant cancelling after the pickup
     * hour keeps a 25% fee, so the renter gets the balance back, not the
     * whole payment. Omitted means refund everything that came in.
     * Clamped to the payment - a refund can never exceed it.
     */
    amountCents?: number;
  },
): Promise<string | null> {
  const payment = (await trx("payment_requests")
    .where({ booking_id: input.bookingId, status: "success" })
    .where("id", trx("bookings").where({ id: input.bookingId }).select("payment_request_id"))
    .first()) as
    | { id: string; amount_amount: number; amount_currency: string; phone: string; provider: string }
    | undefined;
  if (!payment) return null;

  const asked = Math.max(0, Math.min(input.amountCents ?? payment.amount_amount, payment.amount_amount));
  // Nothing owed (a full late-cancellation fee, say) is not a refund.
  if (asked === 0) return null;

  // Already refunded for this reason: nothing more owed, nothing to log.
  if (await trx("refunds").where({ booking_id: input.bookingId, reason: input.reason }).first("id")) return null;
  const amount = await limitRefund(trx, {
    paymentRequestId: payment.id,
    asked,
    reason: input.reason,
    entityType: "booking",
    entityId: input.bookingId,
    actorId: input.actorId,
    actorType: input.actorId ? "user" : "system",
    requestId: input.requestId,
    ip: input.ip,
  });
  if (amount === 0) return null;

  const id = generateId("refund");
  const [row] = (await trx("refunds")
    .insert({
      id,
      booking_id: input.bookingId,
      payment_request_id: payment.id,
      amount_amount: amount,
      amount_currency: payment.amount_currency,
      phone: payment.phone,
      reason: input.reason,
      status: "pending",
      provider: payment.provider,
    })
    // Names the partial index (20261230090000), predicate and all.
    .onConflict(
      trx.raw("(booking_id, reason) WHERE booking_id IS NOT NULL AND reason NOT IN ('booking_closed', 'booking_duplicate')"),
    )
    .ignore()
    .returning("id")) as Array<{ id: string }>;

  // `ignore()` returns nothing when the row already existed - this
  // booking was already refunded for this reason, so there is no second
  // obligation and nothing to send.
  if (!row) return null;

  await writeAuditEntry(trx, {
    actorId: input.actorId,
    actorType: input.actorId ? "user" : "system",
    action: "refund.recorded",
    entityType: "booking",
    entityId: input.bookingId,
    after: { refund_id: id, reason: input.reason, amount },
    requestId: input.requestId,
    ip: input.ip,
  });

  return id;
}

/**
 * A booking payment that could not be applied, sent back whole (HS1), in
 * `applySettlement`'s transaction. Per payment, not per booking: two late
 * payments for one closed booking are two refunds. Returns the refund id
 * for `executeRefund` after commit, or null when this payment has nothing
 * left to give back.
 */
export async function recordBookingPaymentRefund(
  trx: Knex.Transaction,
  input: {
    bookingId: string;
    paymentRequestId: string;
    reason: BookingPaymentRefundReason;
    requestId: string | null;
    ip: string | null;
  },
): Promise<string | null> {
  const payment = (await trx("payment_requests")
    .where({ id: input.paymentRequestId, booking_id: input.bookingId, status: "success" })
    .first()) as
    | { id: string; amount_amount: number; amount_currency: string; phone: string; provider: string }
    | undefined;
  if (!payment) return null;

  // Already refunded for this reason: nothing more owed, nothing to log.
  const replay = await trx("refunds")
    .where({ payment_request_id: payment.id, reason: input.reason })
    .whereNotNull("booking_id")
    .first("id");
  if (replay) return null;
  const amount = await limitRefund(trx, {
    paymentRequestId: payment.id,
    asked: payment.amount_amount,
    reason: input.reason,
    entityType: "booking",
    entityId: input.bookingId,
    actorId: null,
    actorType: "system",
    requestId: input.requestId,
    ip: input.ip,
  });
  if (amount === 0) return null;

  const id = generateId("refund");
  const [row] = (await trx("refunds")
    .insert({
      id,
      booking_id: input.bookingId,
      payment_request_id: payment.id,
      amount_amount: amount,
      amount_currency: payment.amount_currency,
      phone: payment.phone,
      reason: input.reason,
      status: "pending",
      provider: payment.provider,
    })
    .onConflict(
      trx.raw("(payment_request_id, reason) WHERE booking_id IS NOT NULL AND reason IN ('booking_closed', 'booking_duplicate')"),
    )
    .ignore()
    .returning("id")) as Array<{ id: string }>;
  if (!row) return null;

  await writeAuditEntry(trx, {
    actorId: null,
    actorType: "system",
    action: "refund.recorded",
    entityType: "booking",
    entityId: input.bookingId,
    after: { refund_id: id, reason: input.reason, amount, payment_request_id: payment.id },
    requestId: input.requestId,
    ip: input.ip,
  });
  return id;
}

/**
 * A garage order's refund of one payment, in the caller's transaction.
 * An order can carry two payments (the original quote and an extra-work
 * quote), so the obligation is per payment: the partial unique index on
 * `(payment_request_id, reason)` stops the same reason twice, and
 * `limitRefund` stops two reasons sending the same money back twice.
 * Returns the refund id for `executeRefund` after commit, or null when this
 * payment has nothing left to give back.
 */
export async function recordOrderRefund(
  trx: Knex.Transaction,
  input: {
    orderId: string;
    paymentRequestId: string;
    reason: OrderRefundReason;
    actorId: string | null;
    actorType?: "user" | "admin" | "system";
    requestId: string | null;
    ip: string | null;
  },
): Promise<string | null> {
  const payment = (await trx("payment_requests")
    .where({ id: input.paymentRequestId, order_id: input.orderId, status: "success" })
    .first()) as
    | { id: string; amount_amount: number; amount_currency: string; phone: string; provider: string }
    | undefined;
  if (!payment) return null;

  // Already refunded for this reason: nothing more owed, nothing to log.
  const replay = await trx("refunds")
    .where({ payment_request_id: payment.id, reason: input.reason })
    .whereNotNull("order_id")
    .whereNull("scope_key")
    .first("id");
  if (replay) return null;
  const amount = await limitRefund(trx, {
    paymentRequestId: payment.id,
    asked: payment.amount_amount,
    reason: input.reason,
    entityType: "order",
    entityId: input.orderId,
    actorId: input.actorId,
    actorType: input.actorType ?? (input.actorId ? "user" : "system"),
    requestId: input.requestId,
    ip: input.ip,
  });
  if (amount === 0) return null;

  const id = generateId("refund");
  // Raw for the partial index's arbiter (`WHERE order_id IS NOT NULL AND scope_key IS NULL`, PT8).
  const inserted = await trx.raw<{ rows: Array<{ id: string }> }>(
    `INSERT INTO refunds
       (id, booking_id, order_id, payment_request_id, amount_amount, amount_currency, phone, reason, status, provider, created_at, updated_at)
     VALUES (?, NULL, ?, ?, ?, ?, ?, ?, 'pending', ?, now(), now())
     ON CONFLICT (payment_request_id, reason) WHERE order_id IS NOT NULL AND scope_key IS NULL DO NOTHING
     RETURNING id`,
    [id, input.orderId, payment.id, amount, payment.amount_currency, payment.phone, input.reason, payment.provider],
  );
  const row = inserted.rows[0];
  if (!row) return null;

  await writeAuditEntry(trx, {
    actorId: input.actorId,
    actorType: input.actorType ?? (input.actorId ? "user" : "system"),
    action: "refund.recorded",
    entityType: "order",
    entityId: input.orderId,
    after: { refund_id: id, reason: input.reason, amount, payment_request_id: payment.id },
    requestId: input.requestId,
    ip: input.ip,
  });
  return id;
}

/**
 * Sends the refund, after the caller's transaction has committed, by Send
 * to M-Pesa through `lib/disbursements.ts` - the same rail as merchant
 * payouts. The refund row stays `pending` until that attempt settles; the
 * disbursement's callback / status lookup moves it to `success` or
 * `failed`.
 *
 * Never throws. A refund that can't be started (no usable phone on the
 * payment) is marked `failed` with the reason, for a human to settle by
 * hand (one `sendBlock` stopped is checked first, as its reason says) -
 * letting it bubble would turn "we owe you money" into a 500 on the
 * merchant's decline button, which helps nobody and loses the record.
 */
export async function executeRefund(refundId: string, bookingRef: string): Promise<void> {
  const refund = (await db("refunds").where({ id: refundId }).first()) as RefundRow | undefined;
  if (!refund || refund.status !== "pending") return;

  let disbursementId: string;
  try {
    disbursementId = await db.transaction((trx) => createRefundDisbursement(trx, refund.id));
  } catch (err) {
    // One statement: a refund with an attempt still out (or already through)
    // is not failed, whatever stopped this second one.
    await db("refunds")
      .where({ id: refund.id, status: "pending" })
      .whereNotExists(db("disbursements").select(db.raw("1")).where({ refund_id: refund.id }).whereNot({ status: "failed" }))
      .update({
        status: "failed",
        failure_reason: err instanceof Error ? err.message : String(err),
        updated_at: new Date(),
      });
    return;
  }
  await sendDisbursement(disbursementId, `Refund ${bookingRef}`);
}
