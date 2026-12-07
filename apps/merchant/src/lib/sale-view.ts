import { formatKes, type StatusTone } from "@cral/ui/v2";
import type { SaleStatus } from "../components/portal/status.js";
import { FULLY_EDITABLE, MIN_SALE_PHOTOS, OPEN_EDITABLE, type Money, type SaleFeeInvoice, type SaleFeePaymentState, type SaleFeeStatus, type SaleListing, type SaleListingInput } from "./sales-api.js";
import { vehicleStatus } from "./vehicle-view.js";

/**
 * The words of the merchant's Cars for sale (Phase 7 M5a), kept pure so
 * they are tested. Shilling amounts only, never a percentage.
 */

const EXTRA: Partial<Record<SaleStatus, { tone: StatusTone; label: string }>> = {
  live: { tone: "verified", label: "For sale" },
  sold: { tone: "verified", label: "Sold" },
  // v2 has no neutral tone: a closed listing reads in the quiet pending one, recorded in merchant-portal.md.
  withdrawn: { tone: "pending", label: "Withdrawn" },
  // A disputed sale, hidden from buyers until CRAL decides (CS3d).
  held: { tone: "review", label: "On hold" },
};

/** A listing's status as glyph + word: the Vehicles words, with the sale ones. */
export function saleStatus(status: SaleStatus): { tone: StatusTone; label: string } {
  return EXTRA[status] ?? vehicleStatus(status as Parameters<typeof vehicleStatus>[0]);
}

/** "Nairobi - 84,000 km". */
export function saleMeta(l: Pick<SaleListing, "county" | "mileage_km">): string {
  return `${l.county} - ${l.mileage_km.toLocaleString("en-KE")} km`;
}

/** "KES 1,250,000 - open to offers". */
export function priceWords(l: Pick<SaleListing, "asking_price" | "negotiable">): string {
  return `${formatKes(l.asking_price.amount)} - ${l.negotiable ? "open to offers" : "fixed price"}`;
}

/** The API's own listing fee: free only when it is null or 0; nothing while it isn't known yet. */
export function listingFeeWords(fee: Money | null | undefined): string {
  if (fee === undefined) return "";
  return fee && fee.amount > 0 ? `Listing a car costs ${formatKes(fee.amount)}.` : "Listing is free.";
}

/** What still stops a listing from being sent: the API's own checks, in words. */
export function saleSendBlockers(l: Pick<SaleListing, "photos" | "logbook">): string[] {
  const out: string[] = [];
  if (l.photos.length < MIN_SALE_PHOTOS) out.push(`at least ${MIN_SALE_PHOTOS} photos`);
  if (!l.logbook) out.push("the logbook");
  return out;
}

/** An overdue sale fee hides every car for sale from buyers and stops new listings. */
export function hasOverdueFee(invoices: Pick<SaleFeeInvoice, "status">[] | undefined): boolean {
  return !!invoices?.some((i) => i.status === "overdue");
}

/** Where a fee payment stands from one poll: paid, failed with a reason, or still waiting. */
export function pollOutcome(s: SaleFeePaymentState): { kind: "paid" } | { kind: "failed"; message: string } | { kind: "waiting" } {
  if (s.invoice.status === "paid" || s.payment?.status === "success") return { kind: "paid" };
  if (s.payment && s.payment.status !== "pending") return { kind: "failed", message: s.payment.failure_reason ?? "The M-Pesa payment didn't go through. Try again." };
  return { kind: "waiting" };
}

/** What a listing's page offers, by status. Mirrors the API's allowed moves. */
export interface SaleActions {
  send: "Send to CRAL" | "Send again" | null;
  edit: "Edit details" | "Edit price and description" | null;
  pause: "Pause listing" | "Put back on sale" | null;
  sold: boolean;
  deleteDraft: boolean;
  withdraw: boolean;
}

export function saleActions(status: SaleStatus): SaleActions {
  const full = FULLY_EDITABLE.includes(status);
  const open = OPEN_EDITABLE.includes(status);
  return {
    send: full ? (status === "draft" ? "Send to CRAL" : "Send again") : null,
    edit: full ? "Edit details" : open ? "Edit price and description" : null,
    pause: status === "live" ? "Pause listing" : status === "paused" ? "Put back on sale" : null,
    sold: open,
    deleteDraft: status === "draft",
    // The API withdraws from pending, review, action, rejected, live or paused.
    withdraw: ["pending", "review", "action", "rejected", "live", "paused"].includes(status),
  };
}

/** What an edit sends: everything while fully editable, else only what CRAL didn't check against the logbook. */
export function saleEditBody(input: SaleListingInput, status: SaleStatus): Partial<SaleListingInput> {
  if (FULLY_EDITABLE.includes(status)) return input;
  return { asking_price: input.asking_price, negotiable: input.negotiable, viewing_area: input.viewing_area, description: input.description };
}

const FEE: Record<SaleFeeStatus, { tone: StatusTone; label: string }> = {
  open: { tone: "pending", label: "To pay" },
  overdue: { tone: "rejected", label: "Overdue" },
  paid: { tone: "verified", label: "Paid" },
  waived: { tone: "review", label: "Waived" },
};

export function feeStatus(status: SaleFeeStatus): { tone: StatusTone; label: string } {
  return FEE[status];
}

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Nairobi", day: "numeric", month: "short", year: "numeric" });

/**
 * "Paid 3 Dec 2026", "Waived: reason", "Due 10 Dec 2026". A boost or a
 * listing fee never goes overdue: unpaid, it lapses after 24 hours.
 */
export function feeLine(inv: Pick<SaleFeeInvoice, "kind" | "status" | "paid_at" | "waive_reason" | "due_at">): string {
  if (inv.status === "paid" && inv.paid_at) return `Paid ${day(inv.paid_at)}`;
  if (inv.status === "waived") return `Waived${inv.waive_reason ? `: ${inv.waive_reason}` : ""}`;
  if (inv.kind !== "sale_fee" && inv.status === "open") return "Lapses if not paid within 24 hours";
  if (inv.status === "paid") return "Paid";
  return `Due ${day(inv.due_at)}`;
}

export const isPayable = (status: SaleFeeStatus) => status === "open" || status === "overdue";
