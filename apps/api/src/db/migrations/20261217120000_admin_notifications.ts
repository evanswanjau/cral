import type { Knex } from "knex";
import { addId, addTimestamps } from "../schema-helpers.js";

/**
 * Staff notifications for the Portal bell (2026-12-17, `anf_`).
 *
 * One row per admin who may open the thing (fan-out at write time, in the
 * same transaction as the event that causes it; `lib/admin-notifications.ts`).
 * In-app only: nothing here is emailed or texted. `href` is a Portal path
 * (`/bookings/bkg_...`), never a full URL. `read_at` null means unread.
 *
 * The index serves the three reads: the unread count, the unread-first
 * list and the latest ten, all per admin.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("admin_notifications", (table) => {
    addId(table);
    table.string("admin_id", 34).notNullable().references("id").inTable("admin_users").onDelete("CASCADE");
    table.string("kind", 40).notNullable();
    table.string("title", 200).notNullable();
    table.text("body").nullable();
    table.string("href", 300).notNullable();
    table.timestamp("read_at", { useTz: true }).nullable();
    addTimestamps(knex, table);
    table.index(["admin_id", "read_at", "created_at"], "admin_notifications_admin_read_created_idx");
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable("admin_notifications");
}
