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
  category: { name: string; slug: string } | null;
  universal_fit: boolean;
  fits_summary: string | null;
  shop: { name: string; county: string } | null;
}

export interface Shop {
  id: string;
  name: string;
  county: string;
  visited_on: string | null;
  delivery_in_county: Money | null;
  delivery_elsewhere: Money | null;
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
  max_per_order: number;
  shop: Shop;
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
