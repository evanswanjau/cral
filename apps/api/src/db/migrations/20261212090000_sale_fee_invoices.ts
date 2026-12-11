import type { Knex } from "knex";
import { addId, addMoneyColumn, addTimestamps } from "../schema-helpers.js";

/**
 * Phase 6 CS3e - the success fee (docs/plans/buy-and-sell-cars.md "From
 * viewing to sold, and the fee", docs/decisions/car-sales.md "Success fee").
 *
 * - `invoices` (`inv_`): what a merchant owes CRAL. `kind` is `sale_fee`
 *   now; CS4's listing fees and boosts use the same table with their own
 *   kind. The amount is frozen when the invoice is raised, so a later
 *   change to the bands never rewrites it. `status`: `open` -> `paid`,
 *   `waived` (Ops, with a reason) or `void` (the sale it billed stopped
 *   being a sale: disputed or dismissed).
 * - One live invoice per sale record: a partial unique index over the
 *   non-void rows.
 * - `payment_requests.invoice_id`: an invoice's M-Pesa payment. Exactly
 *   one of booking / order / checkout / invoice (the CHECK widens).
 * - `platform_settings` `sales.fee_bands`: fixed shilling fees by asking
 *   price, seeded with PLACEHOLDER amounts and `agreed: false`. While not
 *   agreed, no invoice is raised and no fee is shown to anyone.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("invoices", (table) => {
    addId(table);
    table.string("merchant_id", 34).notNullable().references("id").inTable("merchants").onDelete("CASCADE");
    table.string("kind", 20).notNullable(); // sale_fee (CS4: listing_fee, boost)
    table.string("status", 10).notNullable().defaultTo("open"); // open | paid | waived | void
    addMoneyColumn(table, "amount");
    // What the amount was worked out from, as shown on the invoice.
    table.string("description", 200).notNullable();
    table.string("sale_record_id", 34).nullable().references("id").inTable("sale_records").onDelete("SET NULL");
    table.string("sale_listing_id", 34).nullable().references("id").inTable("sale_listings").onDelete("SET NULL");
    table.string("ref", 30).notNullable(); // the listing's S- ref, what the M-Pesa prompt shows
    table.timestamp("due_at", { useTz: true }).notNullable();
    table.timestamp("reminded_day3_at", { useTz: true }).nullable();
    table.timestamp("reminded_due_at", { useTz: true }).nullable();
    table.timestamp("paid_at", { useTz: true }).nullable();
    table.string("payment_request_id", 34).nullable();
    table.string("waived_by", 34).nullable(); // admin_users.id
    table.timestamp("waived_at", { useTz: true }).nullable();
    table.string("waive_reason", 500).nullable();
    table.timestamp("voided_at", { useTz: true }).nullable();
    table.string("void_reason", 200).nullable();
    addTimestamps(knex, table);
    table.index(["merchant_id", "status"]);
    table.index(["status", "due_at"]);
  });
  await knex.raw(`ALTER TABLE invoices ADD CONSTRAINT invoices_status_check CHECK (status IN ('open', 'paid', 'waived', 'void'))`);
  await knex.raw(`ALTER TABLE invoices ADD CONSTRAINT invoices_kind_check CHECK (kind IN ('sale_fee'))`);
  await knex.raw(`ALTER TABLE invoices ADD CONSTRAINT invoices_amount_check CHECK (amount_amount > 0)`);
  await knex.raw(`CREATE UNIQUE INDEX invoices_one_per_sale ON invoices (sale_record_id) WHERE status <> 'void'`);

  await knex.schema.alterTable("payment_requests", (table) => {
    table.string("invoice_id", 34).nullable().references("id").inTable("invoices").onDelete("RESTRICT");
    table.index(["invoice_id"]);
  });
  await knex.raw(`ALTER TABLE payment_requests DROP CONSTRAINT payment_requests_one_subject`);
  await knex.raw(
    `ALTER TABLE payment_requests ADD CONSTRAINT payment_requests_one_subject CHECK (num_nonnulls(booking_id, order_id, checkout_id, invoice_id) = 1)`,
  );

  // PLACEHOLDER bands, not agreed with the client. Upper bounds and fees in
  // cents; the last band has no upper bound. Ops edits these in Settings ->
  // Invoicing and ticks "agreed" once the owner has the real figures.
  await knex("platform_settings")
    .insert({
      key: "sales.fee_bands",
      value: JSON.stringify({
        agreed: false,
        bands: [
          { up_to_amount: 500_000 * 100, fee_amount: 5_000 * 100 },
          { up_to_amount: 1_500_000 * 100, fee_amount: 10_000 * 100 },
          { up_to_amount: 3_000_000 * 100, fee_amount: 20_000 * 100 },
          { up_to_amount: null, fee_amount: 30_000 * 100 },
        ],
      }),
    })
    .onConflict("key")
    .ignore();
}

export async function down(knex: Knex): Promise<void> {
  await knex("platform_settings").where({ key: "sales.fee_bands" }).delete();
  await knex.raw(`ALTER TABLE payment_requests DROP CONSTRAINT IF EXISTS payment_requests_one_subject`);
  await knex("payment_requests").whereNotNull("invoice_id").delete();
  await knex.raw(
    `ALTER TABLE payment_requests ADD CONSTRAINT payment_requests_one_subject CHECK (num_nonnulls(booking_id, order_id, checkout_id) = 1)`,
  );
  await knex.schema.alterTable("payment_requests", (table) => table.dropColumn("invoice_id"));
  await knex.schema.dropTableIfExists("invoices");
}
