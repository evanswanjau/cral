import type { Knex } from "knex";
import { nairobiDeadline } from "@cral/types";
import type { BookingRow } from "../modules/bookings/db-types.js";
import { subjectOf } from "./booking-subject.js";
import { notify } from "./notifications.js";
import { pickupPlace } from "./pickup-address.js";

/**
 * What the hold tells people (hire safety HS3), in one place. Each writes a
 * feed row in the caller's transaction and returns its id; the caller
 * enqueues delivery after commit. Nothing here names another renter, and
 * nothing sent to an owner carries the commission rate or a deposit.
 */

const toRenter = (trx: Knex.Transaction, b: BookingRow, title: string, body: string): Promise<string> =>
  notify(trx, { userId: b.hirer_id, category: "booking", title, body, ref: b.ref, subjectType: "booking", subjectId: b.id });

const toOwner = (trx: Knex.Transaction, b: BookingRow, title: string, body: string): Promise<string> =>
  notify(trx, { merchantId: b.merchant_id, category: "booking", title, body, ref: b.ref, subjectType: "booking", subjectId: b.id });

/** What the renter does next on an accepted booking, with the deadline when there is one. */
export function holdStepLine(b: BookingRow): string {
  if (!b.hold_step || !b.hold_due_at) return "Open the booking to pay by M-Pesa and lock in your dates.";
  const by = nairobiDeadline(b.hold_due_at);
  return b.hold_step === "pay"
    ? `Pay by ${by} or the dates are released.`
    : `The dates are held for you until ${by} while CRAL checks your papers. We'll tell you when you can pay.`;
}

export async function noticeAccepted(trx: Knex.Transaction, b: BookingRow): Promise<string> {
  const subject = await subjectOf(b);
  return toRenter(trx, b, `${b.ref} accepted`, `${subject.forRenter.long}. ${holdStepLine(b)}`);
}

/** A booking accepted before "Require payment" was turned on has just been given a deadline. */
export async function noticeHoldStarted(trx: Knex.Transaction, b: BookingRow): Promise<string> {
  return toRenter(trx, b, `${b.ref}: your dates now have a deadline`, holdStepLine(b));
}

export async function noticePayNow(trx: Knex.Transaction, b: BookingRow): Promise<string> {
  return toRenter(trx, b, `${b.ref}: you can pay now`, `Your papers are cleared. ${holdStepLine(b)}`);
}

export async function noticePayReminder(trx: Knex.Transaction, b: BookingRow): Promise<string> {
  return toRenter(trx, b, `${b.ref}: not paid yet`, holdStepLine(b));
}

export async function noticePaid(trx: Knex.Transaction, b: BookingRow): Promise<{ renter: string; owner: string }> {
  const [subject, place] = [await subjectOf(b), await pickupPlace(b, trx)];
  // A hire already under way, or over, can still be paid late.
  const before = b.status === "confirmed";
  const where = !before || !place
    ? ""
    : place.address
      ? ` Pick up at ${place.address}.`
      : ` Pick up in ${place.county ?? "the county on the booking"}. Contact CRAL support for the exact place.`;
  return {
    renter: await toRenter(trx, b, `${b.ref} paid`, before ? `${subject.forRenter.long} is yours for these dates.${where}` : `We've received your payment for ${subject.forRenter.long}.`),
    owner: await toOwner(trx, b, `${b.ref} paid`, `The renter has paid for ${subject.long}.${before ? " You can start the hire at pickup." : ""}`),
  };
}

export async function noticeReleased(
  trx: Knex.Transaction,
  b: BookingRow,
  reason: NonNullable<BookingRow["close_reason"]>,
  refunded: boolean,
): Promise<{ renter: string; owner: string }> {
  const money = refunded ? "What you paid is on its way back." : "Nothing was charged.";
  const subject = await subjectOf(b);
  return {
    renter: await toRenter(
      trx,
      b,
      `${b.ref}: dates released`,
      reason === "not_paid"
        ? `Payment didn't arrive in time, so these dates were released. ${money}`
        : `Your papers weren't cleared in time, so these dates were released. ${money}`,
    ),
    owner: await toOwner(
      trx,
      b,
      `${b.ref}: dates open again`,
      reason === "not_paid"
        ? `The renter didn't pay in time. ${subject.long} is free for those dates.`
        : `The renter's papers weren't cleared in time. ${subject.long} is free for those dates.`,
    ),
  };
}

export async function noticeRenterCancelled(trx: Knex.Transaction, b: BookingRow, reason: string | null): Promise<string> {
  return toOwner(trx, b, `${b.ref} cancelled by the renter`, reason?.trim() || "Those dates are open again.");
}

export async function noticeDatesTaken(trx: Knex.Transaction, b: BookingRow): Promise<string> {
  const subject = await subjectOf(b);
  return toRenter(
    trx,
    b,
    `${b.ref}: dates taken`,
    `${subject.forRenter.long} went to another renter for those dates. Nothing was charged.`,
  );
}

export async function noticeCanAnswerAgain(trx: Knex.Transaction, b: BookingRow): Promise<string> {
  return toOwner(
    trx,
    b,
    `${b.ref}: dates free again`,
    b.status === "quoted"
      ? "The other booking for these dates is off. The renter has 48 hours to accept your quote."
      : "The other booking for these dates is off. You have 12 hours to answer this request.",
  );
}

/** One half of a car and driver pair fell through; `left` still stands. */
export async function noticeLinkedClosed(
  trx: Knex.Transaction,
  closed: BookingRow,
  left: BookingRow,
  papersNeeded: boolean,
): Promise<string> {
  const gone = closed.vehicle_id ? "car" : "driver";
  const stays = left.vehicle_id ? "car" : "driver";
  const papers =
    papersNeeded && left.vehicle_id ? " Without the driver, CRAL needs to clear your driving licence for it." : "";
  return toRenter(
    trx,
    left,
    `The ${gone} on ${closed.ref} fell through`,
    `Your ${stays} booking ${left.ref} still stands. Open it to keep it or cancel it.${papers}`,
  );
}
