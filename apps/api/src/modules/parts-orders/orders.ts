import { ApiError } from "@cral/types";
import { db } from "../../db/client.js";
import { applyCursor, toPaginatedResult } from "../../lib/pagination.js";
import { getOrCreateMerchant } from "../merchant/service.js";
import type { OrderRow } from "../garage/orders.js";
import type { OutletRow } from "../outlets/service.js";

/**
 * Reading parts store orders (Phase 5 PT7): the customer's and the shop's
 * views of the part orders a checkout split into. PT8 adds dispatch,
 * collection, confirm and per-item problems.
 *
 * **Who sees what.** The customer sees the shop's name, county, address,
 * phone and hours (to collect or ask), what they paid and the address they
 * gave. The shop sees the items with what it keeps, the customer's first
 * name and, for a delivery only while the order is open, the customer's
 * phone and the delivery address (owner's call, 2026-12-01). Never the
 * commission or its rate.
 */

export interface StoreOrderRow extends Omit<OrderRow, "request_id" | "quote_id" | "car_id"> {
  request_id: null;
  quote_id: null;
  car_id: string | null;
  checkout_id: string;
  fulfilment: "delivery" | "pickup";
  delivery_fee_amount: number;
  delivery_address: string | null;
  delivery_county: string | null;
}

export interface OrderItemRow {
  id: string;
  order_id: string;
  product_id: string;
  title: string;
  condition: string;
  unit_price_amount: number;
  qty: number;
  line_amount: number;
  commission_amount: number;
  merchant_net_amount: number;
  status: "ok" | "problem" | "refunded";
}

/** Statuses during which a delivering shop may see the customer's phone. */
const OPEN_STATUSES = ["paid", "in_progress", "ready", "problem"];

const money = (amount: number) => ({ amount, currency: "KES" as const });

function notFound(): never {
  throw new ApiError({ status: 404, type: "not_found", code: "order_not_found", message: "That order isn't on your account." });
}

async function itemsByOrder(ids: string[]): Promise<Map<string, OrderItemRow[]>> {
  const out = new Map<string, OrderItemRow[]>(ids.map((id) => [id, []]));
  if (!ids.length) return out;
  const rows = await db<OrderItemRow>("order_items").whereIn("order_id", ids).orderBy("id");
  for (const r of rows) out.get(r.order_id)?.push(r);
  return out;
}

async function outletsById(ids: string[]): Promise<Map<string, OutletRow>> {
  if (!ids.length) return new Map();
  const rows = await db<OutletRow>("outlets").whereIn("id", [...new Set(ids)]);
  return new Map(rows.map((o) => [o.id, o]));
}

function base(o: StoreOrderRow, items: OrderItemRow[]) {
  const itemsTotal = items.reduce((n, i) => n + i.line_amount, 0);
  return {
    id: o.id,
    ref: o.ref,
    status: o.status,
    fulfilment: o.fulfilment,
    items_total: money(itemsTotal),
    delivery_fee: money(o.delivery_fee_amount),
    total: money(o.gross_amount),
    delivery_county: o.delivery_county,
    paid_at: o.paid_at ? o.paid_at.toISOString() : null,
    ready_at: o.ready_at ? o.ready_at.toISOString() : null,
    completed_at: o.completed_at ? o.completed_at.toISOString() : null,
    created_at: o.created_at.toISOString(),
  };
}

function customerView(o: StoreOrderRow, items: OrderItemRow[], shop: OutletRow | undefined) {
  return {
    ...base(o, items),
    delivery_address: o.delivery_address,
    items: items.map((i) => ({
      id: i.id,
      product_id: i.product_id,
      title: i.title,
      condition: i.condition,
      unit_price: money(i.unit_price_amount),
      qty: i.qty,
      line: money(i.line_amount),
      status: i.status,
    })),
    shop: shop
      ? { name: shop.name, county: shop.county, address: shop.address, phone: shop.phone, opening_hours: shop.opening_hours }
      : null,
  };
}

function merchantView(o: StoreOrderRow, items: OrderItemRow[], shop: OutletRow | undefined, customer: { first_name: string | null; phone: string | null } | undefined) {
  const showContact = o.fulfilment === "delivery" && OPEN_STATUSES.includes(o.status);
  return {
    ...base(o, items),
    // What the shop keeps on this order, in shillings (items less CRAL's fee, plus the whole delivery fee).
    take_home: money(o.merchant_net_amount),
    items: items.map((i) => ({
      id: i.id,
      product_id: i.product_id,
      title: i.title,
      condition: i.condition,
      unit_price: money(i.unit_price_amount),
      qty: i.qty,
      line: money(i.line_amount),
      take_home: money(i.merchant_net_amount),
      status: i.status,
    })),
    shop: shop ? { id: shop.id, name: shop.name } : null,
    customer: {
      first_name: customer?.first_name ?? null,
      phone: showContact ? (customer?.phone ?? null) : null,
      delivery_address: showContact ? o.delivery_address : null,
    },
  };
}

