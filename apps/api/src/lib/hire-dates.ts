import type { Knex } from "knex";
import { ApiError } from "@cral/types";
import type { BookingRow } from "../modules/bookings/db-types.js";

/**
 * Who holds a car's or a driver's dates (hire safety HS1). The one copy of
 * the overlap rule: a `confirmed` or `active` booking holds its dates, and
 * a hire may start the moment another ends. Requests and quotes hold
 * nothing, so a renter may ask for two cars and only one is ever confirmed.
 */

export interface HireDates {
  /** The booking asking, so it never clashes with itself. Omit before it exists. */
  id?: string;
  vehicle_id: string | null;
  driver_id: string | null;
  pickup_at: Date;
  dropoff_at: Date;
}

export interface DateClash {
  kind: "vehicle" | "driver";
  booking: BookingRow;
}

/** The booking already holding these dates, the vehicle's first, or null. */
export async function findDateClash(conn: Knex | Knex.Transaction, b: HireDates): Promise<DateClash | null> {
  const holding = async (column: "vehicle_id" | "driver_id", subjectId: string): Promise<BookingRow | undefined> => {
    return (await conn("bookings")
      .where(column, subjectId)
      .whereNot("id", b.id ?? "")
      .whereIn("status", ["confirmed", "active"])
      .where("pickup_at", "<", b.dropoff_at)
      .where("dropoff_at", ">", b.pickup_at)
      .first()) as BookingRow | undefined;
  };

  if (b.vehicle_id) {
    const booking = await holding("vehicle_id", b.vehicle_id);
    if (booking) return { kind: "vehicle", booking };
  }
  if (b.driver_id) {
    const booking = await holding("driver_id", b.driver_id);
    if (booking) return { kind: "driver", booking };
  }
  return null;
}

/**
 * Call first in any transaction that confirms a booking. Locks the vehicle
 * row, then the driver row - always that order, so two accepts can't
 * deadlock - and only then looks for a clash, in a statement of its own, so
 * it sees what the accept it waited for has committed.
 */
export async function lockAndAssertDatesFree(trx: Knex.Transaction, b: HireDates): Promise<void> {
  if (b.vehicle_id) await trx("vehicles").where({ id: b.vehicle_id }).forUpdate().first("id");
  if (b.driver_id) await trx("drivers").where({ id: b.driver_id }).forUpdate().first("id");
  const clash = await findDateClash(trx, b);
  if (!clash) return;
  throw new ApiError({
    status: 409,
    type: "conflict",
    code: "dates_unavailable",
    message:
      clash.kind === "vehicle"
        ? "This vehicle is already booked for those dates."
        : "This driver is already booked for those dates.",
  });
}
