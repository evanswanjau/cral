export type BookingStatus =
  | "requested"
  /** Waiting for the merchant to price it (PR T3). */
  | "quote_requested"
  /** Priced; waiting for the renter to accept (PR T3). */
  | "quoted"
  | "confirmed"
  | "active"
  | "completed"
  | "declined"
  | "expired"
  | "cancelled";

export interface BookingRow {
  id: string;
  ref: string;
  merchant_id: string;
  /** Null for a driver-only booking - the renter's own car (20261018100000). */
  vehicle_id: string | null;
  /** The merchant's driver on this booking, if any. At least one of vehicle_id / driver_id is set. */
  driver_id: string | null;
  /** The driver's share of `gross`, its unit and quantity - display snapshots like rate_unit/rate_quantity. */
  driver_amount: number | null;
  driver_currency: string | null;
  driver_rate_unit: string | null;
  driver_rate_quantity: number | null;
  /** Driver-only: the car the driver is coming to drive, as the renter described it. */
  hire_car_details: string | null;
  /** The other half of a car + another owner's driver request (20261019090000). */
  linked_booking_id: string | null;
  hirer_id: string;
  status: BookingStatus;
  pickup_at: Date;
  dropoff_at: Date;
  pickup_location: string;
  dropoff_location: string;
  note_from_hirer: string | null;
  gross_amount: number;
  gross_currency: string;
  commission_amount: number;
  commission_currency: string;
  merchant_net_amount: number;
  merchant_net_currency: string;
  deposit_amount: number;
  deposit_currency: string;
  cancellation_fee_amount: number | null;
  cancellation_fee_currency: string | null;
  refund_amount: number | null;
  refund_currency: string | null;
  payout_method: string;
  payout_detail: string;
  payout_account_name: string;
  response_due_at: Date | null;
  decline_reason_code: string | null;
  decline_note: string | null;
  cancel_reason: string | null;
  has_pickup_condition_photos: boolean;
  returned_at: Date | null;
  deposit_release_at: Date | null;
  deposit_released: boolean;
  rating_open_until: Date | null;
  /** The `payment_requests` row that last succeeded for this booking, if any (2026-09-11 payments slice). */
  payment_request_id: string | null;
  /** When the paid job's SMS reached the driver (DR4, 20261127100000). Null until then, and on a car-only booking. */
  driver_sms_sent_at: Date | null;
  /** The Portal's follow-up flag (2026-12-17): all three set, or all null. */
  ops_flag_reason: string | null;
  ops_flagged_at: Date | null;
  ops_flagged_by: string | null;
  /** "day" | "hour" | "trip" - the vehicle's hiring unit at booking time (owner's call, 2026-09-23). Display only - `gross` was already computed once and never recomputed. */
  rate_unit: string;
  /** Days for a day-unit booking, hours (rounded up) for hour, always 1 for trip. */
  rate_quantity: number;
  /** Truck requests only (20261115090000): where from / to, all four set or none. */
  route_from: string | null;
  route_from_county: string | null;
  route_to: string | null;
  route_to_county: string | null;
  /** Truck requests only: what's being moved, and roughly how heavy (kg). */
  cargo_description: string | null;
  cargo_kg: number | null;
  /** PR T3: when the merchant priced a quote_requested booking, their note, and when the price lapses. */
  quoted_at: Date | null;
  quote_note: string | null;
  quote_expires_at: Date | null;
  /** Hire safety HS3 (20261230100000), written by `lib/booking-hold.ts` only. Null when paid, or with the switch off. */
  hold_step: "papers" | "pay" | null;
  hold_due_at: Date | null;
  hold_restarted: boolean;
  hold_reminded_at: Date | null;
  /** Why the sweep released an accepted booking. */
  close_reason: "papers_not_cleared" | "not_paid" | null;
  created_at: Date;
  updated_at: Date;
}

export type HandoverKind = "pickup" | "return";

export type HandoverState =
  | "created"
  | "qr_scanned"
  | "otp_sent"
  | "otp_verified"
  | "condition_logged"
  | "confirmed"
  | "completed"
  | "expired"
  | "failed"
  | "offline_pending"
  | "reconciled";

export interface HandoverRow {
  id: string;
  booking_id: string;
  kind: HandoverKind;
  state: HandoverState;
  otp_code_hash: string | null;
  otp_attempts: number;
  otp_sent_at: Date | null;
  otp_expires_at: Date | null;
  masked_destination: string | null;
  /** Who was given the pickup code: the renter (emailed, read to the merchant) or the driver (texted, read to the renter). 20261127100000. */
  code_holder: "hirer" | "driver";
  odometer_km: number | null;
  fuel_level: string | null;
  condition_notes: string | null;
  confirmed_at: Date | null;
  completed_at: Date | null;
  expires_at: Date;
  created_at: Date;
  updated_at: Date;
}

export type BookingEventTone = "grey" | "blue" | "green" | "amber" | "red";
export type BookingEventActorType = "merchant" | "hirer" | "system";

export interface BookingEventRow {
  id: string;
  booking_id: string;
  merchant_id: string;
  kind: string;
  tone: BookingEventTone;
  label: string;
  body: string | null;
  actor_type: BookingEventActorType;
  actor_name: string | null;
  occurred_at: Date;
  created_at: Date;
  updated_at: Date;
}

export type BookingReportKind = "claim" | "conduct";
export type BookingReportCategory =
  | "damage"
  | "fuel_short"
  | "late_return"
  | "missing_equipment"
  | "cleaning"
  | "conduct"
  | "other";
export type BookingReportStatus = "filed" | "under_review" | "resolved";

export interface BookingReportRow {
  id: string;
  booking_id: string;
  merchant_id: string;
  kind: BookingReportKind;
  category: BookingReportCategory;
  description: string;
  amount_amount: number | null;
  amount_currency: string | null;
  evidence_document_ids: string[];
  status: BookingReportStatus;
  escalated_dispute_id: string | null;
  created_at: Date;
  updated_at: Date;
}
