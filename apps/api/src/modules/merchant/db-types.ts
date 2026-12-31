export interface MerchantRow {
  id: string;
  user_id: string;
  owner_type: string;
  company_name: string | null;
  company_cert_no: string | null;
  company_kra: string | null;
  company_email: string | null;
  company_address: string | null;
  /** Listing-facing name when it differs from the registered one (Settings → Business). */
  trading_name: string | null;
  first_name: string | null;
  middle_name: string | null;
  surname: string | null;
  national_id: string | null;
  kra_pin: string | null;
  payout_same: boolean;
  payout_method: string;
  payout_detail: string | null;
  /** Long-booking instalment rhythm — "weekly" | "monthly". Stored, not yet acted on. Always "monthly" for bank. */
  payout_schedule: string;
  /** "Name on the M-Pesa line" (Settings → Payouts). Not collected at onboarding. */
  payout_mpesa_name: string | null;
  bank_name: string | null;
  bank_branch: string | null;
  bank_account_name: string | null;
  bank_account_number: string | null;
  merchant_terms_accepted_version: string | null;
  merchant_terms_accepted_at: Date | null;
  merchant_terms_accepted_ip: string | null;
  onboarding_step: number;
  /** Furthest step ever reached — drives which stepper tabs stay clickable. */
  onboarding_max_step: number;
  onboarding_screen: string;
  onboarding_submitted: boolean;
  /** Set only once an admin approves the account — nothing does that yet in Phase 1 (no admin portal). */
  approved_at: Date | null;
  /** A demo merchant from a `--sample` seed run: its listings show tagged and can't be booked or bought (20261209090000). */
  is_sample: boolean;
  /** Someone with no car who only lists drivers - waives onboarding's "at least one vehicle" (20261018090000). */
  drivers_only: boolean;
  /** Someone with no vehicle who offers garage services only - waives the same rule (20261120090000). */
  garage_only: boolean;
  /** Someone with no vehicle who only sells cars - waives the same rule (20261124090000). */
  sells_only: boolean;
  /** Parts products Ops has approved (Phase 5 PT4/PT5); from 20 a product goes live on submit (20261202090000). */
  parts_approved_products: number;
  /** Ops paused this seller's parts (PT5): no submit or resume while set (20261203090000). */
  parts_paused_at: Date | null;
  parts_paused_note: string | null;
  parts_paused_by: string | null;
  /** Set by an admin's business-level "Request changes"; cleared on approve (20261109090000). */
  review_changes_requested_at: Date | null;
  /** What the merchant was told with that request. */
  review_note: string | null;
  /** The sales agent (`admin_users`) who brought this merchant in - null for a self sign-up (20261118090000). */
  onboarded_by: string | null;
  /** "self" | "agent_invite" | "agent_link" (the last is PR AG2). */
  onboarding_source: string;
  last_activity_at: Date;
  created_at: Date;
  updated_at: Date;
}

export type VehicleStatus = "draft" | "pending" | "review" | "action" | "rejected" | "live" | "paused";
export type VerificationBadgeState = "none" | "pending" | "active";

export interface VehicleRow {
  id: string;
  merchant_id: string;
  type: string;
  make: string;
  model: string;
  year: string;
  registration: string;
  transmission: string;
  fuel: string;
  colour: string | null;
  /** Truck sub-type, only when `type = 'truck'` (20261110090000). */
  truck_type: string | null;
  /** Kilograms, only when `type = 'truck'`. */
  payload_kg: number | null;
  /** Machine sub-type, only when `type = 'machinery'` (20261126090000). */
  machine_type: string | null;
  /** "plate" | "serial" - what `registration` holds; serial is machinery only. */
  registration_kind: string;
  county: string | null;
  pickup_address: string | null;
  daily_rate_amount: number;
  daily_rate_currency: string;
  /** "list" | "net" - which price view the merchant used (see 20260904090000). Display only. */
  rate_mode: string;
  /** "day" | "hour" | "trip" | "km" | "tonne" - which rate below governs pricing (2026-09-23; km/tonne PR T3). */
  hiring_unit: string;
  hourly_rate_amount: number | null;
  hourly_rate_currency: string | null;
  trip_rate_amount: number | null;
  trip_rate_currency: string | null;
  /** Trucks only (PR T3): per-km / per-tonne guide rates - such a listing is always quoted. */
  km_rate_amount: number | null;
  km_rate_currency: string | null;
  tonne_rate_amount: number | null;
  tonne_rate_currency: string | null;
  /** "I don't move for less than KES X" (PR T3). */
  minimum_charge_amount: number | null;
  minimum_charge_currency: string | null;
  /** "Always quote me first" on a day/trip listing (PR T3). */
  quote_required: boolean;
  insurance_expiry: string | null;
  status: VehicleStatus;
  listing_ref: string | null;
  seats: number;
  minimum_hire_days: number;
  chauffeured: boolean;
  submitted_at: Date | null;
  verification_badge: VerificationBadgeState;
  verification_badge_expires_at: Date | null;
  reviewer_note: string | null;
  reviewer_note_meta: string | null;
  reviewer_note_resolved: boolean;
  /** The admin (admin_users.id) this review case is assigned to, or null (PR 2). */
  review_assignee: string | null;
  created_at: Date;
  updated_at: Date;
}

