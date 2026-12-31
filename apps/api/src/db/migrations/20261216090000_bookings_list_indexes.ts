import type { Knex } from "knex";

/**
 * The Portal's Bookings list (2026-12-16) sorts on when a booking was
 * requested, when it is picked up and what it costs, and counts rows by
 * status for its tabs. Until now only `(merchant_id, status)` and
 * `hirer_id` were indexed, so every page was a sequential scan.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable("bookings", (table) => {
    table.index(["created_at"], "bookings_created_at_idx");
    table.index(["pickup_at"], "bookings_pickup_at_idx");
    table.index(["gross_amount"], "bookings_gross_amount_idx");
    table.index(["status"], "bookings_status_idx");
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable("bookings", (table) => {
    table.dropIndex(["created_at"], "bookings_created_at_idx");
    table.dropIndex(["pickup_at"], "bookings_pickup_at_idx");
    table.dropIndex(["gross_amount"], "bookings_gross_amount_idx");
    table.dropIndex(["status"], "bookings_status_idx");
  });
}
