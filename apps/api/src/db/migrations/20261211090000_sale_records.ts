import type { Knex } from "knex";
import { addId, addMoneyColumn, addTimestamps } from "../schema-helpers.js";

/**
 * Phase 6 CS3d - who bought the car (docs/plans/buy-and-sell-cars.md
 * "From viewing to sold, and the fee", docs/decisions/car-sales.md "Sales").
 *
 * After a viewing day passes CRAL asks both sides: the buyer "Did you buy
 * it?" (bought / deciding / not_bought), the seller "Did you sell it to
 * them?" (sold / available). The answers live on the viewing.
 *
 * A `sale_records` row is the sale: the seller's "Mark sold" (with the
 * buyer it names, or nobody for "someone else"), the seller's yes, or the
 * buyer's yes. When the two disagree the record is `disputed` and the
 * listing is `held` (hidden from buyers) until Ops records or dismisses
 * it. A dismissed record puts the listing back as it was
 * (`listing_status_before`). CS3e invoices a `recorded` row; the asking
 * price is frozen here for its fee band.
 *
 * One record per listing that isn't dismissed: a partial unique index.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable("sale_viewings", (table) => {
    table.timestamp("asked_at", { useTz: true }).nullable();
    table.string("buyer_answer", 12).nullable(); // bought | deciding | not_bought
    table.timestamp("buyer_answered_at", { useTz: true }).nullable();
    table.timestamp("buyer_reasked_at", { useTz: true }).nullable();
    table.string("seller_answer", 12).nullable(); // sold | available
    table.timestamp("seller_answered_at", { useTz: true }).nullable();
  });

  await knex.schema.createTable("sale_records", (table) => {
    addId(table);
    table.string("sale_listing_id", 34).notNullable().references("id").inTable("sale_listings").onDelete("CASCADE");
    table.string("merchant_id", 34).notNullable().references("id").inTable("merchants").onDelete("CASCADE");
    // Null when the seller sold to "someone else" (not a CRAL buyer).
    table.string("buyer_user_id", 34).nullable().references("id").inTable("users").onDelete("SET NULL");
    table.string("sale_viewing_id", 34).nullable().references("id").inTable("sale_viewings").onDelete("SET NULL");

    table.string("source", 20).notNullable(); // seller_marked | seller_answered | buyer_answered
    table.string("status", 12).notNullable().defaultTo("recorded"); // recorded | disputed | dismissed
    addMoneyColumn(table, "asking_price", { big: true });
    table.string("listing_status_before", 20).notNullable();

    table.string("disputed_by", 10).nullable(); // buyer | seller
    table.timestamp("disputed_at", { useTz: true }).nullable();
    table.string("decided_by", 34).nullable(); // admin_users.id
    table.timestamp("decided_at", { useTz: true }).nullable();
    table.string("decision_note", 500).nullable();

    addTimestamps(knex, table);
    table.index(["merchant_id", "created_at"]);
    table.index(["status", "created_at"]);
  });

  await knex.raw(`
    CREATE UNIQUE INDEX sale_records_one_per_listing
    ON sale_records (sale_listing_id)
    WHERE status <> 'dismissed'
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("sale_records");
  await knex.schema.alterTable("sale_viewings", (table) => {
    table.dropColumns("asked_at", "buyer_answer", "buyer_answered_at", "buyer_reasked_at", "seller_answer", "seller_answered_at");
  });
}
