import { formatKes } from "@cral/ui/v2";
import type { DriverCase, DriverCaseDocument, DriverStatus } from "./drivers-api.js";
import type { OutletCase, OutletStatus, setOutletCheck } from "./outlets-api.js";
import type { RenterDocument } from "./renters-api.js";
import { PHOTO_MINIMUM } from "./review-view.js";

/**
 * The driver, outlet and renter review pages' rules (Phase 7 O2c), pure so
 * they are tested without a DOM. Each one is v1's rule moved here as it
 * was; the API still decides (a 422 explains anything the page missed).
 * No API call lives here.
 */

// ---------------------------------------------------------------------
// Shared: one document line (drivers and renters)
// ---------------------------------------------------------------------

type DocLine = Pick<DriverCaseDocument, "state" | "review_note"> & { from_account?: boolean };

/** The line under a document's name. v1's words, without capitals. */
export function docLineWords(doc: DocLine): string {
  const accepted = doc.state === "ok";
  if (doc.from_account) {
    return accepted
      ? "The account's own document - accepted on the merchant file"
      : "The account's own document - decide it on the merchant file";
  }
  if (doc.state === "rejected" && doc.review_note) return doc.review_note;
  if (doc.state === "missing") return "Not uploaded";
  if (accepted) return "Accepted";
  if (doc.state === "rejected") return "Sent back";
  if (doc.state === "expiring") return "Expiring soon";
  return "Not yet reviewed";
}

/** The tone of a document line: word and icon, never colour alone. */
export function docLineTone(state: DocLine["state"]): "verified" | "rejected" | "pending" | "neutral" {
  if (state === "ok") return "verified";
  if (state === "rejected") return "rejected";
  if (state === "missing") return "neutral";
  return "pending";
}

/**
 * Accept and Reject on a document line: off for a document that isn't
 * uploaded (v1), and off while the page is locked (offline, or any action
 * on its way). Open scan stays on whenever there is a file.
 */
export function docDecisionOff({ locked, state }: { locked: boolean; state: DocLine["state"] }): boolean {
  return locked || state === "missing";
}

// ---------------------------------------------------------------------
// Drivers
// ---------------------------------------------------------------------

/**
 * What still stands between a driver and Approve. v1's rule: every
 * document accepted, the merchant's account approved, the licence in date.
 * The API checks the same three (`decideDriver`).
 */
export function driverApproveBlockers(d: Pick<DriverCase, "documents" | "merchant" | "licence_expired">): string[] {
  const out: string[] = [];
  const left = d.documents.filter((x) => x.state !== "ok").length;
  if (left > 0) out.push(`${left} document${left === 1 ? "" : "s"} to accept`);
  if (!d.merchant.approved) out.push("the account approved");
  if (d.licence_expired) out.push("a licence in date");
  return out;
}

/** A driver is decided on until approved (v1 hid the decision panel only when live). */
export function driverDecisionsOpen(status: DriverStatus): boolean {
  return status !== "live";
}

/** "KES 3,500 a day, KES 600 an hour" - v1's rate line without the middle dot. */
export function driverRateWords(rates: DriverCase["rates"]): string {
  const parts = [
    rates.day && `${formatKes(rates.day.amount)} a day`,
    rates.hour && `${formatKes(rates.hour.amount)} an hour`,
    rates.trip && `${formatKes(rates.trip.amount)} a trip`,
  ].filter(Boolean);
  return parts.length ? parts.join(", ") : "No rate set";
}

/** The licence expiry, with v1's "expired" warning in words. */
export function licenceWords(expiry: string, expired: boolean): string {
  return expired ? `${expiry}, expired` : expiry;
}

// ---------------------------------------------------------------------
// Outlets
// ---------------------------------------------------------------------

const OUTLET_DECIDABLE: OutletStatus[] = ["pending", "review"];

/** Decisions, checks and Assign only while the outlet is in review (v1's `DECIDABLE`). */
export function outletDecisionsOpen(status: OutletStatus): boolean {
  return OUTLET_DECIDABLE.includes(status);
}

