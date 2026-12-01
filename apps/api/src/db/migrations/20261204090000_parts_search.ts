import type { Knex } from "knex";

/**
 * Search for the parts store (Phase 5 PT6, `docs/decisions/parts.md`,
 * "Search and browse"). Full text over title, brand and description with
 * the `simple` configuration (part names are not English prose: no
 * stemming of "pads" into "pad" surprises, no stop words eaten), as an
 * expression index so nothing is stored twice. Part numbers are matched
 * exactly on the normalised `oem_numbers` / SKU, not through this.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.raw(`
    CREATE INDEX parts_products_search_idx ON parts_products
    USING gin (to_tsvector('simple', title || ' ' || coalesce(brand, '') || ' ' || description))
  `);
  await knex.raw(`CREATE INDEX parts_products_live_idx ON parts_products (status, live_at DESC, id DESC)`);
  await knex.raw(`CREATE INDEX parts_products_sku_norm_idx ON parts_products (upper(regexp_replace(coalesce(sku, ''), '[^A-Za-z0-9]', '', 'g')))`);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw("DROP INDEX IF EXISTS parts_products_sku_norm_idx");
  await knex.raw("DROP INDEX IF EXISTS parts_products_live_idx");
  await knex.raw("DROP INDEX IF EXISTS parts_products_search_idx");
}
