import type { Knex } from "knex";
import { db } from "../db/client.js";
import type { BookingRow } from "../modules/bookings/db-types.js";

/**
 * What "paid" means for a hire (hire safety HS2, HS3): the payment on the
 * booking (`bookings.payment_request_id`) is for the whole price. A late or
 * duplicate payment goes back and never lands there. The pay endpoint also
 * takes the 15% deposit alone, which does land there, so the purpose is
 * checked: a deposit never makes the owner payable, never starts a hire and
 * never stops a hold (owner's call for payouts, 2027-01-02).
 *
 * The one copy of the rule: payouts, holds, pickup, cancellation and the
 * merchant's `payment_state` all read it from here.
 */
export function wherePaidInFull(qb: Knex.QueryBuilder, alias: string): void {
  qb.whereExists(function paidInFull() {
    this.select(db.raw("1"))
      .from("payment_requests as paid")
      .whereRaw("paid.id = ??", [`${alias}.payment_request_id`])
      .where("paid.purpose", "full");
  });
}

export async function isPaidInFull(
  booking: Pick<BookingRow, "payment_request_id">,
  conn: Knex | Knex.Transaction = db,
): Promise<boolean> {
  if (!booking.payment_request_id) return false;
  return !!(await conn("payment_requests").where({ id: booking.payment_request_id, purpose: "full" }).first("id"));
}
