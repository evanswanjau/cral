import type { Knex } from "knex";

/**
 * Hire safety HS3: an accepted hire holds its dates for a limited time.
 *
 * The booking keeps the status `confirmed`; these columns say which step of
 * the hold it is on and when that step ends. Only `lib/booking-hold.ts`
 * writes the `hold_*` columns. All null on a paid booking, and on every
 * booking while "Require payment" is off.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable("bookings", (table) => {
    // "papers" | "pay"
    table.string("hold_step", 10).nullable();
    table.timestamp("hold_due_at", { useTz: true }).nullable();
    // The one fresh papers deadline a booking gets when a cleared paper is withdrawn.
    table.boolean("hold_restarted").notNullable().defaultTo(false);
    // When the "2 hours left" reminder was dealt with; see lib/booking-hold.ts.
    table.timestamp("hold_reminded_at", { useTz: true }).nullable();
    // Why the sweep released it: "papers_not_cleared" | "not_paid".
    table.string("close_reason", 24).nullable();
  });
  await knex.raw(`CREATE INDEX bookings_hold_due_at ON bookings (hold_due_at) WHERE hold_due_at IS NOT NULL`);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`DROP INDEX IF EXISTS bookings_hold_due_at`);
  await knex.schema.alterTable("bookings", (table) => {
    table.dropColumn("hold_step");
    table.dropColumn("hold_due_at");
    table.dropColumn("hold_restarted");
    table.dropColumn("hold_reminded_at");
    table.dropColumn("close_reason");
  });
}
