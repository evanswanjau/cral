import type { Knex } from "knex";
import { addId, addTimestamps } from "../schema-helpers.js";

/**
 * The Portal's safe booking actions (2026-12-17): things Ops can do on a
 * booking that move no money and change no state the renter or owner
 * sees.
 *
 * - `booking_notes` (`bnt_`): internal notes, append-only in practice
 *   (nothing edits or deletes one). Never shown to a renter or merchant.
 * - `bookings.ops_flag_reason` / `ops_flagged_at` / `ops_flagged_by`: one
 *   follow-up flag per booking, cleared by nulling all three. The list
 *   marks a flagged booking and can filter to them.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("booking_notes", (table) => {
    addId(table);
    table.string("booking_id", 34).notNullable().references("id").inTable("bookings").onDelete("CASCADE");
    table.string("admin_id", 34).notNullable().references("id").inTable("admin_users");
    table.text("body").notNullable();
    addTimestamps(knex, table);
    table.index(["booking_id", "created_at"]);
  });
  await knex.schema.alterTable("bookings", (table) => {
    table.text("ops_flag_reason").nullable();
    table.timestamp("ops_flagged_at", { useTz: true }).nullable();
    table.string("ops_flagged_by", 34).nullable().references("id").inTable("admin_users");
    table.index(["ops_flagged_at"], "bookings_ops_flagged_at_idx");
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable("bookings", (table) => {
    table.dropIndex(["ops_flagged_at"], "bookings_ops_flagged_at_idx");
    table.dropColumn("ops_flag_reason");
    table.dropColumn("ops_flagged_at");
    table.dropColumn("ops_flagged_by");
  });
  await knex.schema.dropTable("booking_notes");
}