export type DocumentKind =
  | "national_id"
  | "kra_pin"
  | "certificate_of_incorporation"
  | "company_kra_pin"
  | "cr12"
  | "logbook"
  | "comprehensive_insurance"
  | "tracker_certificate"
  | "vehicle_photo"
  | "handover_photo"
  // Renter documents (customer-portal slice). A row with one of these
  // kinds has `user_id` set and `merchant_id` null.
  | "driving_licence";

export type DocumentReviewState = "ok" | "pending" | "expiring" | "rejected";

export interface DocumentRow {
  id: string;
  /** Set for merchant/vehicle documents; null for renter documents (see `user_id`). */
  merchant_id: string | null;
  /** Set for renter documents; null for merchant/vehicle documents. Exactly one of the two is set. */
  user_id: string | null;
  vehicle_id: string | null;
  /** Set for a driver's licence / ID / KRA PIN (20261018090000). */
  driver_id: string | null;
  /** A pickup-condition photo's booking (`handover_photo`); null on every other kind. */
  booking_id: string | null;
  kind: DocumentKind;
  storage_key: string;
  original_name: string;
  size_bytes: number;
  content_type: string;
  review_state: DocumentReviewState;
  expires_at: string | null;
  /** Set by an admin's Accept/Reject (PR 2). The note is what a rejection quotes to the merchant. */
  review_note: string | null;
  reviewed_by: string | null;
  reviewed_at: Date | null;
  /** The sales agent who uploaded it during an assist session (PR AG3); null when the owner did. */
  uploaded_by_admin_id: string | null;
  created_at: Date;
  updated_at: Date;
}

export type DriverStatus = VehicleStatus;

/** A driver a merchant lists for hire (20261018090000, docs/plans/drivers.md). */
export interface DriverRow {
  id: string;
  merchant_id: string;
  full_name: string;
  phone: string;
  national_id: string;
  kra_pin: string;
  licence_number: string;
  /** `date` column - node-pg returns it as a JS Date at local midnight. */
  licence_expiry: Date | string;
  county: string;
  is_account_holder: boolean;
  daily_rate_amount: number | null;
  daily_rate_currency: string | null;
  hourly_rate_amount: number | null;
  hourly_rate_currency: string | null;
  trip_rate_amount: number | null;
  trip_rate_currency: string | null;
  status: DriverStatus;
  reviewer_note: string | null;
  review_assignee: string | null;
  submitted_at: Date | null;
  decided_at: Date | null;
  /** One optional photo (DR2) - a picture, not a document; all three set or all null. */
  photo_id: string | null;
  photo_storage_key: string | null;
  photo_content_type: string | null;
  created_at: Date;
  updated_at: Date;
}

export type EventTone = "grey" | "blue" | "green" | "amber" | "red";
export type EventActorType = "merchant" | "reviewer" | "system";

export interface VehicleEventRow {
  id: string;
  vehicle_id: string;
  merchant_id: string;
  kind: string;
  tone: EventTone;
  label: string;
  body: string | null;
  actor_type: EventActorType;
  actor_name: string | null;
  occurred_at: Date;
  created_at: Date;
  updated_at: Date;
}

export interface ProfileChangeRequestRow {
  id: string;
  merchant_id: string;
  requested_by: string;
  status: "pending" | "approved" | "rejected";
  changes: Record<string, unknown>;
  reviewer_id: string | null;
  reviewer_note: string | null;
  decided_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export type ReminderTier = "24h" | "3d" | "30d";

export interface MerchantOnboardingReminderRow {
  id: string;
  merchant_id: string;
  tier: ReminderTier;
  sent_at: Date;
  created_at: Date;
  updated_at: Date;
}
