import type { Knex } from "knex";

/**
 * The Portal dashboard (2026-12-17) counts booking moves that `bookings`
 * keeps no time for (confirmed, picked up, cancelled) from the audit rows
 * their services already write. This index keeps that count off a full
 * scan of `audit_log`. An index only: no row is changed, so the table's
 * append-only trigger is untouched.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable("audit_log", (table) => {
    table.index(["action", "created_at"], "audit_log_action_created_idx");
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable("audit_log", (table) => {
    table.dropIndex(["action", "created_at"], "audit_log_action_created_idx");
  });
}
