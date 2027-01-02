import { apiDelete, apiGet, apiPost, apiPut } from "./api.js";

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
  /** Ops flagged it for follow-up (the Portal's safe actions, 2026-12-17). */
  flagged: boolean;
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
  /** How long an accepted, unpaid booking keeps its dates (HS5). */
  hold: { step: "papers" | "pay"; due_at: string } | null;
  /** Why an accepted booking was released. */
  close_reason: "papers_not_cleared" | "not_paid" | null;
  returned_at: string | null;
  // The Portal detail page (2026-12-17): the car, the people's phones, the handovers and the rest of the record.
  hirer_phone: string | null;
  hirer_documents: Array<{ kind: "national_id" | "driving_licence"; state: "missing" | "pending" | "ok" | "rejected" }>;
  merchant_phone: string | null;
  merchant_email: string | null;
  vehicle: BookingVehicle | null;
  driver: { id: string; full_name: string; phone: string; county: string; status: string; has_photo: boolean } | null;
  hire_car_details: string | null;
  linked_booking: { id: string; ref: string; status: AdminBookingStatus } | null;
  rate_unit: string;
  rate_quantity: number;
  /** Ops only: never shown to a merchant. */
  deposit: Money;
  deposit_release_at: string | null;
  deposit_released: boolean;
  cancellation_fee: Money | null;
  refund: Money | null;
  payout: { method: string; detail: string; account_name: string };
  decline_note: string | null;
  rating_open_until: string | null;
  handovers: BookingHandover[];
  condition_photos: BookingPhoto[];
  /** Ops' internal notes, newest first; never shown to a renter or merchant. */
  notes: BookingNote[];
  flag: BookingFlag | null;
  can_resend_driver_sms: boolean;
}

export interface BookingNote {
  id: string;
  body: string;
  admin_name: string;
  created_at: string;
}

export interface BookingFlag {
  reason: string;
  at: string;
  by: string;
}

export interface BookingPhoto {
  document_id: string;
  /** Behind the admin token: fetch it with `apiBlob`, never as a bare `img src`. */
  url: string;
  original_name: string;
  content_type: string;
  uploaded_at: string;
}

export interface BookingVehicle {
  id: string;
  make: string;
  model: string;
  year: string;
  registration: string;
  type: string;
  transmission: string;
  fuel: string;
  colour: string | null;
  seats: number;
  county: string | null;
  status: string;
  daily_rate: Money;
  hiring_unit: string;
  photos: BookingPhoto[];
}

export interface BookingHandover {
  id: string;
  kind: "pickup" | "return";
  state: string;
  code_holder: "hirer" | "driver";
  odometer_km: number | null;
  fuel_level: string | null;
  condition_notes: string | null;
  otp_sent_at: string | null;
  confirmed_at: string | null;
  completed_at: string | null;
  expires_at: string | null;
}

export interface BookingListParams {
  status?: AdminBookingTab;
  q?: string;
  type?: AdminBookingType[];
  pickupFrom?: string;
  pickupTo?: string;
  requestedFrom?: string;
  requestedTo?: string;
  /** Only flagged bookings. */
  flagged?: boolean;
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
  if (params.flagged) q.set("flagged", "1");
  if (params.pageSize) q.set("pageSize", String(params.pageSize));
  const qs = q.toString();
  return apiGet<AdminBookingsResponse>(`/admin/bookings${qs ? `?${qs}` : ""}`);
}

/** How many bookings were requested after `since` (an ISO instant). */
export function fetchNewBookingCount(since: string) {
  return apiGet<{ count: number }>(`/admin/bookings/new-count?since=${encodeURIComponent(since)}`);
}

const idem = () => ({ headers: { "Idempotency-Key": `adm-${crypto.randomUUID()}` } });

/** The safe actions (2026-12-17): no money moves, nothing the renter or owner sees changes. */
export function addBookingNote(id: string, body: string) {
  return apiPost<BookingNote>(`/admin/bookings/${id}/notes`, { body });
}

export function flagBooking(id: string, reason: string) {
  return apiPut<{ flag: BookingFlag }>(`/admin/bookings/${id}/flag`, { reason });
}

export function unflagBooking(id: string) {
  return apiDelete<{ flag: null }>(`/admin/bookings/${id}/flag`);
}

export function resendDriverSms(id: string) {
  return apiPost<{ sent_at: string | null }>(`/admin/bookings/${id}/resend-driver-sms`, undefined, idem());
}

export function fetchBookingDetail(id: string) {
  return apiGet<AdminBookingDetail>(`/admin/bookings/${id}`);
}
