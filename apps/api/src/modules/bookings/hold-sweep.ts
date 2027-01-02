import type { Knex } from "knex";
import { db } from "../../db/client.js";
import { writeAuditEntry } from "../../lib/audit.js";
import { onBookingClosed } from "../../lib/booking-closed.js";
import { endHold, lockUnpaidHire, markReminded, startHold, startPayClockIfCleared } from "../../lib/booking-hold.js";
import { noticeHoldStarted, noticePayNow, noticePayReminder, noticeReleased } from "../../lib/booking-notices.js";
import { wherePaidInFull } from "../../lib/booking-paid.js";
import { isHirePaymentRequired } from "../../lib/hire-settings.js";
import { generateId } from "../../lib/ids.js";
import { executeRefund, recordRefund } from "../../lib/refunds.js";
import { enqueueClosedNotices, enqueueRenterNotificationDelivery } from "../../jobs/notification-delivery.js";
import type { BookingRow } from "./db-types.js";

/**
 * Keeps accepted, unpaid hires to their deadlines (hire safety HS3). Run
 * every 5 minutes by `jobs/booking-expiry.ts`; does nothing while "Require
 * payment" is off. Every step locks the booking and looks again, so a
 * payment or a cancel landing at the same moment wins or waits.
 */

const MINUTE = 60 * 1000;
const REMIND_BEFORE_MS = 2 * 60 * MINUTE;
/** Time for a lost M-Pesa callback to be recovered before the dates go. */
const UNDECIDED_PROMPT_MS = 15 * MINUTE;

export async function sweepHolds(
  now: Date = new Date(),
  /** Tests only: leave other files' bookings alone. */
  onlyBookingIds?: string[],
): Promise<{ started: number; reminded: number; released: number }> {
  const counts = { started: 0, reminded: 0, released: 0 };
  if (!(await isHirePaymentRequired())) return counts;

  const waiting = () => unpaidHires(onlyBookingIds);

  // 1. Accepted before the switch went on: give it a deadline. One whose
  // hire is already over is left for a person.
  for (const id of await waiting().whereNull("hold_step").where("dropoff_at", ">", now).pluck("id")) {
    counts.started += await step(async (trx) => {
      const b = await lockUnpaidHire(trx, id as string);
      if (!b || b.hold_step) return null;
      const held = await startHold(trx, b, now);
      return held.hold_step ? noticeHoldStarted(trx, held) : null;
    });
  }

  // 2. Papers cleared, but the decision's own transaction missed this one.
  for (const id of await waiting().where({ hold_step: "papers" }).pluck("id")) {
    await step(async (trx) => {
      const b = await startPayClockIfCleared(trx, id as string, now);
      return b ? noticePayNow(trx, b) : null;
    });
  }

  // 3. Two hours left to pay, said once.
  const soon = new Date(now.getTime() + REMIND_BEFORE_MS);
  const toRemind = waiting()
    .where({ hold_step: "pay" })
    .whereNull("hold_reminded_at")
    .where("hold_due_at", ">", now)
    .where("hold_due_at", "<=", soon);
  for (const id of await toRemind.pluck("id")) {
    counts.reminded += await step(async (trx) => {
      const b = await lockUnpaidHire(trx, id as string);
      if (!b || b.hold_step !== "pay" || b.hold_reminded_at || !b.hold_due_at) return null;
      if (b.hold_due_at.getTime() <= now.getTime() || b.hold_due_at.getTime() > soon.getTime()) return null;
      await markReminded(trx, b.id, now);
      return noticePayReminder(trx, b);
    });
  }

  // 4. Out of time.
  for (const id of await waiting().where("hold_due_at", "<=", now).pluck("id")) {
    if (await releaseHold(id as string, now)) counts.released += 1;
  }
  return counts;
}

function unpaidHires(onlyBookingIds?: string[]) {
  return db("bookings")
    .where({ status: "confirmed" })
    .whereNot((q) => wherePaidInFull(q, "bookings"))
    .modify((q) => {
      if (onlyBookingIds) q.whereIn("id", onlyBookingIds);
    })
    .orderBy("id");
}

/** One booking's step: runs `act`, then delivers the renter's notice it returned. 1 when it did something. */
async function step(act: (trx: Knex.Transaction) => Promise<string | null>): Promise<0 | 1> {
  const notice = await db.transaction(act);
  if (!notice) return 0;
  await enqueueRenterNotificationDelivery([notice]);
  return 1;
}

async function releaseHold(bookingId: string, now: Date): Promise<boolean> {
  const done = await db.transaction(async (trx) => {
    const b = await lockUnpaidHire(trx, bookingId);
    if (!b || !b.hold_step || !b.hold_due_at || b.hold_due_at.getTime() > now.getTime()) return null;
    const undecided = await trx("payment_requests")
      .where({ booking_id: b.id, status: "pending" })
      .where("created_at", ">", new Date(now.getTime() - UNDECIDED_PROMPT_MS))
      .first("id");
    if (undecided) return null;

    const reason = b.hold_step === "pay" ? ("not_paid" as const) : ("papers_not_cleared" as const);
    await trx<BookingRow>("bookings").where({ id: b.id }).update({
      status: "expired",
      close_reason: reason,
      commission_amount: 0,
      merchant_net_amount: 0,
    });
    await endHold(trx, b.id);
    // Null unless a deposit was paid on its own: that is not payment in
    // full, so it holds nothing, and it goes back.
    const refundId = await recordRefund(trx, { bookingId: b.id, reason: "expired", actorId: null, requestId: null, ip: null });
    if (refundId) {
      const refund = await trx("refunds").where({ id: refundId }).first("amount_amount", "amount_currency");
      await trx<BookingRow>("bookings")
        .where({ id: b.id })
        .update({ refund_amount: refund.amount_amount, refund_currency: refund.amount_currency });
    }
    const closed = await onBookingClosed(trx, b, now);
    await trx("booking_events").insert({
      id: generateId("bookingEvent"),
      booking_id: b.id,
      merchant_id: b.merchant_id,
      kind: "hold_released",
      tone: "grey",
      label: "Dates released",
      body:
        reason === "not_paid"
          ? "Payment didn't arrive in time. The dates are open again."
          : "The renter's papers weren't cleared in time. The dates are open again.",
      actor_type: "system",
      actor_name: null,
    });
    await writeAuditEntry(trx, {
      actorId: null,
      actorType: "system",
      action: "booking.hold_released",
      entityType: "booking",
      entityId: b.id,
      before: { status: b.status, hold_step: b.hold_step, hold_due_at: b.hold_due_at },
      after: { status: "expired", close_reason: reason, refund_id: refundId },
    });
    const told = await noticeReleased(trx, b, reason, refundId !== null);
    closed.renter.push(told.renter);
    closed.merchant.push({ merchantId: b.merchant_id, id: told.owner });
    return { ref: b.ref, refundId, closed };
  });
  if (!done) return false;
  await enqueueClosedNotices(done.closed);
  if (done.refundId) await executeRefund(done.refundId, done.ref);
  return true;
}