/**
 * What still stands between an outlet and Approve, in v1's order and
 * words: checks to answer, flags, the account, photos. Empty means
 * Approve is on offer. The API checks the same (`decideOutlet`).
 */
export function outletApproveBlockers(o: Pick<OutletCase, "checklist" | "merchant" | "photos">): string[] {
  const cl = o.checklist;
  const min = PHOTO_MINIMUM.outlet;
  return [
    !cl.complete && `${cl.outstanding} ${cl.outstanding === 1 ? "check" : "checks"} to answer`,
    cl.flagged > 0 && `${cl.flagged} flagged`,
    !o.merchant.approved && "account not approved",
    o.photos.length < min && `fewer than ${min} photos`,
  ].filter((x): x is string => !!x);
}

/** Request changes and Reject need every check answered (v1, and the API's `checklist_incomplete`). */
export function outletCanSendBack(o: Pick<OutletCase, "checklist">): boolean {
  return o.checklist.complete;
}

/** Today in Nairobi, `YYYY-MM-DD` (v1's sum: UTC plus three hours). The API refuses a later date. */
export function nairobiToday(now: number = Date.now()): string {
  return new Date(now + 3 * 3600_000).toISOString().slice(0, 10);
}

/** "5 Dec 2026" for a `YYYY-MM-DD` day (a calendar day, so no zone shift). */
export function dayWords(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

type VisitBody = Parameters<typeof setOutletCheck>[1];

/**
 * The visit record's three answers, built exactly as v1 sent them:
 * a pass carries the date and who went (the note or null); a flag carries
 * its note and clears any recorded visit on the server; Undo sends only
 * the item and `pending`.
 */
export const visitBody = {
  pass: (itemId: string, on: string, by: string, note: string): VisitBody => ({
    item_id: itemId,
    result: "pass",
    visited_on: on,
    visited_by: by.trim(),
    note: note.trim() || null,
  }),
  flag: (itemId: string, note: string): VisitBody => ({ item_id: itemId, result: "flag", note: note.trim() }),
  undo: (itemId: string): VisitBody => ({ item_id: itemId, result: "pending" }),
};

/** Record visit needs a date and who went; a flag needs its note (v1). */
export function visitCanRecord({ on, by }: { on: string; by: string }): boolean {
  return !!on && by.trim().length > 0;
}
export function visitCanFlag(note: string): boolean {
  return note.trim().length > 0;
}

/** "Visited 5 Dec 2026 by Jane Wanjiru" - only from a recorded visit. */
export function visitedLine(visit: NonNullable<OutletCase["visit"]>): string {
  return `Visited ${dayWords(visit.visited_on)} by ${visit.visited_by}`;
}

/** A checklist answer from the shared row, sent as v1 sent it (`note` or null). */
export function outletCheckBody(itemId: string, result: VisitBody["result"], note?: string): VisitBody {
  return { item_id: itemId, result, note: note ?? null };
}

// ---------------------------------------------------------------------
// Renters
// ---------------------------------------------------------------------

/** The renter's badge, from the API's `verified` only. */
export function renterBadge(verified: boolean): { tone: "verified" | "pending"; label: string } {
  return verified ? { tone: "verified", label: "Verified" } : { tone: "pending", label: "Not verified" };
}

/** A renter's document line: v1's words, plus the licence expiry when there is one. */
export function renterDocWords(doc: Pick<RenterDocument, "state" | "review_note" | "expires_at">): string {
  const base = docLineWords(doc);
  return doc.expires_at ? `${base}. Expires ${dayWords(doc.expires_at)}` : base;
}

// ---------------------------------------------------------------------
// After a decision
// ---------------------------------------------------------------------

/** The dock's words once a driver or outlet is decided. */
export function decidedWords(status: DriverStatus | OutletStatus, name: string, merchant: string): string | null {
  switch (status) {
    case "live":
      return `${name} is approved.`;
    case "action":
      return `Changes sent - waiting on ${merchant}.`;
    case "rejected":
      return `${name} was rejected.`;
    case "paused":
      return `${name} is paused.`;
    default:
      return null;
  }
}
