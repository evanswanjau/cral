import { netFromGross } from "@cral/types";
import { formatKes, type StatusTone } from "@cral/ui/v2";
import { formatPayload, machineTypeLabel, truckTypeLabel, vehicleTypeLabel } from "./vehicle-categories.js";
import { isPlaceholderRegistration, listingRate, type VehicleDetail, type VehicleStatus, type VehicleSummary } from "./vehicles-api.js";

/**
 * The words of the merchant's Vehicles (Phase 7 M3a), kept pure so they
 * are tested. Rates are the API's shilling amounts; never a commission
 * percentage. "Verified" comes only from the API's `verification_badge`.
 */

const STATUS: Record<VehicleStatus, { tone: StatusTone; label: string }> = {
  draft: { tone: "pending", label: "Draft" },
  pending: { tone: "pending", label: "Waiting for review" },
  // Set when an admin claims the listing: CRAL is looking at it.
  review: { tone: "review", label: "In review" },
  action: { tone: "rejected", label: "Sent back" },
  rejected: { tone: "rejected", label: "Turned down" },
  live: { tone: "verified", label: "Live" },
  // Hirers can't see it, so never the verified tone.
  paused: { tone: "pending", label: "Paused" },
};

/** A listing's status as glyph + word. */
export function vehicleStatus(status: VehicleStatus): { tone: StatusTone; label: string } {
  return STATUS[status];
}

/**
 * The listing's rate in shillings per unit. Per-km and per-tonne rates are
 * guide rates on a quoted listing, so they say so; "Quote first" when the
 * merchant always quotes.
 */
export function rateWords(v: Pick<VehicleSummary, "hiring_unit" | "daily_rate" | "hourly_rate" | "trip_rate" | "km_rate" | "tonne_rate" | "quote_required">): string {
  const { rate, per } = listingRate(v);
  const guide = per === "km" || per === "tonne";
  if (!rate) return v.quote_required ? "Quote first" : "No rate yet";
  const price = `${formatKes(rate.amount)} / ${per}${guide ? " guide" : ""}`;
  return v.quote_required ? `${price} - quote first` : price;
}

/** "2 of 3 documents", plus "needs attention" when one is missing or sent back. Every listing needs three. */
export function docsWords(v: Pick<VehicleSummary, "doc_count" | "doc_has_issue">): string {
  return `${v.doc_count} of 3 documents${v.doc_has_issue ? " - needs attention" : ""}`;
}

/** The plate, or "Serial X" for a machine without one. */
export function plateWords(v: Pick<VehicleSummary, "registration" | "registration_kind">): string {
  return v.registration_kind === "serial" ? `Serial ${v.registration}` : v.registration;
}

/** Type, year, then seats for a car, payload for a truck, the machine type, and the county. */
export function vehicleMeta(v: Pick<VehicleSummary, "type" | "year" | "seats" | "truck_type" | "payload_kg" | "machine_type" | "county">): string {
  const isTruck = v.type === "truck" || !!v.truck_type;
  const isMachine = v.type === "machinery" || !!v.machine_type;
  const parts = [
    v.machine_type ? machineTypeLabel(v.machine_type) : v.truck_type ? truckTypeLabel(v.truck_type) : vehicleTypeLabel(v.type),
    v.year,
    isTruck ? (v.payload_kg ? formatPayload(v.payload_kg) : null) : isMachine ? null : `${v.seats} seats`,
    v.county,
  ];
  return parts.filter(Boolean).join(" - ");
}

// ---------------------------------------------------------------- the vehicle page (Phase 7 M3b)

/** Identity fields can change on a draft or a listing sent back or turned down. Mirrors the API's `EDITABLE_DETAIL_STATUSES`. */
export function canEditDetails(status: VehicleStatus): boolean {
  return status === "draft" || status === "action" || status === "rejected";
}

/** A listing waiting for its first review is locked until a reviewer has looked. */
export function isPriceLocked(status: VehicleStatus): boolean {
  return status === "pending";
}

/** Only a listing sent back or turned down has anything to discuss with the reviewer. */
export function canMessageReviewer(status: VehicleStatus): boolean {
  return status === "action" || status === "rejected";
}

/** Pause and resume, and the paid badge, are for an approved listing only. */
export function isApproved(status: VehicleStatus): boolean {
  return status === "live" || status === "paused";
}

export type DocState = "ok" | "pending" | "expiring" | "rejected" | "missing";

const DOC_WORD: Record<DocState, { tone: StatusTone; label: string }> = {
  ok: { tone: "verified", label: "Accepted" },
  pending: { tone: "pending", label: "Waiting for review" },
  expiring: { tone: "pending", label: "Expiring" },
  rejected: { tone: "rejected", label: "Sent back" },
  missing: { tone: "pending", label: "Needed" },
};

