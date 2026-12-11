import { formatKes, type StatusTone } from "@cral/ui/v2";
import { DRIVER_DOC_ORDER, type Driver, type DriverDocKind, type DriverDocSlot, type DriverInput } from "./drivers-api.js";
import { vehicleStatus } from "./vehicle-view.js";
import type { VehicleStatus } from "./vehicles-api.js";

/**
 * The words of the merchant's Drivers (Phase 7 M4), kept pure so they are
 * tested. Rates are the API's shillings; never a commission percentage.
 * Status words are the Vehicles ones (`vehicleStatus`): same statuses.
 */

/** "KES 3,000 / day, KES 500 / hour" - only the rates that are set. */
export function driverRateWords(d: Pick<Driver, "rates">): string {
  const parts: string[] = [];
  if (d.rates.day) parts.push(`${formatKes(d.rates.day.amount)} / day`);
  if (d.rates.hour) parts.push(`${formatKes(d.rates.hour.amount)} / hour`);
  if (d.rates.trip) parts.push(`${formatKes(d.rates.trip.amount)} / trip`);
  return parts.length ? parts.join(", ") : "No rate yet";
}

const dayMonthYear = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Nairobi", day: "numeric", month: "short", year: "numeric" });

/** "Licence to 3 Mar 2028", or "Licence expired" from the API's own flag. */
export function licenceWords(d: Pick<Driver, "licence_expiry" | "licence_expired">): string {
  return d.licence_expired ? "Licence expired" : `Licence to ${dayMonthYear(d.licence_expiry)}`;
}

/** The account holder's ID and KRA PIN come from the account documents, never uploaded here. */
export function isFromAccount(kind: DriverDocKind, isAccountHolder: boolean): boolean {
  return isAccountHolder && kind !== "driving_licence";
}

/**
 * A driver's status as glyph + word. A live driver whose licence has run
 * out is hidden from hirers by the catalog, so never the verified tone.
 */
export function driverStatus(d: Pick<Driver, "status" | "licence_expired">): { tone: StatusTone; label: string } {
  if (d.status === "live" && d.licence_expired) return { tone: "rejected", label: "Not bookable - licence expired" };
  return vehicleStatus(d.status);
}

/** The line under a driver document: the reviewer's reason, where it comes from, its expiry, or its file. */
export function driverDocLine(kind: DriverDocKind, slot: DriverDocSlot | null, isAccountHolder: boolean): string {
  if (slot?.review_state === "rejected") return slot.review_note ? `Sent back: ${slot.review_note}` : "Sent back by the reviewer";
  if (isFromAccount(kind, isAccountHolder)) return slot ? "From your account documents" : "Add it under Settings - My profile";
  if (!slot) return "Not uploaded yet";
  if (slot.expires_at) return `${slot.review_state === "expiring" ? "Runs out" : "Valid to"} ${dayMonthYear(slot.expires_at)}`;
  return slot.original_name;
}

/** Identity details change only on a draft or a driver sent back or turned down. Mirrors the API's `EDITABLE_STATUSES`. */
export function canEditIdentity(status: VehicleStatus): boolean {
  return status === "draft" || status === "action" || status === "rejected";
}

/** Upload or replace: not an account document; any while editable, else only one that needs it. */
export function canUploadDriverDoc(kind: DriverDocKind, slot: DriverDocSlot | null, d: Pick<Driver, "status" | "is_account_holder">): boolean {
  if (isFromAccount(kind, d.is_account_holder)) return false;
  const state = slot?.review_state ?? "missing";
  return canEditIdentity(d.status) || state === "missing" || state === "rejected" || state === "expiring";
}

const DOC_WORD: Record<DriverDocKind, string> = { driving_licence: "driving licence", national_id: "national ID", kra_pin: "KRA PIN certificate" };

/**
 * What still stops a draft driver from going for review: the API's checks,
 * in words. A document missing or sent back is named; the account holder's
 * ID and KRA PIN point to Settings, where they are fixed.
 */
export function driverSubmitBlockers(d: Pick<Driver, "status" | "rates" | "licence_expired" | "documents" | "is_account_holder">): string[] {
  if (d.status !== "draft") return [];
  const out: string[] = [];
  if (!d.rates.day && !d.rates.hour && !d.rates.trip) out.push("a rate per day, hour or trip");
  if (d.licence_expired) out.push("a licence that is in date");
  for (const kind of DRIVER_DOC_ORDER) {
    const slot = d.documents[kind];
    if (slot && slot.review_state !== "rejected") continue;
    out.push(isFromAccount(kind, d.is_account_holder) ? `your ${DOC_WORD[kind]} under Settings - My profile` : `the ${DOC_WORD[kind]}`);
  }
  return out;
}

/** What an edit sends: everything while editable, only county and rates once a reviewer has the identity details. */
export function driverEditBody<T extends { county: string; daily_rate: string; hourly_rate: string; trip_rate: string }>(
  form: T,
  status: Driver["status"],
): T | Pick<T, "county" | "daily_rate" | "hourly_rate" | "trip_rate"> {
  if (canEditIdentity(status)) return form;
  return { county: form.county, daily_rate: form.daily_rate, hourly_rate: form.hourly_rate, trip_rate: form.trip_rate };
}

/** "Today" as a date input's `min` (YYYY-MM-DD, local time). */
export function todayIso(now = new Date()): string {
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

// ---------------------------------------------------------------- the driver form (moved unchanged from components/driver/DriverFields.tsx, Phase 7 M10a2)

export type DriverFormValue = Required<Omit<DriverInput, "is_account_holder">>;

export const EMPTY_DRIVER: DriverFormValue = {
  full_name: "",
  phone: "",
  national_id: "",
  kra_pin: "",
  licence_number: "",
  licence_expiry: "",
  county: "",
  daily_rate: "",
  hourly_rate: "",
  trip_rate: "",
};

export function driverFormMissing(v: DriverFormValue): boolean {
  return (
    !v.full_name.trim() ||
    !v.phone.trim() ||
    !v.national_id.trim() ||
    !v.kra_pin.trim() ||
    !v.licence_number.trim() ||
    !v.licence_expiry ||
    !v.county ||
    !(v.daily_rate.trim() || v.hourly_rate.trim() || v.trip_rate.trim())
  );
}

/** A driver's rate as typed: digits only (was inline in DriverFields). */
export function driverRateText(raw: string): string {
  return raw.replace(/\D/g, "");
}
