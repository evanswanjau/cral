import type { Knex } from "knex";
import { z } from "zod";
import { ApiError } from "@cral/types";
import { db } from "../../db/client.js";
import { generateId } from "../../lib/ids.js";
import { writeAuditEntry } from "../../lib/audit.js";
import { normalizePhone } from "../../lib/identifier.js";
import { KENYA_COUNTIES } from "../../lib/counties.js";
import { commissionRateFor, takeHome } from "../../lib/commission.js";
import { startStkPush, type PaymentRequestRow } from "../payments/service.js";
import { liveProducts } from "../parts-store/service.js";
import { availableOf, type ProductRow } from "../parts-products/service.js";
import type { OutletRow } from "../outlets/service.js";
import { releaseAll, reserveAll } from "./stock.js";
import { SAMPLE_LISTING_MESSAGE, sampleMerchantIds } from "../../lib/sample-listings.js";

/**
 * Checkout for the parts store (Phase 5 PT7, docs/decisions/parts.md,
 * "Checkout and payment"; openapi/customer-parts.yaml).
 *
 * The cart lives on the device; a checkout freezes it on the server: the
 * price, condition and title of every line, each shop's choice of delivery
 * or pickup and its fee then, and the commission per line (never sent to a
 * merchant). Creating it holds the stock for 15 minutes; one STK push pays
 * every shop at once. Settling splits it into one part order per shop
 * (`settlement.ts`, inside `applySettlement`'s transaction).
 *
 * Against hoarding: one open checkout per customer (a new one cancels the
 * old and gives its stock back), at most 20 of a product per checkout, and
 * the total may not pass the M-Pesa per-transaction limit
 * (`platform_settings` `parts.checkout_max_total`).
 */

export const RESERVE_MINUTES = 15;
/** Paying pushes the hold out at least this far, past the STK prompt's own 5 minutes. */
const PAY_HOLD_MINUTES = 10;
export const MAX_QTY = 20;
const DEFAULT_MAX_TOTAL = 250_000 * 100;

