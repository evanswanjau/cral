import type { Knex } from "knex";
import { addId, addTimestamps } from "../schema-helpers.js";

/**
 * Parts store reference data (Phase 5 PT3, `docs/decisions/parts.md`,
 * "Categories (CRAL-owned)" and "Makes and models (CRAL-owned)").
 *
 *  - `part_categories` (`pct_`): two levels. `parent_id` null is a top-level
 *    category; a child's parent is always top level (enforced in
 *    `modules/parts-catalog/service.ts`, which also refuses a parent for a
 *    category that has children). `slug` is made from the name at create
 *    time and never changes, so store links survive a rename.
 *    `used_allowed` lets Ops stop used parts in a safety-critical category
 *    (PT4 enforces it on products). Never deleted: `hidden` instead.
 *  - `vehicle_makes` (`vmk_`) / `vehicle_models` (`vmd_`): the list fitment
 *    and "fits my car" use. Names are unique ignoring case (per make for a
 *    model). Never deleted: `hidden` instead.
 *  - `customer_cars` gains nullable `make_id` / `model_id`. The free-text
 *    `make` / `model` stay (display, and cars added before this list). A
 *    car with a `model_id` always has the matching `make_id`; the service
 *    writes both from the list.
 *
 * No rows are inserted here: the starting lists are the owner's call and
 * land in their own migration once approved.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("part_categories", (table) => {
    addId(table);
    table.string("parent_id", 34).nullable().references("id").inTable("part_categories").onDelete("RESTRICT");
    table.string("name", 60).notNullable();
    table.string("slug", 80).notNullable().unique();
    table.boolean("used_allowed").notNullable().defaultTo(true);
    table.integer("sort_order").notNullable().defaultTo(0);
    table.string("status", 10).notNullable().defaultTo("active");
    addTimestamps(knex, table);
    table.index(["parent_id"]);
  });
  await knex.raw(`ALTER TABLE part_categories ADD CONSTRAINT part_categories_status_check CHECK (status IN ('active', 'hidden'))`);
  await knex.raw(`ALTER TABLE part_categories ADD CONSTRAINT part_categories_not_own_parent CHECK (parent_id IS NULL OR parent_id <> id)`);
  // The same name twice under one parent (or twice at the top) reads as one
  // category to a merchant picking from a list.
  await knex.raw(`
    CREATE UNIQUE INDEX part_categories_sibling_name_unique
    ON part_categories (COALESCE(parent_id, ''), lower(name))
  `);

  await knex.schema.createTable("vehicle_makes", (table) => {
    addId(table);
    table.string("name", 60).notNullable();
    table.string("status", 10).notNullable().defaultTo("active");
    addTimestamps(knex, table);
  });
  await knex.raw(`ALTER TABLE vehicle_makes ADD CONSTRAINT vehicle_makes_status_check CHECK (status IN ('active', 'hidden'))`);
  await knex.raw(`CREATE UNIQUE INDEX vehicle_makes_name_unique ON vehicle_makes (lower(name))`);

  await knex.schema.createTable("vehicle_models", (table) => {
    addId(table);
    table.string("make_id", 34).notNullable().references("id").inTable("vehicle_makes").onDelete("RESTRICT");
    table.string("name", 60).notNullable();
    table.string("status", 10).notNullable().defaultTo("active");
    addTimestamps(knex, table);
  });
  await knex.raw(`ALTER TABLE vehicle_models ADD CONSTRAINT vehicle_models_status_check CHECK (status IN ('active', 'hidden'))`);
  await knex.raw(`CREATE UNIQUE INDEX vehicle_models_make_name_unique ON vehicle_models (make_id, lower(name))`);

  await knex.schema.alterTable("customer_cars", (table) => {
    table.string("make_id", 34).nullable().references("id").inTable("vehicle_makes").onDelete("RESTRICT");
    table.string("model_id", 34).nullable().references("id").inTable("vehicle_models").onDelete("RESTRICT");
    table.index(["model_id"]);
  });
  await knex.raw(`ALTER TABLE customer_cars ADD CONSTRAINT customer_cars_model_has_make CHECK (model_id IS NULL OR make_id IS NOT NULL)`);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw("ALTER TABLE customer_cars DROP CONSTRAINT IF EXISTS customer_cars_model_has_make");
  await knex.schema.alterTable("customer_cars", (table) => {
    table.dropIndex(["model_id"]);
    table.dropColumn("model_id");
    table.dropColumn("make_id");
  });
  await knex.schema.dropTableIfExists("vehicle_models");
  await knex.schema.dropTableIfExists("vehicle_makes");
  await knex.schema.dropTableIfExists("part_categories");
}
