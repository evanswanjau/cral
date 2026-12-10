import { apiGet, apiPost } from "./api.js";
import type { ChecklistItem } from "./vehicles-api.js";

/** Sale-listing review and reports - openapi/admin-sales.yaml (Phase 6 CS2). */

export type SaleStatus = "pending" | "review" | "action" | "rejected" | "live" | "paused" | "held" | "sold" | "withdrawn";
export type SaleQueueFilter = "open" | "changes_sent" | "live" | "rejected" | "closed" | "all";
export type ReportFilter = "open" | "handled" | "all";
type Money = { amount: number; currency: "KES" };

export interface SaleQueueRow {
  id: string;
  ref: string;
  title: string;
  registration: string;
  county: string;
  asking_price: Money;
  status: SaleStatus;
  merchant_id: string;
  merchant_name: string;
  merchant_approved: boolean;
  assignee_name: string | null;
  open_reports: number;
  submitted_at: string | null;
}

export interface SaleFile {
  id: string;
  kind: "photo" | "logbook";
  original_name: string;
  content_type: string;
  created_at: string;
}

export interface SaleCase {
  id: string;
  ref: string;
  status: SaleStatus;
  body_type: string;
  make: string;
  model: string;
  year: number;
  registration: string;
  mileage_km: number;
  transmission: string;
  fuel: string;
  engine_cc: number | null;
  colour: string | null;
  import_status: string;
  accident_history: string;
  known_faults: string;
  encumbered: boolean;
  asking_price: Money;
  negotiable: boolean;
  county: string;
  viewing_area: string;
  description: string | null;
  reviewer_note: string | null;
  submitted_at: string | null;
  live_at: string | null;
  assignee: { id: string; name: string } | null;
  photos: SaleFile[];
  logbook: SaleFile | null;
  merchant: { id: string; name: string; owner_type: string; approved: boolean };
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

export interface SaleReport {
  id: string;
  reason: string;
  details: string | null;
  status: "open" | "dismissed" | "actioned";
  reporter_name: string | null;
  handled_by_name: string | null;
  handled_at: string | null;
  handled_note: string | null;
  created_at: string;
  listing: { id: string; ref: string; title: string; status: SaleStatus; merchant_name: string };
}

export const REPORT_REASON_LABELS: Record<string, string> = {
  scam: "Looks like a scam",
  not_this_car: "Photos aren't this car",
  wrong_details: "Details are wrong",
  already_sold: "Already sold",
  offensive: "Offensive content",
  other: "Something else",
};

type Page<T> = { data: T[]; total: number; has_more: boolean; next_cursor: string | null };

/** `cursor` (O2b "Show more"): the previous page's `next_cursor`. */
export const fetchSaleQueue = (filter: SaleQueueFilter, cursor?: string) =>
  apiGet<Page<SaleQueueRow>>(`/admin/sale-listings?filter=${filter}&limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
export const fetchSaleCase = (id: string) => apiGet<SaleCase>(`/admin/sale-listings/${id}`);
export const assignSale = (id: string) => apiPost<SaleCase>(`/admin/sale-listings/${id}/assign`);
export const setSaleCheck = (id: string, body: { item_id: string; result: "pending" | "pass" | "flag"; note?: string | null }) =>
  apiPost<SaleCase>(`/admin/sale-listings/${id}/checklist`, body);

const idem = () => ({ headers: { "Idempotency-Key": `adm-${crypto.randomUUID()}` } });

export function decideSale(id: string, action: "approve" | "request_changes" | "reject", note?: string) {
  return apiPost<SaleCase>(`/admin/sale-listings/${id}/decision`, note ? { action, note } : { action }, idem());
}

export const fetchSaleReports = (filter: ReportFilter) => apiGet<Page<SaleReport>>(`/admin/sale-reports?filter=${filter}&limit=100`);

export function resolveSaleReport(id: string, action: "dismiss" | "pause" | "take_down", note?: string) {
  return apiPost<SaleReport>(`/admin/sale-reports/${id}/resolve`, note ? { action, note } : { action }, idem());
}

const API_BASE_URL = import.meta.env.VITE_API_URL ?? "http://localhost:4000";

/** A file's bytes as an object URL, with the bearer token attached. */
export async function saleFileObjectUrl(listingId: string, fileId: string): Promise<string> {
  const { getAccessToken } = await import("./auth.js");
  const res = await fetch(`${API_BASE_URL}/admin/sale-listings/${listingId}/files/${fileId}`, {
    headers: { Authorization: `Bearer ${getAccessToken() ?? ""}` },
  });
  if (!res.ok) throw new Error(`file ${res.status}`);
  return URL.createObjectURL(await res.blob());
}

export const kes = (m: Money) => `KES ${(m.amount / 100).toLocaleString("en-KE", { maximumFractionDigits: 0 })}`;

// --- Viewing requests (CS3c): Ops reads, never acts ---------------------------

export type ViewingStatus = "requested" | "confirmed" | "declined" | "cancelled" | "lapsed" | "done";
export type ViewingFilter = "waiting_24h" | ViewingStatus | "all";

/** A viewing request as Ops reads it: names, never a phone. */
export interface AdminSaleViewing {
  id: string;
  status: ViewingStatus;
  listing: { id: string; ref: string; title: string; county: string };
  preferred_day: string;
  preferred_slot: "morning" | "afternoon" | "evening";
  scheduled_at: string | null;
  place: string | null;
  decline_reason: string | null;
  cancelled_by: "buyer" | "seller" | "system" | null;
  cancel_reason: string | null;
  created_at: string;
  responded_at: string | null;
  seller: { name: string; phone: null };
  buyer: { name: string; phone: null };
}

export interface AdminSaleViewingPage {
  data: AdminSaleViewing[];
  has_more: boolean;
  next_cursor: string | null;
  counts: { requested: number; waiting_over_24h: number; confirmed: number };
}

export function fetchSaleViewings(filter: ViewingFilter) {
  const q = filter === "waiting_24h" ? "waiting_over_hours=24" : filter === "all" ? "" : `status=${filter}`;
  return apiGet<AdminSaleViewingPage>(`/admin/sale-viewings?limit=100${q ? `&${q}` : ""}`);
}

// --- Sales and disputes (CS3d) -------------------------------------------------

export type SaleRecordFilter = "disputed" | "recorded" | "dismissed" | "all";

/** A recorded sale. Phones are present only while it is disputed (Ops calls both). */
export interface AdminSaleRecord {
  id: string;
  status: "recorded" | "disputed" | "dismissed";
  source: "seller_marked" | "seller_answered" | "buyer_answered";
  disputed_by: "buyer" | "seller" | null;
  listing: { id: string; ref: string; title: string; status: SaleStatus; county: string };
  asking_price: { amount: number; currency: string };
  seller: { name: string; phone: string | null };
  buyer: { name: string; phone: string | null } | null;
  viewing: { id: string; scheduled_at: string | null; buyer_answer: string | null; seller_answer: string | null } | null;
  created_at: string;
  disputed_at: string | null;
  decided_at: string | null;
  decision_note: string | null;
}

export const fetchSaleRecords = (status: SaleRecordFilter) =>
  apiGet<{ data: AdminSaleRecord[]; has_more: boolean; next_cursor: string | null; counts: { disputed: number; recorded: number } }>(
    `/admin/sale-records?status=${status}&limit=100`,
  );

export const decideSaleRecord = (id: string, action: "record" | "dismiss", note: string) =>
  apiPost<AdminSaleRecord>(`/admin/sale-records/${id}/decide`, { action, note });
