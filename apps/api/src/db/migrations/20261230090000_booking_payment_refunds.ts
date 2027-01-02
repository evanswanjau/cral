import type { Knex } from "knex";

/**
 * Hire safety HS1: a booking's late and duplicate payments go back.
 *
 * One refund per booking and reason stays the rule for an ending (declined,
 * expired, cancelled). Money that could not be applied is owed per payment
 * instead: two late payments for one closed booking are two refunds, as
 * garage orders already have.
 */
const PER_PAYMENT = `reason IN ('booking_closed', 'booking_duplicate')`;

export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable("refunds", (table) => {
    table.dropUnique(["booking_id", "reason"]);
  });
  await knex.raw(
    `CREATE UNIQUE INDEX refunds_booking_reason ON refunds (booking_id, reason)
      WHERE booking_id IS NOT NULL AND reason NOT IN ('booking_closed', 'booking_duplicate')`,
  );
  await knex.raw(
    `CREATE UNIQUE INDEX refunds_booking_payment_reason ON refunds (payment_request_id, reason)
      WHERE booking_id IS NOT NULL AND ${PER_PAYMENT}`,
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`DROP INDEX IF EXISTS refunds_booking_payment_reason`);
  await knex.raw(`DROP INDEX IF EXISTS refunds_booking_reason`);
  // The old constraint can't hold two late payments of one booking.
  await knex("refunds").whereNotNull("booking_id").whereRaw(PER_PAYMENT).delete();
  await knex.schema.alterTable("refunds", (table) => {
    table.unique(["booking_id", "reason"]);
  });
}
