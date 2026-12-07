import { formatKes, type StatusTone } from "@cral/ui/v2";
import { formatPayload, machineTypeLabel, truckTypeLabel, vehicleTypeLabel } from "./vehicle-categories.js";
import { listingRate, type VehicleStatus, type VehicleSummary } from "./vehicles-api.js";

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
