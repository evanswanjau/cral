import type { Knex } from "knex";
import type { HandoverRow } from "../modules/bookings/db-types.js";

/**
 * What follows when a booking closes (hire safety HS1).
 *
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
