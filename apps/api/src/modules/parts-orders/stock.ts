import type { Knex } from "knex";
import { generateId } from "../../lib/ids.js";

/**
 * Stock moves for checkouts (Phase 5 PT7). Every move is one conditional
 * update that can't take stock below zero or reserved above on hand, and
 * writes a `parts_stock_movements` row with the totals after it.
 * Products are always touched in id order, so two checkouts can't
 * deadlock on each other's rows.
 */

export interface StockLine {
  product_id: string;
  qty: number;
}

const byId = (a: StockLine, b: StockLine) => a.product_id.localeCompare(b.product_id);

async function movement(
  trx: Knex.Transaction,
  row: { id: string; merchant_id: string; stock_on_hand: number; stock_reserved: number },
  kind: "reserve" | "release" | "sale",
  onHand: number,
  reserved: number,
  checkoutId: string,
): Promise<void> {
  await trx("parts_stock_movements").insert({
    id: generateId("stockMovement"),
    product_id: row.id,
    merchant_id: row.merchant_id,
    kind,
    on_hand_change: onHand,
    reserved_change: reserved,
    on_hand_after: row.stock_on_hand,
    reserved_after: row.stock_reserved,
    reason: kind === "reserve" ? "Held for a customer paying" : kind === "release" ? "Customer didn't pay in time" : "Sold",
    actor_type: "system",
    actor_id: null,
    checkout_id: checkoutId,
  });
}

/** Holds one line for a checkout; false when the product isn't live or hasn't enough available. */
export async function reserveLine(trx: Knex.Transaction, line: StockLine, checkoutId: string): Promise<boolean> {
  const [row] = (await trx("parts_products")
    .where({ id: line.product_id, status: "live" })
    .whereRaw("stock_on_hand - stock_reserved >= ?", [line.qty])
    .update({ stock_reserved: trx.raw("stock_reserved + ?", [line.qty]), updated_at: new Date() })
    .returning(["id", "merchant_id", "stock_on_hand", "stock_reserved"])) as { id: string; merchant_id: string; stock_on_hand: number; stock_reserved: number }[];
  if (!row) return false;
  await movement(trx, row, "reserve", 0, line.qty, checkoutId);
  return true;
}

/** Holds every line or none: returns the lines that couldn't be held (the caller rolls back). */
export async function reserveAll(trx: Knex.Transaction, lines: StockLine[], checkoutId: string): Promise<StockLine[]> {
  const short: StockLine[] = [];
  for (const l of [...lines].sort(byId)) {
    if (!(await reserveLine(trx, l, checkoutId))) short.push(l);
  }
  return short;
}

/** Gives held stock back (an expired or cancelled checkout). */
export async function releaseAll(trx: Knex.Transaction, lines: StockLine[], checkoutId: string): Promise<void> {
  for (const l of [...lines].sort(byId)) {
    const [row] = (await trx("parts_products")
      .where({ id: l.product_id })
      .where("stock_reserved", ">=", l.qty)
      .update({ stock_reserved: trx.raw("stock_reserved - ?", [l.qty]), updated_at: new Date() })
      .returning(["id", "merchant_id", "stock_on_hand", "stock_reserved"])) as { id: string; merchant_id: string; stock_on_hand: number; stock_reserved: number }[];
    if (row) await movement(trx, row, "release", 0, -l.qty, checkoutId);
  }
}

/** Turns held stock into a sale: on hand and reserved both drop. */
export async function sellAll(trx: Knex.Transaction, lines: StockLine[], checkoutId: string): Promise<void> {
  for (const l of [...lines].sort(byId)) {
    const [row] = (await trx("parts_products")
      .where({ id: l.product_id })
      .where("stock_reserved", ">=", l.qty)
      .where("stock_on_hand", ">=", l.qty)
      .update({
        stock_on_hand: trx.raw("stock_on_hand - ?", [l.qty]),
        stock_reserved: trx.raw("stock_reserved - ?", [l.qty]),
        updated_at: new Date(),
      })
      .returning(["id", "merchant_id", "stock_on_hand", "stock_reserved"])) as { id: string; merchant_id: string; stock_on_hand: number; stock_reserved: number }[];
    // A held line can always be sold: reserved never exceeds on hand (DB CHECK).
    if (!row) throw new Error(`stock for ${l.product_id} was not held for checkout ${checkoutId}`);
    await movement(trx, row, "sale", -l.qty, -l.qty, checkoutId);
  }
}
