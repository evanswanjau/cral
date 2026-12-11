import type { Knex } from "knex";
import { addId, addTimestamps } from "../schema-helpers.js";

/**
 * Phase 6 CS4 - listing fees and paid boosts (docs/decisions/car-sales.md
 * "Listing fees and boosts"). Both are invoices (CS3e's table), paid by
 * M-Pesa through the shared settlement.
 *
 * - `invoices.kind` widens to `listing_fee` and `boost`; `boost_days` is
 *   what a boost invoice buys.
 * - `sale_boosts` (`sbo_`): a paid boost on a car for sale, from a paid
 *   boost invoice. A second boost on the same car starts when the first
 *   ends. Nothing creates a row except a settled payment.
 * - `platform_settings` `sales.boost_packages`: days and price, seeded with
 *   PLACEHOLDER prices and `agreed: false`; while not agreed no boost is
 *   offered. `sales.listing_fee` (CS1, cents, 0 = off) is unchanged.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.raw(`ALTER TABLE invoices DROP CONSTRAINT invoices_kind_check`);
  await knex.raw(`ALTER TABLE invoices ADD CONSTRAINT invoices_kind_check CHECK (kind IN ('sale_fee', 'listing_fee', 'boost'))`);
  await knex.schema.alterTable("invoices", (table) => {
    table.integer("boost_days").nullable();
  });
  await knex.raw(`ALTER TABLE invoices ADD CONSTRAINT invoices_boost_days_check CHECK ((kind = 'boost') = (boost_days IS NOT NULL))`);

  await knex.schema.createTable("sale_boosts", (table) => {
    addId(table);
    table.string("sale_listing_id", 34).notNullable().references("id").inTable("sale_listings").onDelete("CASCADE");
    table.string("merchant_id", 34).notNullable().references("id").inTable("merchants").onDelete("CASCADE");
    table.string("invoice_id", 34).notNullable().unique().references("id").inTable("invoices").onDelete("CASCADE");
    table.integer("days").notNullable();
    table.timestamp("starts_at", { useTz: true }).notNullable();
    table.timestamp("ends_at", { useTz: true }).notNullable();
    addTimestamps(knex, table);
    table.index(["sale_listing_id", "ends_at"]);
    table.index(["ends_at"]);
  });
  await knex.raw(`ALTER TABLE sale_boosts ADD CONSTRAINT sale_boosts_window_check CHECK (ends_at > starts_at AND days > 0)`);

  // PLACEHOLDER prices, not agreed with the client. Ops edits these in
  // Settings -> Invoicing and ticks "agreed" once the owner has them.
  await knex("platform_settings")
    .insert({
      key: "sales.boost_packages",
      value: JSON.stringify({
        agreed: false,
        packages: [
          { days: 7, price_amount: 1_000 * 100 },
          { days: 14, price_amount: 1_800 * 100 },
          { days: 30, price_amount: 3_500 * 100 },
        ],
      }),
    })
    .onConflict("key")
    .ignore();
}

export async function down(knex: Knex): Promise<void> {
  await knex("platform_settings").where({ key: "sales.boost_packages" }).delete();
  await knex.schema.dropTableIfExists("sale_boosts");
  await knex("payment_requests").whereIn("invoice_id", knex("invoices").whereNot("kind", "sale_fee").select("id")).delete();
  await knex("invoices").whereNot("kind", "sale_fee").delete();
  await knex.raw(`ALTER TABLE invoices DROP CONSTRAINT IF EXISTS invoices_boost_days_check`);
  await knex.schema.alterTable("invoices", (table) => table.dropColumn("boost_days"));
  await knex.raw(`ALTER TABLE invoices DROP CONSTRAINT invoices_kind_check`);
  await knex.raw(`ALTER TABLE invoices ADD CONSTRAINT invoices_kind_check CHECK (kind IN ('sale_fee'))`);
}
