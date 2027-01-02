import type { Knex } from "knex";
import { db } from "../db/client.js";
import type { BookingRow } from "../modules/bookings/db-types.js";
import { isPaidInFull } from "./booking-paid.js";
import { OPEN_REQUEST_STATUSES } from "./booking-quote.js";
import { bookingPapers, CLOSED_STATUSES } from "./renter-papers.js";

/**
 * Who may cancel, and when it is free (hire safety HS3).
 *
 * A paid hire is stuck when it can't start and the renter didn't cause it:
 * CRAL withdrew a paper, or the linked car or driver fell through. Either
 * side can then cancel at any time for a full refund and no fee (owner's
 * decision, 2026-12-30). The 25% late fee stands in every other case.
 */
export async function isStuckHire(booking: BookingRow, conn: Knex | Knex.Transaction = db): Promise<boolean> {
  if (booking.status !== "confirmed" || !(await isPaidInFull(booking, conn))) return false;
  if (!(await bookingPapers(booking, conn)).cleared) return true;
  if (!booking.linked_booking_id) return false;
  const linked = (await conn("bookings").where({ id: booking.linked_booking_id }).first("status")) as
    | Pick<BookingRow, "status">
    | undefined;
  return !!linked && CLOSED_STATUSES.includes(linked.status);
}

/** A request any time; an accepted hire until its pickup time, or after it when stuck. */
export async function canRenterCancel(booking: BookingRow, conn: Knex | Knex.Transaction = db): Promise<boolean> {
  if ((OPEN_REQUEST_STATUSES as readonly string[]).includes(booking.status)) return true;
  if (booking.status !== "confirmed") return false;
  return Date.now() < booking.pickup_at.getTime() || (await isStuckHire(booking, conn));
}
