import type { Knex } from "knex";

/**
 * Sample listings (owner's call, 2026-12-03, `docs/decisions/admin-ops.md`,
 * "Sample listings on production").
 *
 * `merchants.is_sample` marks a demo merchant that `seed:hire`,
 * `seed:drivers` and `seed:parts` create with `--sample`. Everything such a
 * merchant lists shows publicly with a "Sample listing" tag and can never
 * be booked, quoted or bought: the API refuses it (`lib/sample-listings.ts`),
 * not only the screen. Real merchants are always `false`; nothing in the
 * product sets it.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable("merchants", (table) => {
    table.boolean("is_sample").notNullable().defaultTo(false);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable("merchants", (table) => table.dropColumn("is_sample"));
}
