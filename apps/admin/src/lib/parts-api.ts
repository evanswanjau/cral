import { apiGet, apiPost } from "./api.js";
import type { ChecklistItem } from "./vehicles-api.js";

/** Parts product moderation - openapi/admin-parts.yaml (Phase 5 PT5). */

export type ProductStatus = "pending" | "review" | "action" | "rejected" | "live" | "paused" | "removed";
export type PartsQueueFilter = "open" | "changes_sent" | "live" | "rejected" | "removed" | "all";
export type PartsReportFilter = "open" | "handled" | "all";
type Money = { amount: number; currency: "KES" };

export interface PartsQueueRow {
  id: string;
  title: string;
  category: string;
  condition: string;
  price: Money;
  status: ProductStatus;
  merchant_id: string;
  merchant_name: string;
  merchant_approved_products: number;
  assignee_name: string | null;
  open_reports: number;
  submitted_at: string | null;
}

export interface PartsCase {
  id: string;
  title: string;
  brand: string | null;
  description: string;
  condition: string;
  price: Money;
  commission: Money;
  sku: string | null;
  oem_numbers: string[];
  universal_fit: boolean;
  fitments: { id: string; make: string; model: string; year_from: number; year_to: number; engine: string | null }[];
  category: { id: string; name: string; parent_name: string | null } | null;
  outlet: { id: string; name: string; county: string; status: string; visited_on: string | null } | null;
  stock: { on_hand: number; reserved: number; available: number };
  status: ProductStatus;
  ops_paused: boolean;
  reviewer_note: string | null;
  photos: { id: string; original_name: string; content_type: string; created_at: string }[];
  submitted_at: string | null;
  live_at: string | null;
  assignee: { id: string; name: string } | null;
  merchant: {
    id: string;
    name: string;
    approved: boolean;
    parts_approved_products: number;
    parts_taken_down: number;
    parts_paused: { at: string; note: string | null; by: string | null } | null;
  };
  open_reports: number;
  checklist: {
    items: ChecklistItem[];
    checked: number;
    total: number;
    flagged: number;
    outstanding: number;
    complete: boolean;
    suggested_note: { changes: string; reject: string };
  };
}

export interface PartsReport {
  id: string;
  reason: string;
  details: string | null;
  status: "open" | "dismissed" | "actioned";
  reporter_name: string | null;
  handled_by_name: string | null;
  handled_at: string | null;
  handled_note: string | null;
  created_at: string;
  product: { id: string; title: string; status: ProductStatus; merchant_id: string; merchant_name: string };
}

/** One parts review on the Ops list (`GET /admin/parts/reviews`, PT10). */
export interface AdminPartsReview {
  id: string;
  rating: number;
  body: string | null;
  status: "visible" | "removed";
  removed_note: string | null;
  product: { id: string; title: string };
  created_at: string;
}

export const PARTS_REPORT_REASON_LABELS: Record<string, string> = {
  counterfeit: "Looks counterfeit",
  wrong_category: "Wrong category",
  prohibited: "Shouldn't be sold",
  misleading: "Misleading listing",
  other: "Something else",
};

export const CONDITION_LABELS: Record<string, string> = {
  new_genuine: "New, genuine",
  new_aftermarket: "New, aftermarket",
  used: "Used",
  refurbished: "Refurbished",
};

type Page<T> = { data: T[]; total: number; has_more: boolean; next_cursor: string | null };

const idem = () => ({ headers: { "Idempotency-Key": `adm-${crypto.randomUUID()}` } });

/** `cursor` (O2b "Show more"): the previous page's `next_cursor`. */
export type PartsListSort = "submitted" | "price" | "title";
export interface PartsListParams {
  status?: string;
  q?: string;
  sort?: PartsListSort;
  dir?: "asc" | "desc";
  cursor?: string;
  pageSize?: number;
}
export type PartsQueueResponse = Page<PartsQueueRow> & { total: number; counts: Record<PartsQueueFilter, number> };

function listQuery(p: { status?: string; filter?: string; q?: string; sort?: string; dir?: string; cursor?: string; pageSize?: number; kind?: string }): string {
  const q = new URLSearchParams();
  const status = p.status ?? p.filter;
  if (status) q.set("status", status);
  for (const k of ["q", "sort", "dir", "cursor", "kind"] as const) {
    if (p[k]) q.set(k, p[k] as string);
  }
  if (p.pageSize) q.set("pageSize", String(p.pageSize));
  const qs = q.toString();
  return qs ? `?${qs}` : "";
}

/** The Portal list (2026-12-16); the older `(filter, cursor)` form still works. */
export const fetchPartsQueue = (params: PartsListParams | PartsQueueFilter, cursor?: string) =>
  apiGet<PartsQueueResponse>(`/admin/parts/products${listQuery(typeof params === "string" ? { status: params, ...(cursor ? { cursor } : {}) } : params)}`);
