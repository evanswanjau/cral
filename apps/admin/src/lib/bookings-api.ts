import { apiGet } from "./api.js";

export type AdminBookingStatus =
  | "requested"
  | "quote_requested"
  | "quoted"
  | "confirmed"
  | "active"
  | "completed"
  | "declined"
  | "expired"
  | "cancelled";

interface Money {
  amount: number;
  currency: string;
}

/** What was hired, as the API works it out from the vehicle's type and whether a driver is on it. */
export type AdminBookingType = "self_drive" | "with_driver" | "driver_only" | "machine" | "truck";

/** The list's tabs: groups of statuses the API counts. */
export type AdminBookingTab = "all" | "pending" | "confirmed" | "on_hire" | "completed" | "cancelled";

export type AdminBookingSort = "requested" | "pickup" | "total";

export interface AdminBookingSummary {
  id: string;
  ref: string;
  status: AdminBookingStatus;
  type: AdminBookingType;
  pickup_at: string;
  dropoff_at: string;
  gross: Money;
  hirer_name: string;
  /** Null when the merchant has no name on file. */
  merchant_name: string | null;
  /** Make and model, no year; null on a driver-only booking or a vehicle no longer on file. */
  vehicle_name: string | null;
  registration: string | null;
  driver_name: string | null;
  vehicle_label: string;
  created_at: string;
}

export interface AdminBookingsResponse {
  items: AdminBookingSummary[];
  /** How many match the tab, search and filters. */
  total: number;
  /** Per tab, under the same search and filters, whatever tab is open. */
  counts: Record<AdminBookingTab, number>;
  next_cursor: string | null;
  has_more: boolean;
}

export interface AdminBookingDetail extends Omit<AdminBookingSummary, "merchant_name"> {
  /** The detail page always has words here: "(no name on file)" when the merchant has none. */
  merchant_name: string;
  hirer_id: string;
  hirer_email: string;
  hirer_id_verified: boolean;
  merchant_id: string;
  vehicle_id: string | null;
  driver_id: string | null;
  pickup_location: string;
  dropoff_location: string;
  /** Truck requests only (PR T2) - null on every other booking. */
  route: { from: string; from_county: string; to: string; to_county: string } | null;
  cargo: { description: string; kg: number | null } | null;
  /** The owner's price on a quoted booking (PR T3). */
  quote: { amount: Money; note: string | null; quoted_at: string; expires_at: string | null } | null;
  note_from_hirer: string | null;
  commission: Money;
  merchant_net: Money;
  payment_status: "none" | "pending" | "success" | "failed" | "cancelled";
  response_due_at: string | null;
  decline_reason_code: string | null;
  cancel_reason: string | null;
  returned_at: string | null;
}

export interface BookingListParams {
  status?: AdminBookingTab;
  q?: string;
  type?: AdminBookingType[];
  pickupFrom?: string;
  pickupTo?: string;
  requestedFrom?: string;
  requestedTo?: string;
  sort?: AdminBookingSort;
  dir?: "asc" | "desc";
  cursor?: string;
  pageSize?: number;
}

export function fetchBookings(params: BookingListParams = {}) {
  const q = new URLSearchParams();
  for (const key of ["status", "q", "pickupFrom", "pickupTo", "requestedFrom", "requestedTo", "sort", "dir", "cursor"] as const) {
    const v = params[key];
    if (v) q.set(key, v);
  }
  for (const t of params.type ?? []) q.append("type", t);
  if (params.pageSize) q.set("pageSize", String(params.pageSize));
  const qs = q.toString();
  return apiGet<AdminBookingsResponse>(`/admin/bookings${qs ? `?${qs}` : ""}`);
}

/** How many bookings were requested after `since` (an ISO instant). */
export function fetchNewBookingCount(since: string) {
  return apiGet<{ count: number }>(`/admin/bookings/new-count?since=${encodeURIComponent(since)}`);
}

export function fetchBookingDetail(id: string) {
  return apiGet<AdminBookingDetail>(`/admin/bookings/${id}`);
}
