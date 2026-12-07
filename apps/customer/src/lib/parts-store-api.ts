import { useSyncExternalStore } from "react";
import { apiGet, apiPost } from "./api.js";
import type { Money } from "./catalog-api.js";

/**
 * The parts store (Phase 5 PT6, `openapi/customer-parts.yaml`): search,
 * a product, reports, and the cart.
 *
 * **The cart lives on this device** (localStorage), per the 2026-12-01
 * design: anyone can fill it without signing in; checkout (PT7) signs in.
 * It keeps only ids, quantities and what the customer saw, and the server
 * re-reads price and stock at checkout. Every read and write is wrapped:
 * private windows and blocked storage give an empty cart, never a crash.
 */

export type PartCondition = "new_genuine" | "new_aftermarket" | "used" | "refurbished";

export const CONDITION_LABEL: Record<PartCondition, string> = {
  new_genuine: "New, genuine",
  new_aftermarket: "New, aftermarket",
  used: "Used",
  refurbished: "Refurbished",
};

export interface ProductSummary {
  id: string;
  title: string;
  brand: string | null;
  condition: PartCondition;
  price: Money;
  primary_photo_url: string | null;
  available: number;
  /** A sample shop's product: shown tagged, never sold (checkout problem `sample_listing`). */
  sample: boolean;
  category: { name: string; slug: string } | null;
  universal_fit: boolean;
  fits_summary: string | null;
  shop: { name: string; county: string } | null;
  /** PT10: null until the part has a review. */
  rating: Rating | null;
}

export interface Rating {
  average: number;
  count: number;
}

export interface Shop {
  id: string;
  name: string;
  county: string;
  visited_on: string | null;
  delivery_in_county: Money | null;
  delivery_elsewhere: Money | null;
  rating?: Rating | null;
}

export interface Product {
  id: string;
  title: string;
  brand: string | null;
  description: string;
  condition: PartCondition;
  price: Money;
  sku: string | null;
  oem_numbers: string[];
  universal_fit: boolean;
  fitments: { make_id: string; make: string; model_id: string; model: string; year_from: number; year_to: number; engine: string | null }[];
  category: { name: string; slug: string; parent_name: string | null } | null;
  photos: { id: string; url: string }[];
  available: number;
  /** A sample shop's product: shown tagged, never sold (checkout problem `sample_listing`). */
  sample: boolean;
  max_per_order: number;
  shop: Shop;
  rating: Rating | null;
  live_at: string | null;
}

export type StoreSort = "newest" | "price_asc" | "price_desc";

export interface StoreSearch {
  q?: string;
  category?: string;
  make_id?: string;
  model_id?: string;
  year?: number;
  condition?: PartCondition;
  county?: string;
  max_price?: number;
  in_stock?: boolean;
  sort?: StoreSort;
  cursor?: string;
  limit?: number;
}

export function searchProducts(s: StoreSearch) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(s)) {
    if (v === undefined || v === "") continue;
    p.set(k, String(v));
  }
  return apiGet<{ data: ProductSummary[]; next_cursor: string | null; has_more: boolean }>(`/parts/products?${p.toString()}`);
}

export const getProduct = (id: string) => apiGet<Product>(`/parts/products/${id}`);

export const reportProduct = (id: string, reason: string, details: string | null) =>
  apiPost<{ id: string }>(`/parts/products/${id}/reports`, { reason, details });

// ---------------------------------------------------------------------
// The cart (this device only)
// ---------------------------------------------------------------------

export interface CartLine {
  product_id: string;
  qty: number;
  /** What the customer saw when adding it; the server's price wins at checkout. */
  title: string;
  price: Money;
  photo_url: string | null;
  shop_id: string;
  shop_name: string;
  shop_county: string;
  max: number;
  added_at: string;
}

const CART_KEY = "cral.parts.cart.v1";
export const CART_MAX_QTY = 20;
let cache: CartLine[] | null = null;
const listeners = new Set<() => void>();

