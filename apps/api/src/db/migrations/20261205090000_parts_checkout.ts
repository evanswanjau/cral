import type { Knex } from "knex";
import { addId, addMoneyColumn, addTimestamps } from "../schema-helpers.js";

/**
 * Checkout for the parts store (Phase 5 PT7, `docs/decisions/parts.md`,
 * "Checkout and payment").
 *
 * - `checkouts` (`chk_`): one customer's cart, frozen: lines, prices and
 *   delivery fees snapshotted, stock reserved until `reserved_until`, paid
 *   with one STK push. `awaiting_payment -> paid`, or `expired` (the
 *   reservation ran out) / `cancelled` (by the customer, or replaced by a
 *   newer checkout). Total = items + delivery (CHECK).
 * - `checkout_shops` (`cks_`): one row per shop in the checkout, with the
 *   customer's choice (`delivery` / `pickup`) and the delivery fee then.
 * - `checkout_items` (`cki_`): one row per product: title, condition and
 *   price snapshotted, quantity, the commission at `commission.parts` on
 *   the line (Ops only; never sent to a merchant).
 * - `order_items` (`oit_`): a part order's lines, copied from the checkout
 *   when it is paid. `status` is for PT8's per-item problems.
 * - `orders` loosens: `request_id`, `quote_id` and `car_id` become nullable
 *   and a CHECK keeps two shapes apart - a quote-fallback order (request,
 *   quote and car; no checkout) or a store order (checkout; no request or
 *   quote). A store order carries its fulfilment, delivery fee and, for
 *   delivery, the address.
 * - `payment_requests.checkout_id`: a checkout's payment. Exactly one of
 *   booking / order / checkout (the CHECK widens).
 * - `refunds.checkout_id`: money for a checkout that can't be applied
 *   (expired and the stock gone, paid twice). One refund per payment and
 *   reason (partial unique index).
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("checkouts", (table) => {
    addId(table);
    table.string("user_id", 34).notNullable().references("id").inTable("users").onDelete("RESTRICT");
    table.string("status", 20).notNullable().defaultTo("awaiting_payment");
    addMoneyColumn(table, "items");
    addMoneyColumn(table, "delivery");
    addMoneyColumn(table, "total");
    table.text("delivery_address").nullable();
    table.string("delivery_county", 40).nullable();
    table.timestamp("reserved_until", { useTz: true }).notNullable();
    table.timestamp("paid_at", { useTz: true }).nullable();
    table.timestamp("closed_at", { useTz: true }).nullable();
    addTimestamps(knex, table);
    table.index(["user_id", "created_at"]);
    table.index(["status", "reserved_until"]);
  });
  await knex.raw(`ALTER TABLE checkouts ADD CONSTRAINT checkouts_status_check CHECK (status IN ('awaiting_payment', 'paid', 'expired', 'cancelled'))`);
  await knex.raw(`ALTER TABLE checkouts ADD CONSTRAINT checkouts_total_check CHECK (items_amount > 0 AND delivery_amount >= 0 AND total_amount = items_amount + delivery_amount)`);
  // One open checkout per customer: a new one replaces the old (against stock hoarding).
  await knex.raw(`CREATE UNIQUE INDEX checkouts_one_open ON checkouts (user_id) WHERE status = 'awaiting_payment'`);

  await knex.schema.createTable("checkout_shops", (table) => {
    addId(table);
    table.string("checkout_id", 34).notNullable().references("id").inTable("checkouts").onDelete("CASCADE");
    table.string("merchant_id", 34).notNullable().references("id").inTable("merchants").onDelete("RESTRICT");
    table.string("outlet_id", 34).notNullable().references("id").inTable("outlets").onDelete("RESTRICT");
    table.string("fulfilment", 10).notNullable();
    addMoneyColumn(table, "delivery_fee");
    addTimestamps(knex, table);
    table.unique(["checkout_id", "outlet_id"]);
  });
  await knex.raw(`ALTER TABLE checkout_shops ADD CONSTRAINT checkout_shops_fulfilment_check CHECK (fulfilment IN ('delivery', 'pickup') AND delivery_fee_amount >= 0 AND (fulfilment = 'delivery' OR delivery_fee_amount = 0))`);

  await knex.schema.createTable("checkout_items", (table) => {
    addId(table);
    table.string("checkout_id", 34).notNullable().references("id").inTable("checkouts").onDelete("CASCADE");
    table.string("product_id", 34).notNullable().references("id").inTable("parts_products").onDelete("RESTRICT");
    table.string("outlet_id", 34).notNullable().references("id").inTable("outlets").onDelete("RESTRICT");
    table.string("title", 120).notNullable();
    table.string("condition", 20).notNullable();
    addMoneyColumn(table, "unit_price");
    table.integer("qty").notNullable();
    addMoneyColumn(table, "line");
    addMoneyColumn(table, "commission");
    addTimestamps(knex, table);
    table.unique(["checkout_id", "product_id"]);
  });
  await knex.raw(`ALTER TABLE checkout_items ADD CONSTRAINT checkout_items_money_check CHECK (qty > 0 AND line_amount = unit_price_amount * qty AND commission_amount >= 0 AND commission_amount <= line_amount)`);

  await knex.raw(`ALTER TABLE orders ALTER COLUMN request_id DROP NOT NULL`);
  await knex.raw(`ALTER TABLE orders ALTER COLUMN quote_id DROP NOT NULL`);
  await knex.raw(`ALTER TABLE orders ALTER COLUMN car_id DROP NOT NULL`);
  await knex.schema.alterTable("orders", (table) => {
    table.string("checkout_id", 34).nullable().references("id").inTable("checkouts").onDelete("RESTRICT");
    table.string("fulfilment", 10).nullable();
    table.integer("delivery_fee_amount").nullable();
    table.specificType("delivery_fee_currency", "char(3)").nullable();
    table.text("delivery_address").nullable();
    table.string("delivery_county", 40).nullable();
    table.index(["checkout_id"]);
  });
  await knex.raw(`
    ALTER TABLE orders ADD CONSTRAINT orders_shape_check CHECK (
      (checkout_id IS NULL AND request_id IS NOT NULL AND quote_id IS NOT NULL AND car_id IS NOT NULL)
      OR (checkout_id IS NOT NULL AND request_id IS NULL AND quote_id IS NULL AND kind = 'part'
          AND fulfilment IN ('delivery', 'pickup') AND delivery_fee_amount IS NOT NULL)
    )
  `);

  await knex.schema.createTable("order_items", (table) => {
    addId(table);
    table.string("order_id", 34).notNullable().references("id").inTable("orders").onDelete("RESTRICT");
    table.string("product_id", 34).notNullable().references("id").inTable("parts_products").onDelete("RESTRICT");
    table.string("title", 120).notNullable();
    table.string("condition", 20).notNullable();
    addMoneyColumn(table, "unit_price");
    table.integer("qty").notNullable();
    addMoneyColumn(table, "line");
    addMoneyColumn(table, "commission");
    addMoneyColumn(table, "merchant_net");
    // ok | problem | refunded (PT8)
    table.string("status", 12).notNullable().defaultTo("ok");
    addTimestamps(knex, table);
    table.index(["order_id"]);
    table.index(["product_id"]);
  });
  await knex.raw(`ALTER TABLE order_items ADD CONSTRAINT order_items_money_check CHECK (qty > 0 AND line_amount = unit_price_amount * qty AND merchant_net_amount = line_amount - commission_amount AND commission_amount >= 0)`);
  await knex.raw(`ALTER TABLE order_items ADD CONSTRAINT order_items_status_check CHECK (status IN ('ok', 'problem', 'refunded'))`);

  await knex.schema.alterTable("payment_requests", (table) => {
    table.string("checkout_id", 34).nullable().references("id").inTable("checkouts").onDelete("RESTRICT");
    table.index(["checkout_id"]);
  });
  await knex.raw(`ALTER TABLE payment_requests DROP CONSTRAINT payment_requests_one_subject`);
  await knex.raw(`ALTER TABLE payment_requests ADD CONSTRAINT payment_requests_one_subject CHECK (num_nonnulls(booking_id, order_id, checkout_id) = 1)`);

  await knex.schema.alterTable("refunds", (table) => {
    table.string("checkout_id", 34).nullable().references("id").inTable("checkouts").onDelete("RESTRICT");
  });
  await knex.raw(`ALTER TABLE refunds DROP CONSTRAINT refunds_one_subject`);
  await knex.raw(`ALTER TABLE refunds ADD CONSTRAINT refunds_one_subject CHECK (num_nonnulls(booking_id, order_id, checkout_id) = 1)`);
  await knex.raw(`CREATE UNIQUE INDEX refunds_checkout_payment_reason ON refunds (payment_request_id, reason) WHERE checkout_id IS NOT NULL`);

  // The M-Pesa per-transaction limit a checkout total may not pass, in
  // cents. Confirm the live figure on Daraja and Co-op before go-live.
  await knex("platform_settings").insert({ key: "parts.checkout_max_total", value: JSON.stringify(250_000 * 100) }).onConflict("key").ignore();
}

export async function down(knex: Knex): Promise<void> {
  await knex("platform_settings").where({ key: "parts.checkout_max_total" }).delete();
  await knex.raw(`DROP INDEX IF EXISTS refunds_checkout_payment_reason`);
  await knex.raw(`ALTER TABLE refunds DROP CONSTRAINT IF EXISTS refunds_one_subject`);
  await knex("refunds").whereNotNull("checkout_id").delete();
  await knex.raw(`ALTER TABLE refunds ADD CONSTRAINT refunds_one_subject CHECK (num_nonnulls(booking_id, order_id) = 1)`);
  await knex.schema.alterTable("refunds", (table) => table.dropColumn("checkout_id"));
  await knex.raw(`ALTER TABLE payment_requests DROP CONSTRAINT IF EXISTS payment_requests_one_subject`);
  await knex("payment_requests").whereNotNull("checkout_id").delete();
  await knex.raw(`ALTER TABLE payment_requests ADD CONSTRAINT payment_requests_one_subject CHECK (num_nonnulls(booking_id, order_id) = 1)`);
  await knex.schema.alterTable("payment_requests", (table) => table.dropColumn("checkout_id"));
  await knex.schema.dropTableIfExists("order_items");
  await knex.raw(`ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_shape_check`);
  await knex("orders").whereNotNull("checkout_id").delete();
  await knex.schema.alterTable("orders", (table) => {
    table.dropColumn("checkout_id");
    table.dropColumn("fulfilment");
    table.dropColumn("delivery_fee_amount");
    table.dropColumn("delivery_fee_currency");
    table.dropColumn("delivery_address");
    table.dropColumn("delivery_county");
  });
  await knex.raw(`ALTER TABLE orders ALTER COLUMN request_id SET NOT NULL`);
  await knex.raw(`ALTER TABLE orders ALTER COLUMN quote_id SET NOT NULL`);
  await knex.raw(`ALTER TABLE orders ALTER COLUMN car_id SET NOT NULL`);
  await knex.schema.dropTableIfExists("checkout_items");
  await knex.schema.dropTableIfExists("checkout_shops");
  await knex.schema.dropTableIfExists("checkouts");
}