// ---------------------------------------------------------------------
// Customer
// ---------------------------------------------------------------------

export async function listMyStoreOrders(userId: string, query: { cursor?: string | undefined; limit: number }) {
  const rows = (await applyCursor(db<StoreOrderRow>("orders").where({ user_id: userId }).whereNotNull("checkout_id").select("*"), {
    sortColumn: "created_at",
    direction: "desc",
    limit: query.limit,
    ...(query.cursor ? { cursor: query.cursor } : {}),
  })) as StoreOrderRow[];
  const paged = toPaginatedResult(rows, query.limit, "created_at");
  const [items, shops] = await Promise.all([itemsByOrder(paged.data.map((o) => o.id)), outletsById(paged.data.map((o) => o.outlet_id))]);
  return {
    data: paged.data.map((o) => customerView(o, items.get(o.id) ?? [], shops.get(o.outlet_id))),
    next_cursor: paged.next_cursor,
    has_more: paged.has_more,
  };
}

export async function getMyStoreOrder(userId: string, orderId: string) {
  const o = (await db<StoreOrderRow>("orders").where({ id: orderId, user_id: userId }).whereNotNull("checkout_id").first()) as StoreOrderRow | undefined;
  if (!o) notFound();
  const [items, shops] = await Promise.all([itemsByOrder([o.id]), outletsById([o.outlet_id])]);
  return customerView(o, items.get(o.id) ?? [], shops.get(o.outlet_id));
}

// ---------------------------------------------------------------------
// Merchant
// ---------------------------------------------------------------------

const MERCHANT_FILTERS: Record<string, string[]> = {
  to_send: ["paid", "in_progress"],
  active: ["paid", "in_progress", "ready", "problem"],
  done: ["completed", "refunded", "cancelled"],
};

async function customers(ids: string[]) {
  if (!ids.length) return new Map<string, { first_name: string | null; phone: string | null }>();
  const rows = (await db("users").whereIn("id", [...new Set(ids)]).select("id", "full_name", "phone")) as { id: string; full_name: string | null; phone: string | null }[];
  return new Map(rows.map((u) => [u.id, { first_name: u.full_name ? (u.full_name.split(/\s+/)[0] ?? null) : null, phone: u.phone }]));
}

export async function listShopOrders(userId: string, query: { filter: string; cursor?: string | undefined; limit: number }) {
  const merchant = await getOrCreateMerchant(userId);
  const q = db<StoreOrderRow>("orders").where({ merchant_id: merchant.id }).whereNotNull("checkout_id");
  const statuses = MERCHANT_FILTERS[query.filter];
  if (statuses) q.whereIn("status", statuses);
  const rows = (await applyCursor(q.select("*"), {
    sortColumn: "created_at",
    direction: "desc",
    limit: query.limit,
    ...(query.cursor ? { cursor: query.cursor } : {}),
  })) as StoreOrderRow[];
  const paged = toPaginatedResult(rows, query.limit, "created_at");
  const toSend = Number(
    (await db("orders").where({ merchant_id: merchant.id }).whereNotNull("checkout_id").whereIn("status", MERCHANT_FILTERS.to_send!).count<{ count: string }[]>("* as count"))[0]?.count ?? 0,
  );
  const [items, shops, people] = await Promise.all([
    itemsByOrder(paged.data.map((o) => o.id)),
    outletsById(paged.data.map((o) => o.outlet_id)),
    customers(paged.data.map((o) => o.user_id)),
  ]);
  return {
    data: paged.data.map((o) => merchantView(o, items.get(o.id) ?? [], shops.get(o.outlet_id), people.get(o.user_id))),
    next_cursor: paged.next_cursor,
    has_more: paged.has_more,
    counts: { to_send: toSend },
  };
}

export async function getShopOrder(userId: string, orderId: string) {
  const merchant = await getOrCreateMerchant(userId);
  const o = (await db<StoreOrderRow>("orders").where({ id: orderId, merchant_id: merchant.id }).whereNotNull("checkout_id").first()) as StoreOrderRow | undefined;
  if (!o) notFound();
  const [items, shops, people] = await Promise.all([itemsByOrder([o.id]), outletsById([o.outlet_id]), customers([o.user_id])]);
  return merchantView(o, items.get(o.id) ?? [], shops.get(o.outlet_id), people.get(o.user_id));
}
