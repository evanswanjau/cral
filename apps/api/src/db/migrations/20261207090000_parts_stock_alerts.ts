import type { Knex } from "knex";

/**
 * Low-stock alerts for parts products (Phase 5 PT9, `docs/decisions/parts.md`,
 * "The merchant's products dashboard").
 *
 * `parts_products.stock_alert` remembers the last alert sent: `none`,
 * `low` (available at or under the seller's threshold, above zero) or
 * `out` (nothing available). A seller is told once when stock crosses down
 * into low, and once when it runs out; the flag resets when stock goes back
 * above the threshold, so the next crossing alerts again.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable("parts_products", (table) => {
    table.string("stock_alert", 4).notNullable().defaultTo("none");
  });
  await knex.raw(`ALTER TABLE parts_products ADD CONSTRAINT parts_products_stock_alert_check CHECK (stock_alert IN ('none', 'low', 'out'))`);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`ALTER TABLE parts_products DROP CONSTRAINT IF EXISTS parts_products_stock_alert_check`);
  await knex.schema.alterTable("parts_products", (table) => table.dropColumn("stock_alert"));
}
