import type { Knex } from "knex";
import type { BookingRow } from "../modules/bookings/db-types.js";
import { writeAuditEntry } from "./audit.js";
import { isPaidInFull } from "./booking-paid.js";
import { isHirePaymentRequired } from "./hire-settings.js";
import { bookingPapers } from "./renter-papers.js";

/**
 * How long an accepted hire holds its dates (hire safety HS3). The only
 * writer of `bookings.hold_*`.
 *
 * Two steps. **papers**: CRAL hasn't cleared every paper the hire needs, for
 * 24 hours at most. **pay**: the renter can pay, for 12 hours at most.
 * Paying ends the hold; a passed deadline releases it
 * (`modules/bookings/hold-sweep.ts`). While the switch is off nothing here
 * sets a deadline.
 */

const HOUR = 60 * 60 * 1000;
const PAPERS_HOURS = 24;
const PAY_HOURS = 12;
const PAY_MIN_HOURS = 1;
/** A pay window this short gets no "2 hours left" reminder. */
const REMIND_OVER_HOURS = 3;

/** 24 hours, or the end of the hire if that is sooner. */
export function papersDeadline(start: Date, dropoffAt: Date): Date {
  return new Date(Math.min(start.getTime() + PAPERS_HOURS * HOUR, dropoffAt.getTime()));
}

/**
 * 12 hours, or the pickup if that is sooner, but never under 1 hour: a
 * same-day hire's pickup is stored as 09:00 and may already have passed.
 */
export function payDeadline(start: Date, pickupAt: Date): Date {
  const end = Math.min(start.getTime() + PAY_HOURS * HOUR, pickupAt.getTime());
  return new Date(Math.max(end, start.getTime() + PAY_MIN_HOURS * HOUR));
}

/** The hold a screen can show. Null when paid (paying clears it), not `confirmed`, or with the switch off. */
export function holdOf(b: BookingRow): { step: "papers" | "pay"; due_at: string } | null {
  if (b.status !== "confirmed" || !b.hold_step || !b.hold_due_at) return null;
  return { step: b.hold_step, due_at: b.hold_due_at.toISOString() };
}

async function setStep(
  trx: Knex.Transaction,
  booking: BookingRow,
  step: "papers" | "pay",
  now: Date,
  restarted: boolean,
): Promise<BookingRow> {
  const due = step === "papers" ? papersDeadline(now, booking.dropoff_at) : payDeadline(now, booking.pickup_at);
  const short = step === "pay" && due.getTime() - now.getTime() <= REMIND_OVER_HOURS * HOUR;
  const [row] = await trx<BookingRow>("bookings")
    .where({ id: booking.id })
    .update({
      hold_step: step,
      hold_due_at: due,
      hold_restarted: restarted,
      // Already "reminded" when the window is too short to need one.
      hold_reminded_at: short ? now : null,
    })
    .returning("*");
  await writeAuditEntry(trx, {
    actorId: null,
    actorType: "system",
    action: "booking.hold_step_changed",
    entityType: "booking",
    entityId: booking.id,
    before: { hold_step: booking.hold_step, hold_due_at: booking.hold_due_at },
    after: { hold_step: step, hold_due_at: due },
  });
  return row!;
}

/** Locked, so a payment, a cancel and a release can't be half-way through. Null unless it is confirmed and unpaid. */
export async function lockUnpaidHire(trx: Knex.Transaction, bookingId: string): Promise<BookingRow | null> {
  const row = await trx<BookingRow>("bookings").where({ id: bookingId }).forUpdate().first();
  if (!row || row.status !== "confirmed" || (await isPaidInFull(row, trx))) return null;
  return row;
}

/**
 * Starts the clock on a booking this transaction has just confirmed or
 * locked: at pay when the papers are cleared, else at papers. Does nothing
 * when the switch is off or the booking is paid.
 */
export async function startHold(trx: Knex.Transaction, booking: BookingRow, now: Date): Promise<BookingRow> {
  if (booking.status !== "confirmed") return booking;
  if (!(await isHirePaymentRequired(trx)) || (await isPaidInFull(booking, trx))) return booking;
  const { cleared } = await bookingPapers(booking, trx);
  return setStep(trx, booking, cleared ? "pay" : "papers", now, false);
}

/** Papers to pay, once every paper the hire needs is cleared. Null when nothing changed. */
export async function startPayClockIfCleared(trx: Knex.Transaction, bookingId: string, now: Date): Promise<BookingRow | null> {
  const booking = await lockUnpaidHire(trx, bookingId);
  if (!booking || booking.hold_step !== "papers") return null;
  if (!(await bookingPapers(booking, trx)).cleared) return null;
  return setStep(trx, booking, "pay", now, booking.hold_restarted);
}

/**
 * Pay back to papers with a fresh deadline, when CRAL withdraws a paper or
 * the linked driver drops out and a licence is now needed. Once per
 * booking; after that the deadline it has stands. Null when nothing changed.
 */
export async function returnToPapers(trx: Knex.Transaction, bookingId: string, now: Date): Promise<BookingRow | null> {
  const booking = await lockUnpaidHire(trx, bookingId);
  if (!booking || booking.hold_step !== "pay" || booking.hold_restarted) return null;
  if ((await bookingPapers(booking, trx)).cleared) return null;
  return setStep(trx, booking, "papers", now, true);
}

const NO_HOLD = { hold_step: null, hold_due_at: null, hold_reminded_at: null } as const;

/** The booking is paid in full: no clock any more. */
export async function endHold(trx: Knex.Transaction, bookingId: string): Promise<void> {
  await trx<BookingRow>("bookings").where({ id: bookingId }).update(NO_HOLD);
}

/** The switch changed: no confirmed booking keeps a deadline. Returns how many had one. */
export async function clearHolds(trx: Knex.Transaction, onlyBookingIds?: string[]): Promise<number> {
  return trx<BookingRow>("bookings")
    .where({ status: "confirmed" })
    .whereNotNull("hold_step")
    .modify((q) => {
      if (onlyBookingIds) q.whereIn("id", onlyBookingIds);
    })
    .update(NO_HOLD);
}

/** The pay deadline has passed, whether or not the sweep has run yet. */
export async function payDeadlinePassed(booking: BookingRow, now: Date = new Date()): Promise<boolean> {
  const over = booking.hold_step === "pay" && !!booking.hold_due_at && booking.hold_due_at.getTime() <= now.getTime();
  return over && booking.status === "confirmed" && (await isHirePaymentRequired());
}

/** The sweep saw to the reminder. */
export async function markReminded(trx: Knex.Transaction, bookingId: string, now: Date): Promise<void> {
  await trx<BookingRow>("bookings").where({ id: bookingId }).update({ hold_reminded_at: now });
}
