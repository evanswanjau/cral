import type { Knex } from "knex";
import { db } from "../db/client.js";
import type { BookingRow } from "../modules/bookings/db-types.js";

/**
 * Where the renter collects what they hired, read live so a corrected
 * address reaches them. Only for a **paid** booking (hire safety HS3/HS4):
 * callers check that first, so a private address never goes to someone who
 * hasn't paid. Null for a truck (it shows its route) and for a driver alone.
 */
export async function pickupPlace(
  booking: Pick<BookingRow, "vehicle_id">,
  conn: Knex | Knex.Transaction = db,
): Promise<{ address: string | null; county: string | null } | null> {
  if (!booking.vehicle_id) return null;
  const v = (await conn("vehicles").where({ id: booking.vehicle_id }).first("type", "pickup_address", "county")) as
    | { type: string; pickup_address: string | null; county: string | null }
    | undefined;
  if (!v || v.type === "truck") return null;
  return { address: v.pickup_address?.trim() || null, county: v.county };
}