export const fetchPartsCase = (id: string) => apiGet<PartsCase>(`/admin/parts/products/${id}`);
export const assignPartsCase = (id: string) => apiPost<PartsCase>(`/admin/parts/products/${id}/assign`);
export const setPartsCheck = (id: string, body: { item_id: string; result: "pending" | "pass" | "flag"; note?: string | null }) =>
  apiPost<PartsCase>(`/admin/parts/products/${id}/checklist`, body);
export const decidePartsCase = (id: string, action: "approve" | "request_changes" | "reject", note?: string) =>
  apiPost<PartsCase>(`/admin/parts/products/${id}/decision`, note ? { action, note } : { action }, idem());
export const takeDownProduct = (id: string, note: string) => apiPost<PartsCase>(`/admin/parts/products/${id}/take-down`, { note }, idem());
export const pauseSellerParts = (merchantId: string, note: string) =>
  apiPost<{ products_paused: number }>(`/admin/merchants/${merchantId}/parts-pause`, { note }, idem());
export const resumeSellerParts = (merchantId: string) =>
  apiPost<{ products_resumed: number }>(`/admin/merchants/${merchantId}/parts-resume`, {}, idem());
export const fetchPartsReports = (filter: PartsReportFilter) => apiGet<Page<PartsReport>>(`/admin/parts/reports?filter=${filter}&limit=100`);
export const resolvePartsReport = (id: string, action: "dismiss" | "take_down", note?: string) =>
  apiPost<PartsReport>(`/admin/parts/reports/${id}/resolve`, note ? { action, note } : { action }, idem());

const API_BASE_URL = import.meta.env.VITE_API_URL ?? "http://localhost:4000";

/** A photo's bytes as an object URL, with the bearer token attached. */
export async function partsPhotoObjectUrl(productId: string, photoId: string): Promise<string> {
  const { getAccessToken } = await import("./auth.js");
  const res = await fetch(`${API_BASE_URL}/admin/parts/products/${productId}/photos/${photoId}`, {
    headers: { Authorization: `Bearer ${getAccessToken() ?? ""}` },
  });
  if (!res.ok) throw new Error(`photo ${res.status}`);
  return URL.createObjectURL(await res.blob());
}

// ---------------------------------------------------------------------
// Parts store orders (PT8): problems for Ops to settle
// ---------------------------------------------------------------------

export type StoreOrderStatus = "paid" | "in_progress" | "ready" | "completed" | "problem" | "cancelled" | "refunded";

export interface AdminStoreOrder {
  id: string;
  ref: string;
  status: StoreOrderStatus;
  fulfilment: "delivery" | "pickup";
  items_total: Money;
  delivery_fee: Money;
  total: Money;
  commission: Money;
  take_home: Money;
  delivery_address: string | null;
  delivery_county: string | null;
  problem_note: string | null;
  resolution_note: string | null;
  seller_disputed: boolean;
  seller_dispute_note: string | null;
  seller_answer_by: string | null;
  waiting_for_shop: boolean;
  paid_at: string | null;
  ready_at: string | null;
  completed_at: string | null;
  created_at: string;
  items: { id: string; title: string; condition: string; qty: number; line: Money; commission: Money; status: "ok" | "problem" | "refunded"; problem_reason: string | null; problem_note: string | null }[];
  shop: { id: string; name: string; county: string; merchant_id: string } | null;
  customer: { name: string | null; phone: string | null };
}

/** `cursor` (O3c "Show more"): the previous page's `next_cursor`. */
export type StoreListSort = "ordered" | "total";
export interface StoreListParams {
  status: string;
  q?: string;
  sort?: StoreListSort;
  dir?: "asc" | "desc";
  cursor?: string;
  pageSize?: number;
}
export interface StoreOrdersResponse {
  data: AdminStoreOrder[];
  next_cursor: string | null;
  has_more: boolean;
  total: number;
  /** Per status, plus `all`, under the search. */
  counts: Record<string, number>;
}
/** The Portal list (2026-12-16); the older `(status, cursor)` form still works. */
export const fetchStoreOrders = (params: StoreListParams | string, cursor?: string) =>
  apiGet<StoreOrdersResponse>(`/admin/parts-orders${listQuery(typeof params === "string" ? { status: params, ...(cursor ? { cursor } : {}) } : params)}`);
export const fetchStoreOrder = (id: string) => apiGet<AdminStoreOrder>(`/admin/parts-orders/${id}`);
export const resolveStoreOrder = (id: string, refundItemIds: string[], note: string) =>
  apiPost<AdminStoreOrder>(`/admin/parts-orders/${id}/resolve`, { refund_item_ids: refundItemIds, note }, idem());
