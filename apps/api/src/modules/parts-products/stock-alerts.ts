import type { Knex } from "knex";
import { notify } from "../../lib/notifications.js";

/**
 * Low-stock alerts (Phase 5 PT9). Called in the transaction that changed a
 * product's stock on hand (a seller's adjustment, a sale, a return). Sends
 * one feed line (SMS/email per the seller's `booking` preferences, the
 * category orders use) when stock crosses down into low and one when it
 * runs out; going back above the threshold resets it. Reservations don't
 * alert: a hold that expires gives the stock back within minutes.
 *
 * Returns the notifications to deliver after commit.
 */
export async function checkStockAlerts(trx: Knex.Transaction, productIds: string[]): Promise<Array<{ merchantId: string; id: string }>> {
  const out: Array<{ merchantId: string; id: string }> = [];
  if (!productIds.length) return out;
  const rows = (await trx("parts_products")
    .whereIn("id", [...new Set(productIds)])
    .whereNot("status", "removed")
    .select("id", "merchant_id", "title", "stock_on_hand", "stock_reserved", "low_stock_threshold", "stock_alert")) as {
    id: string;
    merchant_id: string;
    title: string;
    stock_on_hand: number;
    stock_reserved: number;
    low_stock_threshold: number;
    stock_alert: "none" | "low" | "out";
  }[];
  for (const p of rows) {
    const available = Math.max(0, p.stock_on_hand - p.stock_reserved);
    const state: "none" | "low" | "out" = available <= 0 ? "out" : available <= p.low_stock_threshold ? "low" : "none";
    if (state === p.stock_alert) continue;
    await trx("parts_products").where({ id: p.id }).update({ stock_alert: state });
    // Recovering, or moving from out back up to low, tells nobody.
    if (state === "none" || (state === "low" && p.stock_alert === "out")) continue;
    const id = await notify(trx, {
      merchantId: p.merchant_id,
      category: "booking",
      title: state === "out" ? `${p.title} is out of stock` : `${p.title} is running low`,
      body:
        state === "out"
          ? "Customers can't buy it until you add stock. Open the product and change its stock."
          : `Only ${available} left to sell. Add stock when more arrives so it stays on sale.`,
      ref: p.title,
      subjectType: "parts_product",
      subjectId: p.id,
    });
    out.push({ merchantId: p.merchant_id, id });
  }
  return out;
}