/** A document's state as glyph + word. */
export function docStatus(state: DocState): { tone: StatusTone; label: string } {
  return DOC_WORD[state];
}

const dayMonthYear = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Nairobi", day: "numeric", month: "short", year: "numeric" });

/** The line under a document: its expiry, the reviewer's reason, or that it's missing. */
export function docLine(info: { review_state: DocState; expires_at: string | null; review_note: string | null } | null, fallback: string): string {
  if (!info) return "Not uploaded yet";
  if (info.review_state === "rejected") return info.review_note ? `Sent back: ${info.review_note}` : "Sent back by the reviewer";
  if (info.expires_at) return `${info.review_state === "expiring" ? "Runs out" : "Valid to"} ${dayMonthYear(info.expires_at)}`;
  return fallback;
}

/** What still stops a draft from going for review, in words: the API's submit checks (truck and machine details included). */
export function submitBlockers(
  v: Pick<VehicleDetail, "type" | "registration" | "daily_rate" | "doc_count" | "doc_has_issue" | "documents" | "photos" | "truck_type" | "payload_kg" | "machine_type">,
): string[] {
  const out: string[] = [];
  if (isPlaceholderRegistration(v.registration)) out.push("its registration");
  if (v.type === "truck" && (!v.truck_type || !v.payload_kg)) out.push("the truck type and payload");
  if (v.type === "machinery" && !v.machine_type) out.push("the machine type");
  // The API needs a daily rate on every listing, whatever the unit.
  if (!v.daily_rate) out.push("a daily rate");
  if (v.doc_count < 3 || v.doc_has_issue) out.push("all three documents");
  else if (!v.documents.comprehensive_insurance?.expires_at) out.push("the insurance expiry date");
  if (v.photos.length < 3) out.push("at least three photos");
  return out;
}

/** The API keeps up to eight photos a vehicle; three are needed to submit. */
export const MAX_PHOTOS = 8;

/**
 * What the merchant keeps per day or per trip at the listed rate, from
 * `netFromGross` (it replaced a hard-coded copy of the rate). Shillings
 * only. Null when there is no fixed take-home: per km, per tonne and per
 * hour, or a listing that always quotes first.
 */
export function keepPer(v: Pick<VehicleDetail, "hiring_unit" | "daily_rate" | "trip_rate" | "quote_required">): { label: string; cents: number } | null {
  if (v.quote_required) return null;
  const rate = v.hiring_unit === "trip" ? v.trip_rate : v.hiring_unit === "day" ? v.daily_rate : null;
  if (!rate) return null;
  return { label: `You keep per ${v.hiring_unit}`, cents: netFromGross(rate.amount) };
}

/** The price card's rows for the listing's own unit. Shilling amounts only. */
export function priceRows(
  v: Pick<VehicleDetail, "hiring_unit" | "daily_rate" | "hourly_rate" | "trip_rate" | "km_rate" | "tonne_rate" | "minimum_charge" | "minimum_hire_days" | "quote_required" | "chauffeured">,
): [string, string][] {
  const { rate, per } = listingRate(v);
  const guide = per === "km" || per === "tonne";
  const rows: [string, string][] = [[guide ? `Guide rate per ${per}` : `Rate per ${per}`, rate ? formatKes(rate.amount) : "Not set"]];
  if (per === "day") rows.push(["Minimum hire", `${v.minimum_hire_days} ${v.minimum_hire_days === 1 ? "day" : "days"}`]);
  if (guide && v.minimum_charge) rows.push(["Minimum charge", formatKes(v.minimum_charge.amount)]);
  if (guide || v.quote_required) rows.push(["Booking", "You quote each request"]);
  rows.push(["Driver", v.chauffeured ? "Included" : "Self-drive"]);
  const keep = keepPer(v);
  if (keep) rows.push([keep.label, formatKes(keep.cents)]);
  return rows;
}

/**
 * The verified badge card. Only what the API backs: "Verified" from
 * `verification_badge === "active"` with its expiry date; a pending
 * request as on record. Requesting it records intent only (no payment,
 * no Ops queue yet), so the page offers no request: null when there is
 * no badge and no request.
 */
export function badgeCard(v: Pick<VehicleDetail, "verification_badge" | "verification_badge_expires_at">): { title: string; body: string } | null {
  if (v.verification_badge === "active") {
    const until = v.verification_badge_expires_at ? new Date(v.verification_badge_expires_at).toLocaleDateString("en-GB", { timeZone: "Africa/Nairobi", day: "numeric", month: "short", year: "numeric" }) : null;
    return { title: "Verified", body: until ? `The badge shows on your listing until ${until}.` : "The badge shows on your listing." };
  }
  if (v.verification_badge === "pending") {
    return { title: "Badge requested", body: "The verified badge isn't open yet. Your request is on record and nothing has been charged." };
  }
  return null;
}
