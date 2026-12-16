import { apiGet, apiPost } from "./api.js";

export type ServiceRequestReason = "mechanical_breakdown" | "accident";
export type ServiceRequestStatus = "requested" | "quoted" | "accepted" | "declined" | "completed" | "cancelled";

export interface Money {
  amount: number;
  currency: string;
}

export interface ServiceRequestQueueRow {
  id: string;
  reason: ServiceRequestReason;
  status: ServiceRequestStatus;
  pickup_location: string;
  destination_location: string | null;
  requester_name: string | null;
  requester_email: string;
  distance_km: number | null;
  quoted_amount: Money | null;
  created_at: string;
}

export interface ServiceRequestCase extends ServiceRequestQueueRow {
  contact_phone: string;
  description: string | null;
  quote_note: string | null;
  quoted_at: string | null;
  decline_reason: string | null;
  cancel_reason: string | null;
}

export type ServiceListTab = "open" | "requested" | "quoted" | "accepted" | "declined" | "completed" | "cancelled" | "all";
export type ServiceListSort = "requested" | "quoted";

export interface ServiceRequestsResponse {
  data: ServiceRequestQueueRow[];
  next_cursor: string | null;
  has_more: boolean;
  total: number;
  counts: Record<ServiceListTab, number>;
}

/** The Portal list's params (2026-12-16). */
export interface ServiceListParams {
  status?: string;
  q?: string;
  reason?: ServiceRequestReason;
  requestedFrom?: string;
  requestedTo?: string;
  sort?: ServiceListSort;
  dir?: "asc" | "desc";
  cursor?: string;
  pageSize?: number;
}

/**
 * The list's path, exactly v1's plus the API's cursor (Phase 7 O3a2).
 * "open" sends no `status`: the API has no `open` value (it would 400) and
 * its default is the open set (requested, quoted, accepted). "all" is sent
 * as `status=all`, as v1.
 */
export function serviceRequestsPath(params: ServiceListParams = {}): string {
  const q = new URLSearchParams();
  if (params.status && params.status !== "open") q.set("status", params.status);
  for (const k of ["q", "reason", "requestedFrom", "requestedTo", "sort", "dir", "cursor"] as const) {
    if (params[k]) q.set(k, params[k] as string);
  }
  if (params.pageSize) q.set("pageSize", String(params.pageSize));
  const qs = q.toString();
  return `/admin/service-requests${qs ? `?${qs}` : ""}`;
}

export function fetchServiceRequests(params: ServiceListParams = {}) {
  return apiGet<ServiceRequestsResponse>(serviceRequestsPath(params));
}

export function fetchServiceRequestCase(id: string) {
  return apiGet<ServiceRequestCase>(`/admin/service-requests/${id}`);
}

export function quoteServiceRequest(
  id: string,
  input: { distance_km?: number | null; amount_cents?: number | null; note?: string | null },
) {
  return apiPost<ServiceRequestCase>(`/admin/service-requests/${id}/quote`, input);
}

export function declineServiceRequest(id: string, reason: string) {
  return apiPost<ServiceRequestCase>(`/admin/service-requests/${id}/decline`, { reason });
}

export function completeServiceRequest(id: string) {
  return apiPost<ServiceRequestCase>(`/admin/service-requests/${id}/complete`, {});
}
