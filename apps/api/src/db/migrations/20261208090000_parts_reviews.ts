import type { Knex } from "knex";
import { addId, addTimestamps } from "../schema-helpers.js";

/**
 * Reviews in the parts store (Phase 5 PT10, `docs/decisions/parts.md`,
 * "Reviews").
 *
 * `parts_product_reviews` (`prv_`): a customer rates a part (1-5, optional
 * words) once per item of a **completed** order that wasn't refunded
 * (unique on `order_item_id`), so every review stands on a real purchase.
 * `merchant_id` is copied for the seller's average. Ops can remove abuse
 * (`status = removed`, who and why); nothing else hides a review, and
 * nothing is ever seeded.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("parts_product_reviews", (table) => {
    addId(table);
    table.string("product_id", 34).notNullable().references("id").inTable("parts_products").onDelete("CASCADE");
    table.string("order_item_id", 34).notNullable().unique().references("id").inTable("order_items").onDelete("CASCADE");
    table.string("merchant_id", 34).notNullable().references("id").inTable("merchants").onDelete("CASCADE");
    table.string("user_id", 34).nullable().references("id").inTable("users").onDelete("SET NULL");
    table.integer("rating").notNullable();
    table.text("body").nullable();
    table.string("status", 10).notNullable().defaultTo("visible");
    table.string("removed_by", 34).nullable();
    table.text("removed_note").nullable();
    addTimestamps(knex, table);
    table.index(["product_id", "status", "created_at"]);
    table.index(["merchant_id", "status"]);
  });
  await knex.raw(`ALTER TABLE parts_product_reviews ADD CONSTRAINT parts_product_reviews_rating_check CHECK (rating BETWEEN 1 AND 5)`);
  await knex.raw(`ALTER TABLE parts_product_reviews ADD CONSTRAINT parts_product_reviews_status_check CHECK (status IN ('visible', 'removed'))`);
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("parts_product_reviews");
}
