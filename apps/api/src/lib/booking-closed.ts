import type { Knex } from "knex";
import type { BookingRow, HandoverRow } from "../modules/bookings/db-types.js";
import { writeAuditEntry } from "./audit.js";
import { returnToPapers } from "./booking-hold.js";
import { noticeCanAnswerAgain, noticeDatesTaken, noticeLinkedClosed } from "./booking-notices.js";
import { OPEN_REQUEST_STATUSES, QUOTE_VALID_HOURS } from "./booking-quote.js";
import { findDateClash } from "./hire-dates.js";
import { generateId } from "./ids.js";
import { bookingPapers, CLOSED_STATUSES } from "./renter-papers.js";

/**
 * What follows when a booking closes, or is paid for and so closes others
 * (hire safety HS1, HS3). Each runs in the transaction that closed it and
 * returns notification ids to deliver after commit.
 */

const HOUR = 60 * 60 * 1000;
const ANSWER_HOURS = 12;

/**
 * A handover session outlives the request that opened it, so a cancelled
 * booking's open pickup has to be shut in the same transaction. Call it
 * after the booking row is updated: every writer takes the booking first
 * and its handovers second, so a cancel and a completing pickup queue
 * instead of deadlocking.
 */
export async function closeOpenHandovers(trx: Knex.Transaction, bookingId: string): Promise<void> {
  await trx<HandoverRow>("handovers")
    .where({ booking_id: bookingId })
    .whereNotIn("state", ["completed", "expired", "failed"])
    .update({ state: "expired" });
}

/** Unanswered requests and open quotes for the same vehicle or driver over the same time. Ordered, so two callers lock them alike. */
export async function overlappingRequests(trx: Knex.Transaction, booking: BookingRow): Promise<BookingRow[]> {
  return (await trx("bookings")
    .whereNot("id", booking.id)
    .whereIn("status", [...OPEN_REQUEST_STATUSES])
    .where("pickup_at", "<", booking.dropoff_at)
    .where("dropoff_at", ">", booking.pickup_at)
    .where((q) => {
      // Neither can match when both are null.
      q.whereRaw("false");
      if (booking.vehicle_id) q.orWhere("vehicle_id", booking.vehicle_id);
      if (booking.driver_id) q.orWhere("driver_id", booking.driver_id);
    })
    .orderBy("id")) as BookingRow[];
}

/** Tells the renter about the half that is left, and asks for a licence again if the driver has gone. */
async function tellLinkedHalf(trx: Knex.Transaction, closed: BookingRow, now: Date): Promise<string[]> {
  if (!closed.linked_booking_id) return [];
  const left = (await trx("bookings").where({ id: closed.linked_booking_id }).first()) as BookingRow | undefined;
  if (!left || CLOSED_STATUSES.includes(left.status) || left.status === "completed" || left.status === "active") return [];
  // Skipped when another transaction has it: waiting here could deadlock
  // with the other half closing at the same moment.
  const free = await trx("bookings").where({ id: left.id }).forUpdate().skipLocked().first("id");
  if (free) await returnToPapers(trx, left.id, now);
  const { cleared } = await bookingPapers(left, trx);
  return [await noticeLinkedClosed(trx, closed, left, !cleared)];
}

/**
 * The dates are paid for, so nobody else can have them: every overlapping
 * request is declined with `dates_taken`. Runs whether "Require payment" is
 * on or off. Returns renter notification ids.
 */
export async function declineDatesTaken(trx: Knex.Transaction, booking: BookingRow, now: Date = new Date()): Promise<string[]> {
  const ids: string[] = [];
  for (const other of await overlappingRequests(trx, booking)) {
    // Nobody can pay a request since 2026-09-21. One paid before that is
    // owed a refund, which the owner's own decline or its expiry sends.
    if (other.payment_request_id) continue;
    const [row] = await trx<BookingRow>("bookings")
      .where({ id: other.id, status: other.status })
      .update({
        status: "declined",
        decline_reason_code: "dates_taken",
        response_due_at: null,
        commission_amount: 0,
        merchant_net_amount: 0,
      })
      .returning("*");
    if (!row) continue;
    await trx("booking_events").insert({
      id: generateId("bookingEvent"),
      booking_id: row.id,
      merchant_id: row.merchant_id,
      kind: "declined",
      tone: "grey",
      label: "Dates taken",
      body: "Another renter paid for these dates first.",
      actor_type: "system",
      actor_name: null,
    });
    await writeAuditEntry(trx, {
      actorId: null,
      actorType: "system",
      action: "booking.declined",
      entityType: "booking",
      entityId: row.id,
      before: { status: other.status },
      after: { status: "declined", reason_code: "dates_taken", taken_by: booking.id },
    });
    ids.push(await noticeDatesTaken(trx, row), ...(await tellLinkedHalf(trx, row, now)));
  }
  return ids;
}

/**
 * The dates came free, so the requests that waited get a fresh clock: 12
 * hours to answer, 48 to accept a quote. One whose pickup has passed, or
 * whose dates something else still holds, is left. Returns the owner's
 * notification ids (every one is the same owner's: same car or driver).
 */
export async function reopenWaitingRequests(trx: Knex.Transaction, booking: BookingRow, now: Date): Promise<string[]> {
  const ids: string[] = [];
  for (const other of await overlappingRequests(trx, booking)) {
    if (other.pickup_at.getTime() <= now.getTime()) continue;
    if (await findDateClash(trx, other)) continue;
    const [row] = await trx<BookingRow>("bookings")
      .where({ id: other.id, status: other.status })
      .update(
        other.status === "quoted"
          ? { quote_expires_at: new Date(now.getTime() + QUOTE_VALID_HOURS * HOUR) }
          : { response_due_at: new Date(now.getTime() + ANSWER_HOURS * HOUR) },
      )
      .returning("*");
    if (row) ids.push(await noticeCanAnswerAgain(trx, row));
  }
  return ids;
}

export interface ClosedNotices {
  merchant: Array<{ merchantId: string; id: string }>;
  renter: string[];
}

/**
 * Call in every transaction that declines, cancels, expires or releases a
 * booking, after its row is updated. `booking` is the row as it was before,
 * because only a booking that held its dates gives any back.
 */
export async function onBookingClosed(trx: Knex.Transaction, booking: BookingRow, now: Date): Promise<ClosedNotices> {
  await closeOpenHandovers(trx, booking.id);
  const held = booking.status === "confirmed" || booking.status === "active";
  const reopened = held ? await reopenWaitingRequests(trx, booking, now) : [];
  return {
    merchant: reopened.map((id) => ({ merchantId: booking.merchant_id, id })),
    renter: await tellLinkedHalf(trx, booking, now),
  };
}
