import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiBlob, apiDelete, apiGet, apiPatch, apiPost, apiPut, apiUpload } from "./api.js";
import type { Outlet } from "./outlets-api.js";

/**
 * A parts seller's products (Phase 5 PT4, openapi/merchant-parts.yaml) and
 * CRAL's category and make/model lists (PT3, openapi/parts-catalog.yaml).
 * The merchant sees take-home shillings, never the commission rate.
 */

export interface Money {
  amount: number;
  currency: "KES";
}

export type PartCondition = "new_genuine" | "new_aftermarket" | "used" | "refurbished";
export type ProductStatus = "draft" | "pending" | "review" | "action" | "rejected" | "live" | "paused" | "removed";

export const CONDITION_LABELS: Record<PartCondition, string> = {
  new_genuine: "New, genuine (carmaker's brand)",
  new_aftermarket: "New, aftermarket",
  used: "Used",
  refurbished: "Refurbished",
};

export const CONDITION_SHORT: Record<PartCondition, string> = {
  new_genuine: "New, genuine",
  new_aftermarket: "New, aftermarket",
  used: "Used",
  refurbished: "Refurbished",
};

export const MAX_PRODUCT_PHOTOS = 8;
export const PARTS_TRUST_THRESHOLD = 20;

export interface Fitment {
  id: string;
  make_id: string;
  make: string;
  model_id: string;
  model: string;
  year_from: number;
  year_to: number;
  engine: string | null;
}

export interface FitmentInput {
  model_id: string;
  year_from: number;
  year_to: number;
  engine: string | null;
}

