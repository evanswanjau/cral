import { formatKes } from "@cral/ui/v2";
import type { DriverCase, DriverCaseDocument, DriverStatus } from "./drivers-api.js";
import type { OutletCase, OutletStatus, setOutletCheck } from "./outlets-api.js";
import type { PartsCase, PartsReport, ProductStatus, setPartsCheck } from "./parts-api.js";
import { PRODUCT_STATUS_VIEW, SALE_STATUS_VIEW, type StatusView } from "./queue-view.js";
import type { RenterDocument } from "./renters-api.js";
import type { AdminInvoice, InvoiceFilter, InvoiceStatus, MoneyCount } from "./sale-fees-api.js";
import type { SaleCase, SaleStatus, setSaleCheck } from "./sales-api.js";
import type { AdminRole } from "./auth-api.js";
import { PHOTO_MINIMUM, canWaive } from "./review-view.js";

/**
 * The driver, outlet, renter (Phase 7 O2c), parts (O2c2) and car sales
 * (O2d, O2d2) review pages' rules, pure so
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

// ---------------------------------------------------------------------
// Parts (O2c2)
// ---------------------------------------------------------------------

const PART_DECIDABLE: ProductStatus[] = ["pending", "review"];
const PART_REMOVABLE: ProductStatus[] = ["pending", "review", "action", "rejected", "live", "paused"];

/**
 * A seller's first products are checked by a reviewer; after this many
 * approvals their products go on sale at once. The API's own
 * `PARTS_TRUST_THRESHOLD` (pinned by the parity test).
 */
export const PARTS_TRUST_THRESHOLD = 20;

/** Decisions, checks and Assign only while the product is in review (v1's `DECIDABLE`, the API's too). */
export function partDecisionsOpen(status: ProductStatus): boolean {
  return PART_DECIDABLE.includes(status);
}

/** Take down is on offer until the product is taken down (v1's `REMOVABLE`, the API's too). */
export function partCanTakeDown(status: ProductStatus): boolean {
  return PART_REMOVABLE.includes(status);
}

/**
 * What still stands between a product and Approve, in v1's order and
 * words: checks to answer, flags, the account, the seller's pause, a
 * photo. Empty means Approve is on offer. The API checks the same
 * (`decidePartsCase`).
 */
export function partApproveBlockers(p: Pick<PartsCase, "checklist" | "merchant" | "photos">): string[] {
  const cl = p.checklist;
  return [
    !cl.complete && `${cl.outstanding} ${cl.outstanding === 1 ? "check" : "checks"} to answer`,
    cl.flagged > 0 && `${cl.flagged} flagged`,
    !p.merchant.approved && "account not approved",
    p.merchant.parts_paused && "seller's parts are paused",
    p.photos.length < PHOTO_MINIMUM.part && "no photo",
  ].filter((x): x is string => !!x);
}

/** Request changes and Reject need every check answered (v1, and the API's `checklist_incomplete`). */
export function partCanSendBack(p: Pick<PartsCase, "checklist">): boolean {
  return p.checklist.complete;
}

/** A checklist answer from the shared row, sent as v1 sent it (`note` or null). */
export function partCheckBody(itemId: string, result: Parameters<typeof setPartsCheck>[1]["result"], note?: string): Parameters<typeof setPartsCheck>[1] {
  return { item_id: itemId, result, note: note ?? null };
}

/** The product's status chip; "Paused by CRAL" only from the API's `ops_paused`. */
export function partStatusView(p: Pick<PartsCase, "status" | "ops_paused">): StatusView {
  const view = PRODUCT_STATUS_VIEW[p.status];
  return p.ops_paused ? { ...view, label: `${view.label} by CRAL` } : view;
}

/** "Brakes / Brake pads", or "No category" (v1, with a plain slash). */
export function partCategoryWords(category: PartsCase["category"]): string {
  if (!category) return "No category";
  return [category.parent_name, category.name].filter(Boolean).join(" / ");
}

/** What the seller says it fits: v1's words, one fitment per entry. */
export function partFitments(p: Pick<PartsCase, "universal_fit" | "fitments">): string[] {
  if (p.universal_fit) return ["Any car (universal)"];
  return p.fitments.map((f) => `${f.make} ${f.model} ${f.year_from}-${f.year_to}${f.engine ? ` (${f.engine})` : ""}`);
}

/** "7 of 20 approved so far", from the API's count; "Past the first 20" once trusted. */
export function partTrustWords(approved: number): string {
  if (approved >= PARTS_TRUST_THRESHOLD) return `Past the first ${PARTS_TRUST_THRESHOLD}`;
  return `${approved} of ${PARTS_TRUST_THRESHOLD} approved so far`;
}

