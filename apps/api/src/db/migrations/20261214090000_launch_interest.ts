import type { Knex } from "knex";
import { addId, addTimestamps } from "../schema-helpers.js";

/**
 * Phase 7 R3 - "Notify me" (docs/decisions/services.md "Notify me").
 *
 * `launch_interest` (`lin_`): a phone number or email left on a
 * switched-off service's Coming soon page. One row per contact per
 * service (`contact` is E.164 or a lowercased email, so a second sign-up
 * in another format hits the unique key and is ignored).
 *
 * - `consent_version` names the consent line the visitor saw.
 * - `opt_out_token` goes into the opt-out link every message carries.
 * - `notified_at` / `notified_run_id`: claimed in the same transaction
 *   that creates the launch-day Comms run, so nobody is messaged twice.
 *   `sent_at` is set by the send job once that contact's message went
 *   out, so a run that never ran shows which contacts it still owes.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("launch_interest", (table) => {
    addId(table);
    table.string("service", 10).notNullable().checkIn(["garage", "parts", "towing"]);
    table.string("contact_kind", 5).notNullable().checkIn(["phone", "email"]);
    table.string("contact", 254).notNullable();
    table.string("consent_version", 20).notNullable();
    table.string("opt_out_token", 16).notNullable().unique();
    table.timestamp("opted_out_at", { useTz: true }).nullable();
    table.timestamp("notified_at", { useTz: true }).nullable();
    table.string("notified_run_id", 34).nullable().references("id").inTable("comms_runs").onDelete("SET NULL");
    table.timestamp("sent_at", { useTz: true }).nullable();
    addTimestamps(knex, table);
    table.unique(["service", "contact"]);
    table.index(["contact"]);
    table.index(["notified_run_id"]);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable("launch_interest");
}
