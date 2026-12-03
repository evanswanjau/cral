import type { Knex } from "knex";

/**
 * Fulfilment, problems and refunds for parts store orders (Phase 5 PT8,
 * `docs/decisions/parts.md`, "Fulfilment" and "Problems, refunds and Ops").
 *
 * - `order_items` gain a problem per item: `problem_reason`
 *   (`wrong_part` / `damaged` / `not_as_described` / `not_received`), the
 *   customer's note, when it was raised and when it was settled.
 * - `orders` gain the seller's dispute (`seller_disputed_at`, note). The
 *   48 h the seller has to answer is read from `problem_raised_at`.
 * - **Refunds per item.** One checkout payment is shared by several shops'
 *   orders, so the garage index `(payment_request_id, reason) WHERE
 *   order_id IS NOT NULL` would collide between them. `refunds.scope_key`
 *   names what a store refund is for (an item id, `fee:<order id>` for a
 *   delivery fee, `order:<order id>` for a whole unsent order): unique per
 *   payment, reason and scope. The garage index keeps its meaning for rows
 *   without a scope.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable("order_items", (table) => {
    table.string("problem_reason", 20).nullable();
    table.text("problem_note").nullable();
    table.timestamp("problem_raised_at", { useTz: true }).nullable();
    table.timestamp("resolved_at", { useTz: true }).nullable();
  });
  await knex.raw(`
    ALTER TABLE order_items ADD CONSTRAINT order_items_problem_reason_check
      CHECK (problem_reason IS NULL OR problem_reason IN ('wrong_part', 'damaged', 'not_as_described', 'not_received'))
  `);

  await knex.schema.alterTable("orders", (table) => {
    table.timestamp("seller_disputed_at", { useTz: true }).nullable();
    table.text("seller_dispute_note").nullable();
  });

  await knex.schema.alterTable("refunds", (table) => {
    table.string("scope_key", 60).nullable();
  });
  await knex.raw(`DROP INDEX IF EXISTS refunds_order_payment_reason`);
  await knex.raw(`CREATE UNIQUE INDEX refunds_order_payment_reason ON refunds (payment_request_id, reason) WHERE order_id IS NOT NULL AND scope_key IS NULL`);
  await knex.raw(`CREATE UNIQUE INDEX refunds_scoped ON refunds (payment_request_id, reason, scope_key) WHERE scope_key IS NOT NULL`);
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`DROP INDEX IF EXISTS refunds_scoped`);
  await knex.raw(`DROP INDEX IF EXISTS refunds_order_payment_reason`);
  await knex("refunds").whereNotNull("scope_key").delete();
  await knex.raw(`CREATE UNIQUE INDEX refunds_order_payment_reason ON refunds (payment_request_id, reason) WHERE order_id IS NOT NULL`);
  await knex.schema.alterTable("refunds", (table) => table.dropColumn("scope_key"));
  await knex.schema.alterTable("orders", (table) => {
    table.dropColumn("seller_disputed_at");
    table.dropColumn("seller_dispute_note");
  });
  await knex.raw(`ALTER TABLE order_items DROP CONSTRAINT IF EXISTS order_items_problem_reason_check`);
  await knex.schema.alterTable("order_items", (table) => {
    table.dropColumn("problem_reason");
    table.dropColumn("problem_note");
    table.dropColumn("problem_raised_at");
    table.dropColumn("resolved_at");
  });
}