export interface Product {
  id: string;
  title: string;
  brand: string | null;
  description: string;
  condition: PartCondition;
  price: Money;
  take_home: Money;
  sku: string | null;
  oem_numbers: string[];
  universal_fit: boolean;
  fitments: Fitment[];
  category: { id: string; name: string; slug: string; parent_name: string | null } | null;
  outlet: { id: string; name: string; county: string; status: string } | null;
  stock: { on_hand: number; reserved: number; available: number; low_stock_threshold: number; state: "ok" | "low" | "out" };
  units_sold: number;
  status: ProductStatus;
  /** PT5: CRAL paused this seller's parts; only CRAL can put it back. */
  paused_by_cral: boolean;
  reviewer_note: string | null;
  photos: { id: string; original_name: string; created_at: string }[];
  submitted_at: string | null;
  live_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProductInput {
  outlet_id: string;
  category_id: string;
  title: string;
  brand: string | null;
  description: string;
  condition: PartCondition;
  price: Money;
  sku: string | null;
  oem_numbers: string[];
  universal_fit: boolean;
  fitments: FitmentInput[];
  stock_on_hand?: number;
  /** Optional on create: the API defaults it to 2. */
  low_stock_threshold?: number;
}

export interface ProductCounts {
  all: number;
  live: number;
  needs_action: number;
  with_cral: number;
  low_stock: number;
  out_of_stock: number;
}

export interface Movement {
  id: string;
  kind: "adjust" | "reserve" | "release" | "sale" | "return";
  on_hand_change: number;
  reserved_change: number;
  on_hand_after: number;
  reserved_after: number;
  reason: string | null;
  by: "you" | "cral" | "system";
  created_at: string;
}

export interface PartCategory {
  id: string;
  name: string;
  slug: string;
  used_allowed: boolean;
  children: { id: string; name: string; slug: string; used_allowed: boolean }[];
}

export interface VehicleMake {
  id: string;
  name: string;
  models: { id: string; name: string }[];
}

export type ProductFilter = { status: string; stock: "any" | "low" | "out"; q: string };

export const fmtKes = (m: Money): string => `KES ${Math.round(m.amount / 100).toLocaleString("en-KE")}`;

function listUrl(f: ProductFilter, cursor?: string): string {
  const p = new URLSearchParams({ limit: "50", status: f.status, stock: f.stock });
  if (f.q.trim()) p.set("q", f.q.trim());
  if (cursor) p.set("cursor", cursor);
  return `/merchant/parts/products?${p.toString()}`;
}

export interface ProductPage {
  data: Product[];
  next_cursor: string | null;
  has_more: boolean;
  /** Over every product of the seller, whatever the filter. */
  counts: ProductCounts;
}

export const listProducts = (f: ProductFilter, cursor?: string) => apiGet<ProductPage>(listUrl(f, cursor));
export const createProduct = (input: ProductInput) => apiPost<Product>("/merchant/parts/products", input);
export const pricePreview = (amount: number) =>
  apiPost<{ price: Money; take_home: Money }>("/merchant/parts/price-preview", { price: { amount, currency: "KES" } });
export const productPhotoBlob = (productId: string, photoId: string) => apiBlob(`/merchant/parts/products/${productId}/photos/${photoId}`);
export const listMovements = (productId: string, cursor?: string) =>
  apiGet<{ data: Movement[]; next_cursor: string | null; has_more: boolean }>(
    `/merchant/parts/products/${productId}/stock-movements?limit=20${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
  );

export function usePartCategories() {
  return useQuery({
    queryKey: ["catalog", "part-categories"],
    queryFn: () => apiGet<{ data: PartCategory[] }>("/catalog/part-categories"),
    staleTime: 60 * 60 * 1000,
  });
}

export function useVehicleMakes() {
  return useQuery({
    queryKey: ["catalog", "vehicle-makes"],
    queryFn: () => apiGet<{ data: VehicleMake[] }>("/catalog/vehicle-makes"),
    staleTime: 60 * 60 * 1000,
  });
}

export function useProductList(f: ProductFilter, enabled = true) {
  return useQuery({ queryKey: ["parts-products", f], queryFn: () => listProducts(f), enabled });
}

/** Just the counts, for the nav and the offering check. */
export function useProductCounts(enabled = true) {
  return useQuery({
    queryKey: ["parts-products", { status: "all", stock: "any", q: "" }],
    queryFn: () => listProducts({ status: "all", stock: "any", q: "" }),
    enabled,
  });
}

export function useProduct(id: string | undefined) {
  return useQuery({ queryKey: ["parts-product", id], queryFn: () => apiGet<Product>(`/merchant/parts/products/${id}`), enabled: !!id });
}

/** Every page of the list through the cursor (Phase 7 M7a); `useProductList`/`useProductCounts` stay for the nav and Today. */
export function useProductPages(f: ProductFilter) {
  return useInfiniteQuery({
    queryKey: ["parts-products", f, "pages"],
    queryFn: ({ pageParam }) => listProducts(f, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.has_more && last.next_cursor ? last.next_cursor : undefined),
  });
}

/** The stock history, every page through the cursor (v1 stopped at 20). */
export function useMovementPages(id: string | undefined) {
  return useInfiniteQuery({
    queryKey: ["parts-product", id, "movements", "pages"],
    queryFn: ({ pageParam }) => listMovements(id!, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.has_more && last.next_cursor ? last.next_cursor : undefined),
    enabled: !!id,
  });
}

function useInvalidate(id?: string) {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ["parts-products"] });
    // The overview's stock counts move with a product (M7a).
    void qc.invalidateQueries({ queryKey: ["parts-overview"] });
    if (id) void qc.invalidateQueries({ queryKey: ["parts-product", id] });
  };
}

export function useUpdateProduct(id: string) {
  const invalidate = useInvalidate(id);
  return useMutation({
    mutationFn: (input: Partial<ProductInput>) => apiPatch<Product>(`/merchant/parts/products/${id}`, input),
    onSuccess: invalidate,
  });
}

export function useProductAction(id: string, action: "submit" | "pause" | "resume") {
  const invalidate = useInvalidate(id);
  return useMutation({ mutationFn: () => apiPost<Product>(`/merchant/parts/products/${id}/${action}`), onSuccess: invalidate });
}

export function useAdjustStock(id: string) {
  const invalidate = useInvalidate(id);
  return useMutation({
    mutationFn: (v: { change: number; reason: string }) => apiPost<Product>(`/merchant/parts/products/${id}/stock`, v),
    onSuccess: invalidate,
  });
}

export function useUploadProductPhoto(id: string) {
  const invalidate = useInvalidate(id);
  return useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append("file", file);
      return apiUpload<Product>(`/merchant/parts/products/${id}/photos`, form);
    },
    onSuccess: invalidate,
  });
}

export function useDeleteProductPhoto(id: string) {
  const invalidate = useInvalidate(id);
  return useMutation({
    mutationFn: (photoId: string) => apiDelete<Product>(`/merchant/parts/products/${id}/photos/${photoId}`),
    onSuccess: invalidate,
  });
}

export function useDeleteProduct(id: string) {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: () => apiDelete<void>(`/merchant/parts/products/${id}`), onSuccess: invalidate });
}

export function useSetDeliveryFees(outletId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { delivery_in_county: Money | null; delivery_elsewhere: Money | null }) =>
      apiPut<Outlet>(`/merchant/outlets/${outletId}/delivery-fees`, v),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["outlets"] });
      void qc.invalidateQueries({ queryKey: ["outlet", outletId] });
    },
  });
}

// ---------------------------------------------------------------------
// Parts orders (PT7): what customers bought from this shop
// ---------------------------------------------------------------------

export type ShopOrderStatus = "paid" | "in_progress" | "ready" | "completed" | "problem" | "cancelled" | "refunded";

export interface ShopOrder {
  id: string;
  ref: string;
  status: ShopOrderStatus;
  fulfilment: "delivery" | "pickup";
  items_total: Money;
  delivery_fee: Money;
  total: Money;
  /** What the shop keeps: items less CRAL's fee, plus the whole delivery fee. */
  take_home: Money;
  delivery_county: string | null;
  items: {
    id: string;
    product_id: string;
    title: string;
    condition: string;
    unit_price: Money;
    qty: number;
    line: Money;
    take_home: Money;
    status: "ok" | "problem" | "refunded";
    problem_reason: string | null;
    problem_note: string | null;
  }[];
  auto_confirm_at: string | null;
  /** PT8: paid only; from then the customer may cancel an unsent order. */
  cancellable_from: string | null;
  seller_answer_by: string | null;
  seller_disputed: boolean;
  problem_note: string | null;
  resolution_note: string | null;
  shop: { id: string; name: string } | null;
  /** Phone and address only on a delivery while it is open. */
  customer: { first_name: string | null; phone: string | null; delivery_address: string | null };
  paid_at: string | null;
  ready_at: string | null;
  completed_at: string | null;
  created_at: string;
}

export type ShopOrderFilter = "to_send" | "active" | "done" | "all";

export interface ShopOrderPage {
  data: ShopOrder[];
  next_cursor: string | null;
  has_more: boolean;
  /** Over every store order of the seller, whatever the filter. */
  counts: { to_send: number };
}

const listShopOrders = (filter: ShopOrderFilter, cursor?: string) =>
  apiGet<ShopOrderPage>(`/merchant/parts-orders?filter=${filter}&limit=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);

/** The first page and its counts, for the nav badge and Today. */
export function useShopOrders(filter: ShopOrderFilter, enabled = true) {
  return useQuery({
    queryKey: ["parts-orders", filter],
    queryFn: () => listShopOrders(filter),
    enabled,
  });
}

/** Every page of the list through the cursor (Phase 7 M7b; v1 stopped at 50). */
export function useShopOrderPages(filter: ShopOrderFilter) {
  return useInfiniteQuery({
    queryKey: ["parts-orders", filter, "pages"],
    queryFn: ({ pageParam }) => listShopOrders(filter, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.has_more && last.next_cursor ? last.next_cursor : undefined),
  });
}

export function useShopOrder(id: string | undefined) {
  return useQuery({ queryKey: ["parts-order", id], queryFn: () => apiGet<ShopOrder>(`/merchant/parts-orders/${id}`), enabled: !!id });
}

// PT8: the shop moves its order on, and answers a problem.
export function useShopOrderAction(id: string) {
  const qc = useQueryClient();
  // Each move answers with the order as it now stands: show it at once (M7b), then read again.
  const done = (order: ShopOrder) => {
    qc.setQueryData(["parts-order", id], order);
    void qc.invalidateQueries({ queryKey: ["parts-orders"] });
    void qc.invalidateQueries({ queryKey: ["parts-order", id] });
  };
  return {
    sent: useMutation({ mutationFn: () => apiPost<ShopOrder>(`/merchant/parts-orders/${id}/sent`), onSuccess: done }),
    handedOver: useMutation({ mutationFn: () => apiPost<ShopOrder>(`/merchant/parts-orders/${id}/handed-over`), onSuccess: done }),
    // M7b: the caller holds the key, one per attempt bound to the picked items (`refundAttempt`),
    // so a retry after a lost response replays instead of refunding again.
    refundItems: useMutation({
      mutationFn: (v: { itemIds: string[]; key: string }) =>
        apiPost<ShopOrder>(`/merchant/parts-orders/${id}/refund-items`, { item_ids: v.itemIds }, { headers: { "Idempotency-Key": v.key } }),
      onSuccess: done,
    }),
    dispute: useMutation({ mutationFn: (note: string) => apiPost<ShopOrder>(`/merchant/parts-orders/${id}/dispute`, { note }), onSuccess: done }),
  };
}

// ---------------------------------------------------------------------
// PT9: overview and CSV import
// ---------------------------------------------------------------------

export interface PartsOverview {
  take_home_this_month: Money;
  orders_to_send: number;
  open_problems: number;
  low_stock: number;
  out_of_stock: number;
  products_by_status: Record<string, number>;
  best_sellers_30d: { product_id: string; title: string; units: number }[];
}

export function usePartsOverview() {
  return useQuery({ queryKey: ["parts-overview"], queryFn: () => apiGet<PartsOverview>("/merchant/parts/overview") });
}

export interface ImportResult {
  committed: boolean;
  counts: { create: number; update: number; error: number };
  rows: { row: number; action: "create" | "update" | "error"; sku: string | null; title: string; errors: string[] }[];
}

export const importProducts = (csv: string, commit: boolean) => apiPost<ImportResult>("/merchant/parts/products/import", { csv, commit });

export const CSV_TEMPLATE = [
  "sku,title,category,condition,price_kes,stock,brand,description,oem_numbers,fits,shop,low_stock_threshold",
  'BP-001,Front brake pads,Brakes > Brake pads,aftermarket,4500,6,Bosch,"Front pads, set of 4",04465-12592,Toyota|Fielder|2007-2012; Toyota|Axio|2006-2012,,2',
  "WB-24,Wiper blade 24 inch,Service parts > Wiper blades,aftermarket,900,20,,Universal hook-fit wiper blade,,universal,,5",
].join("\n");