/**
 * The approve sheet's lines about the seller's first 20. Only a
 * product's first approval counts (`first_approved_at`), and the case
 * doesn't carry it: `live_at` isn't a stand-in, since a trusted seller's
 * product goes live on submit without an approval. So the words stay
 * neutral. At 19 the sheet says what the 20th changes: the API lists a
 * seller's new products at once from 20 approvals
 * (`parts-products/service.ts`, `parts_approved_products >= PARTS_TRUST_THRESHOLD`).
 */
export function partTrustPoints(seller: string, approved: number): string[] {
  const out = [`${seller}: ${partTrustWords(approved)}. Only a product's first approval counts toward ${PARTS_TRUST_THRESHOLD}.`];
  if (approved === PARTS_TRUST_THRESHOLD - 1) {
    out.push(`If this is its first approval, it makes ${PARTS_TRUST_THRESHOLD}. At ${PARTS_TRUST_THRESHOLD}, this seller's new products go live without review.`);
  }
  return out;
}

/** The seller's pause in words, from the API's own record. */
export function partPausedWords(paused: NonNullable<PartsCase["merchant"]["parts_paused"]>): string {
  return `This seller's parts are paused${paused.by ? ` by ${paused.by}` : ""}${paused.note ? `: ${paused.note}` : "."}`;
}

/** The dock's words once a product is decided. */
export function partDecidedWords(status: ProductStatus, title: string, seller: string): string | null {
  switch (status) {
    case "live":
      return `${title} is on sale.`;
    case "action":
      return `Changes sent - waiting on ${seller}.`;
    case "rejected":
      return `${title} was rejected.`;
    case "paused":
      return `${title} is paused.`;
    case "removed":
      return `${title} was taken down.`;
    default:
      return null;
  }
}

// Reports ---------------------------------------------------------------

export type ReportAction = "dismiss" | "take_down";

/** Take down on a report only while its product is still up (v1). */
export function reportCanTakeDown(productStatus: ProductStatus): boolean {
  return productStatus !== "removed";
}

/** The seller reads a take-down note, so it is required; a dismiss note is internal and optional (v1). */
export function reportNoteRequired(action: ReportAction): boolean {
  return action === "take_down";
}

/**
 * The arguments v1 passed to `resolvePartsReport` and `resolveSaleReport`:
 * the note only when there are words.
 */
export function reportArgs<A extends string>(action: A, note: string): { action: A; note?: string } {
  const text = note.trim();
  return text ? { action, note: text } : { action };
}

/** "Dismissed by Jane: duplicate" for a handled report, parts or sales (v1's words). */
export function reportHandledWords(r: Pick<PartsReport, "status" | "handled_by_name" | "handled_note">): string {
  return `${r.status === "dismissed" ? "Dismissed" : "Acted on"}${r.handled_by_name ? ` by ${r.handled_by_name}` : ""}${r.handled_note ? `: ${r.handled_note}` : ""}`;
}

// Reviews ---------------------------------------------------------------

/** Remove needs a reason of three characters or more (v1, and the API's `reason_required`). */
export function reviewCanRemove(note: string): boolean {
  return note.trim().length >= 3;
}

// Reports and reviews lists -----------------------------------------------

/**
 * The line over a reports or reviews list. Both read one page of up to
 * 100 (v1's call, unchanged; no "Show more" here), so past it the line
 * says how many are shown: of the API's `total` where it sends one
 * (reports), else "the first N" (reviews). v1 printed the total as if
 * every row were on screen.
 */
export function firstPageLine({
  shown,
  total,
  hasMore,
  noun,
  order,
}: {
  shown: number;
  total: number | null;
  hasMore: boolean;
  noun: { one: string; many: string };
  order: string;
}): string {
  const word = (n: number) => (n === 1 ? noun.one : noun.many);
  if (!hasMore) return `${shown} ${word(shown)}, ${order}`;
  if (total !== null && total > shown) return `Showing ${shown} of ${total} ${word(total)}, ${order}`;
  return `Showing the first ${shown} ${word(shown)}, ${order}`;
}

/** "4 of 5" for a review's stars, in words. */
export function ratingWords(rating: number): string {
  return `${rating} of 5`;
}

// ---------------------------------------------------------------------
// Car sales (O2d)
// ---------------------------------------------------------------------

const SALE_DECIDABLE: SaleStatus[] = ["pending", "review"];

/** Decisions, checks and Assign only while the listing is in review (v1's `DECIDABLE`, the API's too). */
export function saleDecisionsOpen(status: SaleStatus): boolean {
  return SALE_DECIDABLE.includes(status);
}

/** "2019 Toyota Fielder" (v1's title). */
export function saleTitle(l: Pick<SaleCase, "year" | "make" | "model">): string {
  return `${l.year} ${l.make} ${l.model}`;
}