export interface CheckoutRow {
  id: string;
  user_id: string;
  status: "awaiting_payment" | "paid" | "expired" | "cancelled";
  items_amount: number;
  delivery_amount: number;
  total_amount: number;
  delivery_address: string | null;
  delivery_county: string | null;
  reserved_until: Date;
  paid_at: Date | null;
  closed_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export interface CheckoutShopRow {
  id: string;
  checkout_id: string;
  merchant_id: string;
  outlet_id: string;
  fulfilment: "delivery" | "pickup";
  delivery_fee_amount: number;
}

export interface CheckoutItemRow {
  id: string;
  checkout_id: string;
  product_id: string;
  outlet_id: string;
  title: string;
  condition: string;
  unit_price_amount: number;
  qty: number;
  line_amount: number;
  commission_amount: number;
}

export interface RequestContext {
  ip: string | null;
  requestId: string | null;
}

export const CheckoutInputSchema = z.object({
  lines: z
    .array(z.object({ product_id: z.string().min(1).max(40), qty: z.number().int().min(1).max(MAX_QTY) }))
    .min(1, "Your cart is empty.")
    .max(50),
  shops: z.array(z.object({ outlet_id: z.string().min(1).max(40), fulfilment: z.enum(["delivery", "pickup"]) })).max(50).default([]),
  delivery: z
    .object({
      address: z.string().trim().min(5, "Enter where it should be delivered.").max(500),
      county: z.enum(KENYA_COUNTIES, { errorMap: () => ({ message: "Pick the county." }) }),
    })
    .nullable()
    .optional(),
});
export type CheckoutInput = z.infer<typeof CheckoutInputSchema>;

export const PaySchema = z.object({ phone: z.string().trim().min(9, "Enter the M-Pesa number.").max(20) });

function conflict(code: string, message: string): never {
  throw new ApiError({ status: 409, type: "conflict", code, message });
}
function invalid(code: string, message: string, field?: string): never {
  throw new ApiError({ status: 422, type: "validation_error", code, message, ...(field ? { field } : {}) });
}
const money = (amount: number) => ({ amount, currency: "KES" as const });

export async function maxCheckoutTotal(trx: Knex | Knex.Transaction = db): Promise<number> {
  const row = await trx<{ key: string; value: unknown }>("platform_settings").where({ key: "parts.checkout_max_total" }).first();
  const v = typeof row?.value === "string" ? Number(row.value) : row?.value;
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : DEFAULT_MAX_TOTAL;
}

// ---------------------------------------------------------------------
// Pricing a cart (shared by preview and create)
// ---------------------------------------------------------------------

export type Problem =
  | { code: "product_unavailable"; product_id: string }
  | { code: "sample_listing"; product_id: string }
  | { code: "not_enough_stock"; product_id: string; available: number }
  | { code: "delivery_unavailable"; outlet_id: string }
  | { code: "delivery_address_required" }
  | { code: "checkout_over_mpesa_limit"; limit: number };

interface PricedShop {
  outlet: OutletRow;
  fulfilment: "delivery" | "pickup";
  fee: number | null;
  lines: { product: ProductRow; qty: number; line: number; commission: number }[];
}

async function priceCart(trx: Knex | Knex.Transaction, input: CheckoutInput) {
  const qtyOf = new Map<string, number>();
  for (const l of input.lines) qtyOf.set(l.product_id, Math.min(MAX_QTY, (qtyOf.get(l.product_id) ?? 0) + l.qty));
  const ids = [...qtyOf.keys()];
  const products = (await liveProducts(trx).whereIn("parts_products.id", ids).select("parts_products.*")) as ProductRow[];
  const outlets = products.length ? await trx<OutletRow>("outlets").whereIn("id", [...new Set(products.map((p) => p.outlet_id))]) : [];
  const rate = await commissionRateFor("parts");
  const problems: Problem[] = [];
  // A sample shop's products are shown but never sold (`lib/sample-listings.ts`).
  const sampleOwners = await sampleMerchantIds(outlets.map((o) => o.merchant_id), trx);
  const sampleOutlets = new Set(outlets.filter((o) => sampleOwners.has(o.merchant_id)).map((o) => o.id));
  for (const id of ids) {
    const p = products.find((x) => x.id === id);
    if (!p) problems.push({ code: "product_unavailable", product_id: id });
    else if (sampleOutlets.has(p.outlet_id)) problems.push({ code: "sample_listing", product_id: id });
    else if (availableOf(p) < qtyOf.get(id)!) problems.push({ code: "not_enough_stock", product_id: id, available: availableOf(p) });
  }

  const choice = new Map(input.shops.map((s) => [s.outlet_id, s.fulfilment]));
  const shops: PricedShop[] = [];
  for (const o of outlets) {
    const fulfilment = choice.get(o.id) ?? "pickup";
    let fee: number | null = 0;
    if (fulfilment === "delivery") {
      if (!input.delivery) {
        if (!problems.some((x) => x.code === "delivery_address_required")) problems.push({ code: "delivery_address_required" });
        fee = null;
      } else {
        fee = input.delivery.county === o.county ? o.delivery_in_county_amount : o.delivery_elsewhere_amount;
        if (fee === null) problems.push({ code: "delivery_unavailable", outlet_id: o.id });
      }
    }
    const lines = products
      .filter((p) => p.outlet_id === o.id)
      .map((p) => {
        const qty = qtyOf.get(p.id)!;
        const line = p.price_amount * qty;
        // The seller keeps `takeHome`; CRAL's share is the rest (one rounding rule with the preview).
        return { product: p, qty, line, commission: line - takeHome(line, rate) };
      });
    shops.push({ outlet: o, fulfilment, fee, lines });
  }
  const items = shops.reduce((n, s) => n + s.lines.reduce((m, l) => m + l.line, 0), 0);
  const delivery = shops.reduce((n, s) => n + (s.fee ?? 0), 0);
  const limit = await maxCheckoutTotal(trx);
  if (items + delivery > limit) problems.push({ code: "checkout_over_mpesa_limit", limit });
  return { shops, items, delivery, total: items + delivery, problems };
}

function presentPriced(priced: Awaited<ReturnType<typeof priceCart>>) {
  return {
    shops: priced.shops.map((s) => ({
      outlet_id: s.outlet.id,
      name: s.outlet.name,
      county: s.outlet.county,
      fulfilment: s.fulfilment,
      delivery_fee: s.fee === null ? null : money(s.fee),
      delivery_in_county: s.outlet.delivery_in_county_amount === null ? null : money(s.outlet.delivery_in_county_amount),
      delivery_elsewhere: s.outlet.delivery_elsewhere_amount === null ? null : money(s.outlet.delivery_elsewhere_amount),
      lines: s.lines.map((l) => ({
        product_id: l.product.id,
        title: l.product.title,
        unit_price: money(l.product.price_amount),
        qty: l.qty,
        line: money(l.line),
        available: availableOf(l.product),
      })),
    })),
    items_total: money(priced.items),
    delivery_total: money(priced.delivery),
    total: money(priced.total),
    problems: priced.problems,
  };
}

/** What the checkout would be, with every problem listed; writes nothing. */
export async function previewCheckout(input: CheckoutInput) {
  return presentPriced(await priceCart(db, input));
}

// ---------------------------------------------------------------------
// Create / read / pay / cancel
// ---------------------------------------------------------------------

async function itemsOf(trx: Knex | Knex.Transaction, checkoutId: string): Promise<CheckoutItemRow[]> {
  return trx<CheckoutItemRow>("checkout_items").where({ checkout_id: checkoutId }).orderBy("id");
}

/** Closes an unpaid checkout and gives its stock back. */
export async function closeCheckout(
  trx: Knex.Transaction,
  checkout: CheckoutRow,
  to: "expired" | "cancelled",
  actor: { id: string | null; type: "user" | "system" },
  ctx: RequestContext,
): Promise<boolean> {
  const n = await trx("checkouts")
    .where({ id: checkout.id, status: "awaiting_payment" })
    .update({ status: to, closed_at: new Date(), updated_at: new Date() });
  if (!n) return false;
  await releaseAll(trx, (await itemsOf(trx, checkout.id)).map((i) => ({ product_id: i.product_id, qty: i.qty })), checkout.id);
  await writeAuditEntry(trx, {
    actorId: actor.id,
    actorType: actor.type,
    action: to === "expired" ? "checkout.expired" : "checkout.cancelled",
    entityType: "checkout",
    entityId: checkout.id,
    before: { status: "awaiting_payment" },
    after: { status: to },
    requestId: ctx.requestId,
    ip: ctx.ip,
  });
  return true;
}

export async function createCheckout(userId: string, input: CheckoutInput, ctx: RequestContext) {
  const id = await db.transaction(async (trx) => {
    // One open checkout per customer: the old one goes, and its stock comes back first.
    const open = await trx<CheckoutRow>("checkouts").where({ user_id: userId, status: "awaiting_payment" }).forUpdate();
    for (const c of open) await closeCheckout(trx, c, "cancelled", { id: userId, type: "user" }, ctx);

    const priced = await priceCart(trx, input);
    if (priced.problems.length) {
      const first = priced.problems[0]!;
      const status = first.code === "product_unavailable" || first.code === "not_enough_stock" || first.code === "sample_listing"
          ? 409
           : 422;
      throw new ApiError({
        status,
        type: status === 409 ? "conflict" : "validation_error",
        code: first.code,
        message:
          first.code === "sample_listing"
            ? SAMPLE_LISTING_MESSAGE
            : first.code === "checkout_over_mpesa_limit"
            ? "That's more than one M-Pesa payment can take. Split your cart into two orders."
            : first.code === "delivery_unavailable"
              ? "A shop in your cart doesn't deliver there. Choose pickup for it, or change the address."
              : first.code === "delivery_address_required"
                ? "Enter where the parts should be delivered."
                : "Something in your cart has sold out or changed. Check your cart.",
      });
    }

    const checkoutId = generateId("checkout");
    const now = new Date();
    const delivering = priced.shops.some((s) => s.fulfilment === "delivery");
    await trx("checkouts").insert({
      id: checkoutId,
      user_id: userId,
      status: "awaiting_payment",
      items_amount: priced.items,
      items_currency: "KES",
      delivery_amount: priced.delivery,
      delivery_currency: "KES",
      total_amount: priced.total,
      total_currency: "KES",
      delivery_address: delivering ? (input.delivery?.address ?? null) : null,
      delivery_county: delivering ? (input.delivery?.county ?? null) : null,
      reserved_until: new Date(now.getTime() + RESERVE_MINUTES * 60_000),
    });
    for (const s of priced.shops) {
      await trx("checkout_shops").insert({
        id: generateId("checkoutShop"),
        checkout_id: checkoutId,
        merchant_id: s.outlet.merchant_id,
        outlet_id: s.outlet.id,
        fulfilment: s.fulfilment,
        delivery_fee_amount: s.fee ?? 0,
        delivery_fee_currency: "KES",
      });
      for (const l of s.lines) {
        await trx("checkout_items").insert({
          id: generateId("checkoutItem"),
          checkout_id: checkoutId,
          product_id: l.product.id,
          outlet_id: s.outlet.id,
          title: l.product.title,
          condition: l.product.condition,
          unit_price_amount: l.product.price_amount,
          unit_price_currency: "KES",
          qty: l.qty,
          line_amount: l.line,
          line_currency: "KES",
          commission_amount: l.commission,
          commission_currency: "KES",
        });
      }
    }
    const lines = priced.shops.flatMap((s) => s.lines.map((l) => ({ product_id: l.product.id, qty: l.qty })));
    const short = await reserveAll(trx, lines, checkoutId);
    // Someone else took the last one between the read and the hold: nothing is kept.
    if (short.length) conflict("not_enough_stock", "Something in your cart just sold out. Check your cart.");
    await writeAuditEntry(trx, {
      actorId: userId,
      actorType: "user",
      action: "checkout.created",
      entityType: "checkout",
      entityId: checkoutId,
      after: { total: priced.total, shops: priced.shops.length, lines: lines.length },
      requestId: ctx.requestId,
      ip: ctx.ip,
    });
    return checkoutId;
  });
  return getCheckout(userId, id);
}

async function requireMine(userId: string, checkoutId: string): Promise<CheckoutRow> {
  const c = await db<CheckoutRow>("checkouts").where({ id: checkoutId, user_id: userId }).first();
  if (!c) throw new ApiError({ status: 404, type: "not_found", code: "checkout_not_found", message: "That checkout isn't on your account." });
  return c;
}

export async function getCheckout(userId: string, checkoutId: string) {
  const c = await requireMine(userId, checkoutId);
  const [shops, items, payment, orders] = await Promise.all([
    db<CheckoutShopRow>("checkout_shops").where({ checkout_id: c.id }),
    itemsOf(db, c.id),
    db<PaymentRequestRow>("payment_requests").where({ checkout_id: c.id }).orderBy("created_at", "desc").first(),
    db("orders").where({ checkout_id: c.id }).select("id", "ref", "outlet_id"),
  ]);
  const outlets = shops.length ? await db<OutletRow>("outlets").whereIn("id", shops.map((s) => s.outlet_id)) : [];
  const expiredPrompt = payment?.status === "pending" && payment.expires_at.getTime() <= Date.now();
  return {
    id: c.id,
    status: c.status,
    reserved_until: c.reserved_until.toISOString(),
    items_total: money(c.items_amount),
    delivery_total: money(c.delivery_amount),
    total: money(c.total_amount),
    delivery_address: c.delivery_address,
    delivery_county: c.delivery_county,
    shops: shops.map((s) => {
      const o = outlets.find((x) => x.id === s.outlet_id);
      return {
        outlet_id: s.outlet_id,
        name: o?.name ?? "",
        county: o?.county ?? "",
        fulfilment: s.fulfilment,
        delivery_fee: money(s.delivery_fee_amount),
        lines: items
          .filter((i) => i.outlet_id === s.outlet_id)
          .map((i) => ({ product_id: i.product_id, title: i.title, unit_price: money(i.unit_price_amount), qty: i.qty, line: money(i.line_amount) })),
      };
    }),
    payment: payment
      ? {
          status: expiredPrompt ? "expired" : payment.status,
          phone: payment.phone,
          receipt: payment.provider_receipt,
          failure_reason: payment.failure_reason,
        }
      : null,
    orders: (orders as { id: string; ref: string; outlet_id: string }[]).map((o) => ({ id: o.id, ref: o.ref, outlet_id: o.outlet_id })),
    paid_at: c.paid_at ? c.paid_at.toISOString() : null,
    created_at: c.created_at.toISOString(),
  };
}

export async function payCheckout(userId: string, checkoutId: string, input: { phone: string }, ctx: RequestContext) {
  const c = await requireMine(userId, checkoutId);
  if (c.status === "paid") conflict("already_paid", "This checkout is already paid.");
  if (c.status !== "awaiting_payment" || c.reserved_until.getTime() <= Date.now()) {
    conflict("checkout_expired", "The hold on these parts ran out. Go back to your cart and check out again.");
  }
  const phone = normalizePhone(input.phone);
  if (!phone) invalid("invalid_phone", "That doesn't look like a valid phone number.", "phone");
  const prior = await db<PaymentRequestRow>("payment_requests")
    .where({ checkout_id: c.id })
    .whereIn("status", ["pending", "success"])
    .orderBy("created_at", "desc")
    .first();
  if (prior?.status === "success") conflict("already_paid", "This checkout is already paid.");
  if (prior?.status === "pending" && prior.expires_at.getTime() > Date.now()) {
    return { payment_request_id: prior.id, status: prior.status };
  }
  // Keep the parts held while the prompt is open.
  const holdUntil = new Date(Date.now() + PAY_HOLD_MINUTES * 60_000);
  if (holdUntil > c.reserved_until) {
    await db("checkouts").where({ id: c.id, status: "awaiting_payment" }).update({ reserved_until: holdUntil, updated_at: new Date() });
  }
  return startStkPush({
    subject: { checkoutId: c.id },
    purpose: "checkout",
    amountCents: c.total_amount,
    phone,
    ref: `PARTS-${c.id.slice(-6)}`,
    userId,
    ctx,
  });
}

export async function cancelCheckout(userId: string, checkoutId: string, ctx: RequestContext) {
  const c = await requireMine(userId, checkoutId);
  if (c.status !== "awaiting_payment") conflict("checkout_not_open", "This checkout is already closed.");
  await db.transaction((trx) => closeCheckout(trx, c, "cancelled", { id: userId, type: "user" }, ctx));
  return getCheckout(userId, checkoutId);
}

/**
 * The hold runs out: unpaid checkouts past `reserved_until` give their
 * stock back. One with a prompt still open waits for it. Money that lands
 * later is handled by `settlement.ts` (held again if it can be, else
 * refunded). Run by `jobs/parts-checkout-expiry.ts`.
 */
export async function expireCheckouts(now: Date = new Date()): Promise<number> {
  const due = await db<CheckoutRow>("checkouts").where({ status: "awaiting_payment" }).where("reserved_until", "<", now);
  let n = 0;
  for (const c of due) {
    const openPrompt = await db("payment_requests").where({ checkout_id: c.id, status: "pending" }).where("expires_at", ">", now).first("id");
    if (openPrompt) continue;
    const done = await db.transaction((trx) => closeCheckout(trx, c, "expired", { id: "parts-checkout-expiry", type: "system" }, { ip: null, requestId: null }));
    if (done) n += 1;
  }
  return n;
}