function read(): CartLine[] {
  if (cache) return cache;
  try {
    const raw = window.localStorage.getItem(CART_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    cache = Array.isArray(parsed) ? (parsed as CartLine[]).filter((l) => l && typeof l.product_id === "string" && l.qty > 0) : [];
  } catch {
    cache = [];
  }
  return cache;
}

function write(next: CartLine[]): void {
  cache = next;
  try {
    window.localStorage.setItem(CART_KEY, JSON.stringify(next));
  } catch {
    // Storage blocked: the cart lasts as long as the tab does.
  }
  for (const l of listeners) l();
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  const onStorage = (e: StorageEvent) => {
    if (e.key === CART_KEY) {
      cache = null;
      fn();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(fn);
    window.removeEventListener("storage", onStorage);
  };
}

export function useCart(): CartLine[] {
  return useSyncExternalStore(subscribe, read, () => [] as CartLine[]);
}

export function cartCount(lines: CartLine[]): number {
  return lines.reduce((n, l) => n + l.qty, 0);
}

export function addToCart(p: Product, qty: number): void {
  const lines = read();
  const max = Math.min(p.max_per_order, CART_MAX_QTY);
  const existing = lines.find((l) => l.product_id === p.id);
  const want = Math.max(1, Math.min(max, (existing?.qty ?? 0) + qty));
  const line: CartLine = {
    product_id: p.id,
    qty: want,
    title: p.title,
    price: p.price,
    photo_url: p.photos[0]?.url ?? null,
    shop_id: p.shop.id,
    shop_name: p.shop.name,
    shop_county: p.shop.county,
    max,
    added_at: existing?.added_at ?? new Date().toISOString(),
  };
  write(existing ? lines.map((l) => (l.product_id === p.id ? line : l)) : [...lines, line]);
}

export function setCartQty(productId: string, qty: number): void {
  const lines = read();
  write(
    qty <= 0
      ? lines.filter((l) => l.product_id !== productId)
      : lines.map((l) => (l.product_id === productId ? { ...l, qty: Math.min(qty, l.max, CART_MAX_QTY) } : l)),
  );
}

export function clearCart(productIds?: string[]): void {
  write(productIds ? read().filter((l) => !productIds.includes(l.product_id)) : []);
}

/** The cart grouped by shop, in the order shops were first added. */
export function cartByShop(lines: CartLine[]): { shop_id: string; shop_name: string; shop_county: string; lines: CartLine[] }[] {
  const groups: { shop_id: string; shop_name: string; shop_county: string; lines: CartLine[] }[] = [];
  for (const l of lines) {
    const g = groups.find((x) => x.shop_id === l.shop_id);
    if (g) g.lines.push(l);
    else groups.push({ shop_id: l.shop_id, shop_name: l.shop_name, shop_county: l.shop_county, lines: [l] });
  }
  return groups;
}

// ---------------------------------------------------------------------
// Checkout and orders (PT7)
// ---------------------------------------------------------------------

export type Fulfilment = "delivery" | "pickup";

export interface CheckoutInput {
  lines: { product_id: string; qty: number }[];
  shops: { outlet_id: string; fulfilment: Fulfilment }[];
  delivery: { address: string; county: string } | null;
}

export type CheckoutProblem =
  | { code: "product_unavailable"; product_id: string }
  | { code: "sample_listing"; product_id: string }
  | { code: "not_enough_stock"; product_id: string; available: number }
  | { code: "delivery_unavailable"; outlet_id: string }
  | { code: "delivery_address_required" }
  | { code: "checkout_over_mpesa_limit"; limit: number };

export interface CheckoutPreview {
  shops: {
    outlet_id: string;
    name: string;
    county: string;
    fulfilment: Fulfilment;
    delivery_fee: Money | null;
    delivery_in_county: Money | null;
    delivery_elsewhere: Money | null;
    lines: { product_id: string; title: string; unit_price: Money; qty: number; line: Money; available: number }[];
  }[];
  items_total: Money;
  delivery_total: Money;
  total: Money;
  problems: CheckoutProblem[];
}

export interface Checkout {
  id: string;
  status: "awaiting_payment" | "paid" | "expired" | "cancelled";
  reserved_until: string;
  items_total: Money;
  delivery_total: Money;
  total: Money;
  delivery_address: string | null;
  delivery_county: string | null;
  shops: { outlet_id: string; name: string; county: string; fulfilment: Fulfilment; delivery_fee: Money; lines: { product_id: string; title: string; unit_price: Money; qty: number; line: Money }[] }[];
  payment: { status: "pending" | "success" | "failed" | "cancelled" | "expired"; phone: string; receipt: string | null; failure_reason: string | null } | null;
  orders: { id: string; ref: string; outlet_id: string }[];
  paid_at: string | null;
  created_at: string;
}

export interface StoreOrder {
  id: string;
  ref: string;
  status: "paid" | "in_progress" | "ready" | "completed" | "problem" | "cancelled" | "refunded";
  fulfilment: Fulfilment;
  items_total: Money;
  delivery_fee: Money;
  total: Money;
  delivery_county: string | null;
  delivery_address: string | null;
  items: { id: string; product_id: string; title: string; condition: string; unit_price: Money; qty: number; line: Money; status: "ok" | "problem" | "refunded"; problem_reason: string | null }[];
  shop: { name: string; county: string; address: string; phone: string | null; opening_hours: string } | null;
  auto_confirm_at: string | null;
  cancellable_from: string | null;
  seller_answer_by: string | null;
  seller_disputed: boolean;
  problem_note: string | null;
  resolution_note: string | null;
  paid_at: string | null;
  ready_at: string | null;
  completed_at: string | null;
  created_at: string;
}

const idem = () => ({ headers: { "Idempotency-Key": `cus-${crypto.randomUUID()}` } });

export const previewCheckout = (input: CheckoutInput) => apiPost<CheckoutPreview>("/me/checkouts/preview", input);
/** `key`: one attempt's Idempotency-Key (`lib/keyed-attempt.ts`), kept across a retry; `POST /me/checkouts` replays it. */
export const createCheckout = (input: CheckoutInput, key: string) => apiPost<Checkout>("/me/checkouts", input, { headers: { "Idempotency-Key": key } });
export const getCheckout = (id: string) => apiGet<Checkout>(`/me/checkouts/${id}`);
export const payCheckout = (id: string, phone: string, key: string) =>
  apiPost<{ payment_request_id: string; status: string }>(`/me/checkouts/${id}/pay`, { phone }, { headers: { "Idempotency-Key": key } });
export const cancelCheckout = (id: string) => apiPost<Checkout>(`/me/checkouts/${id}/cancel`, {}, idem());
export const listStoreOrders = () => apiGet<{ data: StoreOrder[]; next_cursor: string | null; has_more: boolean }>("/me/parts-orders?limit=50");
export const getStoreOrder = (id: string) => apiGet<StoreOrder>(`/me/parts-orders/${id}`);

export type ProblemReason = "wrong_part" | "damaged" | "not_as_described" | "not_received";
export const confirmStoreOrder = (id: string) => apiPost<StoreOrder>(`/me/parts-orders/${id}/confirm`, {}, idem());
export const cancelStoreOrder = (id: string) => apiPost<StoreOrder>(`/me/parts-orders/${id}/cancel`, {}, idem());
export const reportStoreOrderProblem = (id: string, items: { item_id: string; reason: ProblemReason }[], note: string) =>
  apiPost<StoreOrder>(`/me/parts-orders/${id}/problem`, { items, note });

// PT10: reviews
export interface Review {
  id: string;
  rating: number;
  body: string | null;
  reviewer: string;
  created_at: string;
}
export const listReviews = (productId: string, cursor?: string) =>
  apiGet<{ data: Review[]; next_cursor: string | null; has_more: boolean }>(
    `/parts/products/${productId}/reviews?limit=10${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
  );
export const myReviewsOn = (orderId: string) =>
  apiGet<{ data: { order_item_id: string; rating: number; body: string | null }[] }>(`/me/parts-orders/${orderId}/reviews`);
export const leaveReview = (orderId: string, itemId: string, rating: number, body: string) =>
  apiPost<{ id: string }>(`/me/parts-orders/${orderId}/items/${itemId}/review`, { rating, body: body.trim() || null });
