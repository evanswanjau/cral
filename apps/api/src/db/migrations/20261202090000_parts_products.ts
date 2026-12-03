import type { Knex } from "knex";
import { addId, addMoneyColumn, addTimestamps } from "../schema-helpers.js";

/**
 * Merchant products for the parts store (Phase 5 PT4,
 * `docs/decisions/parts.md`, "Products", "Stock and reservation").
 *
 *  - `parts_products` (`prd_`): one product of one parts outlet (where it
 *    ships from and pickup happens), in one leaf category. Condition is the
 *    seller's claim (`new_genuine` / `new_aftermarket` / `used` /
 *    `refurbished`). Price is integer cents. OEM numbers are stored
 *    normalised (upper case, letters and digits only) for exact search.
 *    Statuses are the listing set plus `removed` (an Ops takedown, PT5).
 *    `stock_reserved` is held by unpaid checkouts (PT7); available stock is
 *    `stock_on_hand - stock_reserved`, never negative (CHECKs).
 *  - `parts_product_photos` (`pph_`): 1 to 8, first by `position` is the
 *    cover; bytes through `createUpload()` and the storage adapter.
 *  - `parts_product_fitments` (`pft_`): the cars the seller says it fits,
 *    on CRAL's make/model list (PT3), with a year range and optional engine.
 *  - `parts_stock_movements` (`psm_`): every change to stock, with who and
 *    why, so the inventory screen can show a history. Not audit_log rows
 *    (too many); a seller's own adjustment also writes audit_log.
 *  - `merchants.parts_approved_products`: how many products Ops has
 *    approved for this seller. Below 20 a product waits for Ops on submit;
 *    from 20 it goes live at once (owner decision 2026-12-01).
 *  - `outlets.delivery_in_county_*` / `delivery_elsewhere_*`: a parts
 *    outlet's own delivery fees (null = doesn't deliver there). Pickup at
 *    the outlet is always free.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable("merchants", (table) => {
    table.integer("parts_approved_products").notNullable().defaultTo(0);
  });

  await knex.schema.alterTable("outlets", (table) => {
    table.integer("delivery_in_county_amount").nullable();
    table.specificType("delivery_in_county_currency", "char(3)").nullable();
    table.integer("delivery_elsewhere_amount").nullable();
    table.specificType("delivery_elsewhere_currency", "char(3)").nullable();
  });
  await knex.raw(`
    ALTER TABLE outlets ADD CONSTRAINT outlets_delivery_fees_check CHECK (
      (delivery_in_county_amount IS NULL OR (delivery_in_county_amount >= 0 AND delivery_in_county_currency = 'KES'))
      AND (delivery_elsewhere_amount IS NULL OR (delivery_elsewhere_amount >= 0 AND delivery_elsewhere_currency = 'KES'))
    )
  `);

  await knex.schema.createTable("parts_products", (table) => {
    addId(table);
    table.string("merchant_id", 34).notNullable().references("id").inTable("merchants").onDelete("RESTRICT");
    table.string("outlet_id", 34).notNullable().references("id").inTable("outlets").onDelete("RESTRICT");
    table.string("category_id", 34).notNullable().references("id").inTable("part_categories").onDelete("RESTRICT");
    table.string("title", 120).notNullable();
    table.string("brand", 60).nullable();
    table.text("description").notNullable();
    table.string("condition", 20).notNullable();
    addMoneyColumn(table, "price");
    table.string("sku", 60).nullable();
    table.specificType("oem_numbers", "text[]").notNullable().defaultTo("{}");
    table.boolean("universal_fit").notNullable().defaultTo(false);
    table.integer("stock_on_hand").notNullable().defaultTo(0);
    table.integer("stock_reserved").notNullable().defaultTo(0);
    table.integer("low_stock_threshold").notNullable().defaultTo(2);
    table.string("status", 12).notNullable().defaultTo("draft");
    table.text("reviewer_note").nullable();
    table.string("review_assignee", 34).nullable();
    table.timestamp("submitted_at", { useTz: true }).nullable();
    table.timestamp("decided_at", { useTz: true }).nullable();
    table.timestamp("live_at", { useTz: true }).nullable();
    addTimestamps(knex, table);
    table.index(["merchant_id", "created_at"]);
    table.index(["status", "created_at"]);
    table.index(["category_id"]);
    table.index(["outlet_id"]);
  });
  await knex.raw(`
    ALTER TABLE parts_products ADD CONSTRAINT parts_products_condition_check
      CHECK (condition IN ('new_genuine', 'new_aftermarket', 'used', 'refurbished'))
  `);
  await knex.raw(`
    ALTER TABLE parts_products ADD CONSTRAINT parts_products_status_check
      CHECK (status IN ('draft', 'pending', 'review', 'action', 'rejected', 'live', 'paused', 'removed'))
  `);
  await knex.raw(`ALTER TABLE parts_products ADD CONSTRAINT parts_products_price_check CHECK (price_amount > 0)`);
  await knex.raw(`
    ALTER TABLE parts_products ADD CONSTRAINT parts_products_stock_check
      CHECK (stock_on_hand >= 0 AND stock_reserved >= 0 AND stock_reserved <= stock_on_hand AND low_stock_threshold >= 0)
  `);
  await knex.raw(`
    CREATE UNIQUE INDEX parts_products_merchant_sku_unique
    ON parts_products (merchant_id, lower(sku)) WHERE sku IS NOT NULL
  `);
  await knex.raw(`CREATE INDEX parts_products_oem_numbers_idx ON parts_products USING gin (oem_numbers)`);

  await knex.schema.createTable("parts_product_photos", (table) => {
    addId(table);
    table.string("product_id", 34).notNullable().references("id").inTable("parts_products").onDelete("CASCADE");
    table.string("merchant_id", 34).notNullable().references("id").inTable("merchants").onDelete("RESTRICT");
    table.string("storage_key", 300).notNullable();
    table.string("original_name", 200).notNullable();
    table.string("content_type", 60).notNullable();
    table.integer("size_bytes").notNullable();
    table.integer("position").notNullable().defaultTo(0);
    addTimestamps(knex, table);
    table.index(["product_id", "position"]);
  });

  await knex.schema.createTable("parts_product_fitments", (table) => {
    addId(table);
    table.string("product_id", 34).notNullable().references("id").inTable("parts_products").onDelete("CASCADE");
    table.string("make_id", 34).notNullable().references("id").inTable("vehicle_makes").onDelete("RESTRICT");
    table.string("model_id", 34).notNullable().references("id").inTable("vehicle_models").onDelete("RESTRICT");
    table.integer("year_from").notNullable();
    table.integer("year_to").notNullable();
    table.string("engine", 60).nullable();
    addTimestamps(knex, table);
    table.index(["product_id"]);
    table.index(["model_id", "year_from", "year_to"]);
  });
  await knex.raw(`
    ALTER TABLE parts_product_fitments ADD CONSTRAINT parts_product_fitments_years_check
      CHECK (year_from >= 1950 AND year_to >= year_from AND year_to <= 2100)
  `);

  await knex.schema.createTable("parts_stock_movements", (table) => {
    addId(table);
    table.string("product_id", 34).notNullable().references("id").inTable("parts_products").onDelete("CASCADE");
    table.string("merchant_id", 34).notNullable().references("id").inTable("merchants").onDelete("RESTRICT");
    // adjust | reserve | release | sale | return
    table.string("kind", 10).notNullable();
    table.integer("on_hand_change").notNullable().defaultTo(0);
    table.integer("reserved_change").notNullable().defaultTo(0);
    table.integer("on_hand_after").notNullable();
    table.integer("reserved_after").notNullable();
    table.string("reason", 200).nullable();
    // user | admin | system
    table.string("actor_type", 10).notNullable();
    table.string("actor_id", 34).nullable();
    // PT7: the checkout a reserve / release / sale belongs to.
    table.string("checkout_id", 34).nullable();
    addTimestamps(knex, table);
    table.index(["product_id", "created_at"]);
  });
  await knex.raw(`
    ALTER TABLE parts_stock_movements ADD CONSTRAINT parts_stock_movements_kind_check
      CHECK (kind IN ('adjust', 'reserve', 'release', 'sale', 'return'))
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("parts_stock_movements");
  await knex.schema.dropTableIfExists("parts_product_fitments");
  await knex.schema.dropTableIfExists("parts_product_photos");
  await knex.schema.dropTableIfExists("parts_products");
  await knex.raw("ALTER TABLE outlets DROP CONSTRAINT IF EXISTS outlets_delivery_fees_check");
  await knex.schema.alterTable("outlets", (table) => {
    table.dropColumn("delivery_in_county_amount");
    table.dropColumn("delivery_in_county_currency");
    table.dropColumn("delivery_elsewhere_amount");
    table.dropColumn("delivery_elsewhere_currency");
  });
  await knex.schema.alterTable("merchants", (table) => {
    table.dropColumn("parts_approved_products");
  });
}
