import { apiGet, apiPost } from "./api.js";

/** Driver review - openapi/admin-drivers.yaml. */

export type DriverStatus = "pending" | "review" | "action" | "rejected" | "live" | "paused";
export type DriverDocKind = "driving_licence" | "national_id" | "kra_pin";
export type DriverQueueFilter = "open" | "changes_sent" | "approved" | "rejected" | "all";

export interface Money {
  amount: number;
  currency: string;
}

export interface DriverQueueRow {
  id: string;
  full_name: string;
  county: string;
  status: DriverStatus;
  merchant_id: string;
  merchant_name: string;
  merchant_approved: boolean;
  docs_accepted: number;
  licence_expired: boolean;
  submitted_at: string | null;
}

export interface DriverCaseDocument {
  kind: DriverDocKind;
  label: string;
  document_id: string | null;
  original_name: string | null;
  state: "missing" | "pending" | "ok" | "expiring" | "rejected";
  review_note: string | null;
  expires_at: string | null;
  from_account: boolean;
}

export interface DriverCase {
  id: string;
  full_name: string;
  phone: string;
  national_id: string;
  kra_pin: string;
  licence_number: string;
  licence_expiry: string;
  licence_expired: boolean;
  county: string;
  is_account_holder: boolean;
  rates: { day: Money | null; hour: Money | null; trip: Money | null };
  status: DriverStatus;
  reviewer_note: string | null;
  /** The driver's photo (DR2), or null. Not a document: no state, no decision. */
  photo_id: string | null;
  submitted_at: string | null;
  merchant: { id: string; name: string; owner_type: string; approved: boolean };
  documents: DriverCaseDocument[];
}

/** `cursor` (O2b "Show more"): the previous page's `next_cursor`. */
export type DriverListSort = "submitted" | "name";
export interface DriverQueueResponse {
  data: DriverQueueRow[];
  total: number;
  counts: Record<DriverQueueFilter, number>;
  has_more: boolean;
  next_cursor: string | null;
}

/** The Portal list's params (2026-12-16). `filter` is the older name for `status`. */
export interface DriverListParams {
  status?: string;
  filter?: string;
  q?: string;
  sort?: DriverListSort;
  dir?: "asc" | "desc";
  cursor?: string;
  pageSize?: number;
}

function driverListQuery(p: DriverListParams): string {
  const q = new URLSearchParams();
  const status = p.status ?? p.filter;
  if (status) q.set("status", status);
  for (const k of ["q", "sort", "dir", "cursor"] as const) {
    if (p[k]) q.set(k, p[k] as string);
  }
  if (p.pageSize) q.set("pageSize", String(p.pageSize));
  const qs = q.toString();
  return qs ? `?${qs}` : "";
}

export function fetchDriverQueue(params: DriverListParams | DriverQueueFilter, cursor?: string) {
  const p: DriverListParams = typeof params === "string" ? { status: params, ...(cursor ? { cursor } : {}) } : params;
  return apiGet<DriverQueueResponse>(`/admin/drivers${driverListQuery(p)}`);
}

export function fetchDriverCase(id: string) {
  return apiGet<DriverCase>(`/admin/drivers/${id}`);
}

const idem = () => ({ headers: { "Idempotency-Key": `adm-${crypto.randomUUID()}` } });

export function decideDriverDocument(id: string, kind: DriverDocKind, decision: "accept" | "reject", note?: string) {
  return apiPost<DriverCase>(`/admin/drivers/${id}/documents/${kind}/decision`, note ? { decision, note } : { decision }, idem());
}

export function decideDriver(id: string, action: "approve" | "request_changes" | "reject", note?: string) {
  return apiPost<DriverCase>(`/admin/drivers/${id}/decision`, note ? { action, note } : { action }, idem());
}

const API_BASE_URL = import.meta.env.VITE_API_URL ?? "http://localhost:4000";

/** A driver document's bytes as an object URL, with the bearer token attached. */
export async function driverDocObjectUrl(driverId: string, documentId: string): Promise<string> {
  const { getAccessToken } = await import("./auth.js");
  const res = await fetch(`${API_BASE_URL}/admin/drivers/${driverId}/documents/${documentId}`, {
    headers: { Authorization: `Bearer ${getAccessToken() ?? ""}` },
  });
  if (!res.ok) throw new Error(`document ${res.status}`);
  return URL.createObjectURL(await res.blob());
}

/** The driver's photo as an object URL, with the bearer token attached. */
export async function driverPhotoObjectUrl(driverId: string): Promise<string> {
  const { getAccessToken } = await import("./auth.js");
  const res = await fetch(`${API_BASE_URL}/admin/drivers/${driverId}/photo`, {
    headers: { Authorization: `Bearer ${getAccessToken() ?? ""}` },
  });
  if (!res.ok) throw new Error(`photo ${res.status}`);
  return URL.createObjectURL(await res.blob());
}
