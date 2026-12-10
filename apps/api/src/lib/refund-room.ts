import type { Knex } from "knex";
import { writeAuditEntry } from "./audit.js";

/**
 * The one limit on money going back (owner's rule, 2026-12-10): **the
 * refunds on a payment never total more than it took, whatever their
 * reasons.** Every place that records a refund asks here first, and
 * `lib/disbursements.ts#createRefundDisbursement` checks again at the send.
 *
 * Nothing here throws, and no SQL error is caught: these run inside the
 * caller's transaction, where a swallowed error would abort it anyway.
 *
 * A failed refund still takes up room once any attempt was handed to the
 * adapter (`sent_at` set), including one the rail refused: a refusal isn't
 * proof nothing moved. Only a refund with no handed-over attempt frees it.
 */

/** True for a refund whose money has left, may have left, or is leaving. */
const MAY_HAVE_LEFT = `(r.status = 'success' OR EXISTS (
  SELECT 1 FROM disbursements d
   WHERE d.refund_id = r.id AND (d.status <> 'failed' OR d.sent_at IS NOT NULL)))`;

/** Why a payment has less to give back than was asked. */
export type RefundLimit = "already_refunded" | "refund_not_sent" | "earlier_refund_failed_after_send";

/**
 * What can still go back on a payment, in cents. Locks the payment row, so
 * two refunds for different reasons queue here; the sum is read by a second
 * statement, after the lock, so it sees what the other one committed.
 */
export async function refundRoom(trx: Knex.Transaction, paymentRequestId: string): Promise<{ room: number; why: RefundLimit }> {
  const payment = (await trx("payment_requests").where({ id: paymentRequestId, status: "success" }).forUpdate().first("amount_amount")) as
    | { amount_amount: number | string }
    | undefined;
  const { rows } = await trx.raw<{ rows: Array<{ total: string; unsettled: boolean; unsent: boolean }> }>(
    `SELECT COALESCE(SUM(r.amount_amount), 0) AS total, COALESCE(BOOL_OR(r.status = 'failed'), false) AS unsettled,
            COALESCE(BOOL_OR(r.status = 'pending' AND NOT EXISTS (SELECT 1 FROM disbursements d WHERE d.refund_id = r.id)), false) AS unsent
       FROM refunds r
      WHERE r.payment_request_id = ? AND (r.status = 'pending' OR ${MAY_HAVE_LEFT})`,
    [paymentRequestId],
  );
  return {
    room: Math.max(0, Number(payment?.amount_amount ?? 0) - Number(rows[0]?.total ?? 0)),
    why: rows[0]?.unsettled ? "earlier_refund_failed_after_send" : rows[0]?.unsent ? "refund_not_sent" : "already_refunded",
  };
}

/**
 * How much of `asked` may go back on this payment: all of it, what is left,
 * or 0 (skip the refund). Giving less than asked is logged and audited as
 * `refund.limited` in the caller's transaction, for Ops to look at.
 */
export async function limitRefund(
  trx: Knex.Transaction,
  input: {
    paymentRequestId: string;
    asked: number;
    reason: string;
    /** What the refund is for within its subject, e.g. an order item. */
    scope?: string;
    entityType: "booking" | "order" | "checkout";
    entityId: string;
    actorId: string | null;
    actorType: "user" | "admin" | "system";
    requestId: string | null;
    ip: string | null;
  },
): Promise<number> {
  if (input.asked <= 0) return 0;
  const { room, why } = await refundRoom(trx, input.paymentRequestId);
  const given = Math.min(input.asked, room);
  if (given < input.asked) {
    const detail = {
      payment_request_id: input.paymentRequestId,
      reason: input.reason,
      ...(input.scope ? { scope: input.scope } : {}),
      asked: input.asked,
      room,
      given,
      why,
    };
    console.warn(`[refund] limited on ${input.entityType} ${input.entityId}: ${JSON.stringify(detail)}`);
    await writeAuditEntry(trx, {
      actorId: input.actorId,
      actorType: input.actorType,
      action: "refund.limited",
      entityType: input.entityType,
      entityId: input.entityId,
      after: detail,
      requestId: input.requestId,
      ip: input.ip,
    });
  }
  return given;
}

/**
 * The last check, at the send. Null when this refund may go out, else why
 * not (its `failure_reason`): an earlier attempt of its own may already have
 * paid it, or with the payment's other refunds it would pass what came in.
 * The payment row must already be locked.
 */
export async function sendBlock(
  trx: Knex.Transaction,
  refund: { id: string; payment_request_id: string; amount_amount: number },
  paidCents: number,
): Promise<string | null> {
  const { rows } = await trx.raw<{ rows: Array<{ others: string; own: boolean }> }>(
    `SELECT COALESCE(SUM(r.amount_amount) FILTER (WHERE r.id <> ?), 0) AS others, COALESCE(BOOL_OR(r.id = ?), false) AS own
       FROM refunds r
      WHERE r.payment_request_id = ? AND ${MAY_HAVE_LEFT}`,
    [refund.id, refund.id, refund.payment_request_id],
  );
  if (rows[0]?.own) return MAY_HAVE_GONE_OUT;
  return Number(rows[0]?.others ?? 0) + Number(refund.amount_amount) > paidCents ? WOULD_PASS_PAYMENT : null;
}

/** Fixed wording: Ops reads these to decide whether to pay by hand. */
export const MAY_HAVE_GONE_OUT = "An earlier attempt may have gone out. Check with the bank before paying by hand.";
export const WOULD_PASS_PAYMENT = "Not sent: it would pass what the payment took. Check its other refunds before paying by hand.";