/** v1's `label()`: an API word with its underscores as spaces and a capital first. */
export function enumWords(s: string): string {
  return s.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
}

/**
 * What still stands between a listing and Approve, in v1's order and
 * words: checks to answer, flags, the account, photos, the logbook. Empty
 * means Approve is on offer. The API checks the same (`decideSale`).
 */
export function saleApproveBlockers(l: Pick<SaleCase, "checklist" | "merchant" | "photos" | "logbook">): string[] {
  const cl = l.checklist;
  const min = PHOTO_MINIMUM.sale;
  return [
    !cl.complete && `${cl.outstanding} ${cl.outstanding === 1 ? "check" : "checks"} to answer`,
    cl.flagged > 0 && `${cl.flagged} flagged`,
    !l.merchant.approved && "account not approved",
    l.photos.length < min && `fewer than ${min} photos`,
    !l.logbook && "no logbook",
  ].filter((x): x is string => !!x);
}

/** Request changes and Reject need every check answered (v1, and the API's `checklist_incomplete`). */
export function saleCanSendBack(l: Pick<SaleCase, "checklist">): boolean {
  return l.checklist.complete;
}

/** A checklist answer from the shared row, sent as v1 sent it (`note` or null). */
export function saleCheckBody(itemId: string, result: Parameters<typeof setSaleCheck>[1]["result"], note?: string): Parameters<typeof setSaleCheck>[1] {
  return { item_id: itemId, result, note: note ?? null };
}

/** The asking price from the API's own amount, as v1 showed it: "KES 850,000 (negotiable)". */
export function saleAskingWords(l: Pick<SaleCase, "asking_price" | "negotiable">): string {
  return `${formatKes(l.asking_price.amount)}${l.negotiable ? " (negotiable)" : ""}`;
}

/** v1's words for the merchant's lender answer. */
export function saleFinancedWords(encumbered: boolean): string {
  return encumbered ? "Yes, a lender is on the logbook" : "No";
}

/**
 * The approve sheet's lines. It renders only while Approve is on offer,
 * so every blocker is already clear; the price is the API's own figure.
 */
export function saleApprovePoints(l: Pick<SaleCase, "asking_price" | "negotiable" | "photos" | "merchant">): string[] {
  return [
    `Every check passed, the logbook and ${l.photos.length} photos are on file, and the account is approved.`,
    `Buyers see it at ${saleAskingWords(l)}.`,
    `${l.merchant.name} is told it's live.`,
  ];
}

/** The listing's status chip (the lists' words), never the paid `boosted` tone. */
export function saleStatusView(status: SaleStatus): StatusView {
  return SALE_STATUS_VIEW[status];
}

/** The dock's words once a listing is out of review. */
export function saleDecidedWords(status: SaleStatus, title: string, merchant: string): string | null {
  switch (status) {
    case "live":
      return `${title} is live.`;
    case "action":
      return `Changes sent - waiting on ${merchant}.`;
    case "rejected":
      return `${title} was rejected.`;
    case "paused":
      return `${title} is paused.`;
    case "held":
      return `${title} is on hold.`;
    case "sold":
      return `${title} is sold.`;
    case "withdrawn":
      return `${title} was withdrawn.`;
    default:
      return null;
  }
}

// Sale reports ------------------------------------------------------------

export type SaleReportAction = "dismiss" | "pause" | "take_down";

/** Pause and take down only while the listing is live or paused (v1's `listingOpen`, the API's `OPEN`). */
export function saleReportCanAct(listingStatus: SaleStatus): boolean {
  return listingStatus === "live" || listingStatus === "paused";
}

/** The merchant reads a pause or take-down note, so it is required; a dismiss note is internal (v1, the API's `reason_required`). */
export function saleReportNoteRequired(action: SaleReportAction): boolean {
  return action !== "dismiss";
}

// ---------------------------------------------------------------------
// Dates in Nairobi, and list rows (O2d2)
// ---------------------------------------------------------------------

const NAIROBI_DAY = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Nairobi", day: "numeric", month: "short" });
const NAIROBI_DATE = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Nairobi", day: "numeric", month: "short", year: "numeric" });

/** "5 Dec" in Nairobi. */
export function nairobiDay(iso: string): string {
  return NAIROBI_DAY.format(new Date(iso));
}

const NAIROBI_DATE_TIME = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Africa/Nairobi",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

/** "11 Dec 2026, 14:30" in Nairobi. */
export function nairobiDateTime(iso: string): string {
  return NAIROBI_DATE_TIME.format(new Date(iso));
}

/** "5 Dec 2026" in Nairobi (v1's `day` on Money). */
export function nairobiDate(iso: string): string {
  return NAIROBI_DATE.format(new Date(iso));
}

/**
 * A row's open buttons: off while the page is locked, and off while a
 * form is open on another row, so opening a second one can't wipe a
 * typed note.
 */
export function rowActionsOff({ locked, openOn, id }: { locked: boolean; openOn: string | null; id: string }): boolean {
  return locked || (openOn !== null && openOn !== id);
}

// ---------------------------------------------------------------------
// Sales money (O2d2)
// ---------------------------------------------------------------------

/** An invoice's status in words with its tone. Never the paid `boosted` tone. */
export const INVOICE_STATUS_VIEW: Record<InvoiceStatus, StatusView> = {
  open: { tone: "pending", label: "Open" },
  overdue: { tone: "rejected", label: "Overdue" },
  paid: { tone: "verified", label: "Paid" },
  waived: { tone: "neutral", label: "Waived" },
};

export const INVOICE_KIND: Record<AdminInvoice["kind"], string> = {
  sale_fee: "Sale fee",
  listing_fee: "Listing fee",
  boost: "Boost",
};

/**
 * What the invoice is for, from the API's own `kind`. The list holds sale
 * fees, listing fees and boosts; v1 named none of them.
 */
export function invoiceKindWords(inv: Pick<AdminInvoice, "kind" | "boost_days">): string {
  if (inv.kind === "boost" && inv.boost_days) return `Boost, ${inv.boost_days} ${inv.boost_days === 1 ? "day" : "days"}`;
  return INVOICE_KIND[inv.kind];
}

/** "Sale fee, KES 25,000": the kind and the API's amount, never recomputed. */
export function invoiceTitle(inv: Pick<AdminInvoice, "kind" | "boost_days" | "amount">): string {
  return `${invoiceKindWords(inv)}, ${formatKes(inv.amount.amount)}`;
}

/**
 * Where an invoice stands, in v1's words. Only a sale fee goes overdue
 * (the API's rule); an unpaid listing fee or boost lapses at its due time
 * instead, so it says so rather than "Due".
 */
export function invoiceWhenWords(
  inv: Pick<AdminInvoice, "kind" | "status" | "due_at" | "paid_at" | "waived_at" | "waive_reason" | "created_at">,
): string {
  let when: string;
  if (inv.status === "paid") when = inv.paid_at ? `Paid ${nairobiDate(inv.paid_at)}` : "Paid";
  else if (inv.status === "waived")
    when = `Waived${inv.waived_at ? ` ${nairobiDate(inv.waived_at)}` : ""}${inv.waive_reason ? `: ${inv.waive_reason}` : ""}`;
  else if (inv.kind !== "sale_fee") when = `Lapses if unpaid by ${nairobiDateTime(inv.due_at)}`;
  else when = `Due ${nairobiDate(inv.due_at)}`;
  return `${when}, raised ${nairobiDate(inv.created_at)}`;
}

/** Open or overdue: still owed, so it can be waived (v1's `payable`, the API's `status = 'open'`). */
export function invoicePayable(status: InvoiceStatus): boolean {
  return status === "open" || status === "overdue";
}

/** Waive shows only to the owner, on an unpaid invoice. The API enforces `admin_super`; this only hides it. */
export function invoiceCanWaive(role: AdminRole | null | undefined, status: InvoiceStatus): boolean {
  return canWaive(role) && invoicePayable(status);
}

/** The reason the merchant reads: at least 3 characters (v1, the API's `WaiveInvoiceSchema`). */
export function waiveReasonOk(reason: string): boolean {
  return reason.trim().length >= 3;
}

/**
 * The four tiles over the list, each the API's own `summary` count and
 * total. "Open" says what the API counts in it: sale fees not yet due
 * and every unpaid listing fee and boost (those never go overdue).
 */
export const MONEY_TILES: Array<{ key: InvoiceStatus; label: string; what: string }> = [
  { key: "overdue", label: "Overdue", what: "Sale fees past due" },
  { key: "open", label: "Open", what: "Sale fees not yet due, and unpaid listing fees and boosts" },
  { key: "paid", label: "Paid", what: "Sale fees, listing fees and boosts paid" },
  { key: "waived", label: "Waived", what: "Sale fees, listing fees and boosts waived" },
];

/** A tile's figures: the API's count and total, formatted, never summed here. */
export function moneyTileFigures(m: MoneyCount): { total: string; count: string } {
  return { total: formatKes(m.total.amount), count: `${m.count} ${m.count === 1 ? "invoice" : "invoices"}` };
}

/** The total behind a filter: the API's own count for one status, none for "All" (the tiles don't add up to it). */
export function invoiceListTotal(filter: InvoiceFilter, summary: Record<InvoiceStatus, MoneyCount> | undefined): number | null {
  if (!summary || filter === "all") return null;
  return summary[filter].count;
}
