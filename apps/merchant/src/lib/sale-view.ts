import { formatKes, type StatusTone } from "@cral/ui/v2";
import type { SaleStatus } from "../components/portal/status.js";
import {
  FULLY_EDITABLE,
  MIN_SALE_PHOTOS,
  OPEN_EDITABLE,
  feeForAsking,
  fmtKes,
  type AccidentHistory,
  type BodyType,
  type ImportStatus,
  type ListingSale,
  type Money,
  type SaleFeeBands,
  type SaleFeeInvoice,
  type SaleFeePaymentState,
  type SaleFeeStatus,
  type SaleListing,
  type SaleListingInput,
  type SaleViewing,
} from "./sales-api.js";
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

// ---------------------------------------------------------------------
// The listing page's sections (Phase 7 M5b): boost, viewings, the sale.
// ---------------------------------------------------------------------

/**
 * One poll of a boost payment. Unlike a fee, a boost counts as paid only
 * once its invoice is: the boost row exists only after the settlement, so
 * the page waits for it. Fails on any finished payment that isn't a success.
 */
export function boostOutcome(s: SaleFeePaymentState): { kind: "paid" } | { kind: "failed"; message: string } | { kind: "waiting" } {
  if (s.invoice.status === "paid") return { kind: "paid" };
  if (s.payment && s.payment.status !== "pending" && s.payment.status !== "success") {
    return { kind: "failed", message: s.payment.failure_reason ?? "The M-Pesa payment didn't go through. Try again." };
  }
  return { kind: "waiting" };
}

const NAIROBI = "Africa/Nairobi";
/** The confirm sheet's starting time for each part of the day the buyer asked for. */
export const SLOT_HOUR = { morning: "10:00", afternoon: "14:00", evening: "17:00" } as const;

export const viewingDay = (key: string): string =>
  new Date(`${key}T12:00:00+03:00`).toLocaleDateString("en-KE", { timeZone: NAIROBI, weekday: "short", day: "numeric", month: "short" });
export const viewingWhen = (iso: string): string =>
  new Date(iso).toLocaleString("en-KE", { timeZone: NAIROBI, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
export const viewingDate = (iso: string): string =>
  new Date(iso).toLocaleDateString("en-KE", { timeZone: NAIROBI, weekday: "short", day: "numeric", month: "short" });

/**
 * A listing's viewings in the page's four groups: waiting for an answer,
 * confirmed, passed and not yet answered by the seller (only while a sale
 * can still be recorded, or the buyer says they bought it), and the rest.
 */
export function viewingGroups(rows: SaleViewing[], sellable: boolean) {
  const waiting = rows.filter((v) => v.status === "requested");
  const confirmed = rows.filter((v) => v.status === "confirmed");
  const toAnswer = rows.filter((v) => v.status === "done" && !v.seller_answer && (sellable || v.buyer_answer === "bought"));
  const past = rows.filter((v) => v.status !== "requested" && v.status !== "confirmed" && !toAnswer.includes(v));
  return { waiting, confirmed, toAnswer, past };
}

/** An earlier request in one line. */
export function pastLine(v: SaleViewing): string {
  switch (v.status) {
    case "declined":
      return `You declined${v.decline_reason ? `: ${v.decline_reason}` : "."}`;
    case "lapsed":
      return "Not answered within 7 days, so it closed.";
    case "done": {
      // "done" means the day passed, or the car was marked sold first: never "viewed".
      const seen = v.scheduled_at ? `Set for ${viewingWhen(v.scheduled_at)}.` : "Closed.";
      const said = v.seller_answer === "sold" ? " You said you sold it to them." : v.seller_answer === "available" ? " You said it's still available." : "";
      return seen + said;
    }
    case "cancelled":
      if (v.cancelled_by === "buyer") return "The buyer cancelled.";
      if (v.cancelled_by === "seller") return "You cancelled.";
      return "Closed when the listing came down.";
    default:
      return "";
  }
}

/** What the buyer said after the viewing, if anything. */
export function buyerAnswerWords(v: SaleViewing): string {
  if (v.buyer_answer === "bought") return "They say they bought it.";
  if (v.buyer_answer === "deciding") return "They're still deciding.";
  if (v.buyer_answer === "not_bought") return "They say they didn't buy it.";
  return "";
}

/** The confirm sheet's starting value: the asked-for day at the slot's hour, Nairobi time. */
export const confirmDefault = (v: Pick<SaleViewing, "preferred_day" | "preferred_slot">): string => `${v.preferred_day}T${SLOT_HOUR[v.preferred_slot]}`;

/** Now as a `datetime-local` value in Nairobi time (UTC+3, no daylight saving): the confirm sheet's `min`. */
export const nairobiNowLocal = (now: Date = new Date()): string => new Date(now.getTime() + 3 * 3_600_000).toISOString().slice(0, 16);

export type ViewingAnswerBody =
  | { id: string; action: "confirm"; scheduled_at: string; place: string }
  | { id: string; action: "decline"; reason: string }
  | { id: string; action: "cancel"; reason: string | null };

/**
 * The answer the API takes, or the words for what is missing. The
 * `datetime-local` value is Nairobi time, sent as UTC.
 */
export function viewingBody(
  kind: "confirm" | "decline" | "cancel",
  id: string,
  f: { at: string; place: string; reason: string },
  now: Date = new Date(),
): { body: ViewingAnswerBody } | { error: string } {
  if (kind === "confirm") {
    if (!f.at || f.place.trim().length < 2) return { error: "Pick a time and say where to meet." };
    // `datetime-local` gives minutes; a value with seconds or a bad one is not sent.
    const at = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(f.at) ? new Date(`${f.at}:00+03:00`) : null;
    if (!at || Number.isNaN(at.getTime())) return { error: "Pick a time and say where to meet." };
    if (at.getTime() <= now.getTime()) return { error: "Pick a time that hasn't passed yet." };
    return { body: { id, action: "confirm", scheduled_at: at.toISOString(), place: f.place.trim() } };
  }
  if (kind === "decline") {
    if (f.reason.trim().length < 2) return { error: "Tell the buyer why, in a few words." };
    return { body: { id, action: "decline", reason: f.reason.trim() } };
  }
  return { body: { id, action: "cancel", reason: f.reason.trim() || null } };
}

/** The sale CRAL has recorded on the listing. */
export function saleRecordWords(sale: ListingSale): { title: string; body: string; held: boolean } {
  if (sale.status === "disputed") {
    return { title: "On hold: you and the buyer answered differently", body: "Buyers can't see the listing for now. CRAL's team will call you both and decide.", held: true };
  }
  return {
    // No buyer name means "Someone else" was picked: nothing more is known.
    title: sale.buyer_name ? `Sold to ${sale.buyer_name}` : "Sold",
    body: `Recorded ${viewingDate(sale.created_at)}${sale.source === "buyer_answered" ? ", from the buyer's answer" : ""}.`,
    held: false,
  };
}

/** The toast after "Did you sell it to them?". */
export function sellerAnswerWords(answer: "sold" | "available", v: Pick<SaleViewing, "buyer_answer">, live: boolean): string {
  if (answer === "sold") return "Sale recorded. Congratulations.";
  // Against a buyer's "I bought it" the sale record shows what happens next.
  return live && v.buyer_answer !== "bought" ? "Thanks. It stays for sale." : "Thanks. Your answer is saved.";
}

/** The boost purchase shows only on a car buyers can see, once CRAL has set its prices. */
export const canOfferBoost = (status: SaleListing["status"], packages: unknown[] | null | undefined, overdue: boolean): boolean =>
  status === "live" && !!packages?.length && !overdue;

// ---------------------------------------------------------------------
// The sale form (Phase 7 M10a): moved here unchanged from
// `components/sale/SaleFields.tsx`, which re-exports the old names.
// Numbers are kept as typed text and turned into the API's shape by
// `toInput`. Pinned by `form-fields.test.ts`.
// ---------------------------------------------------------------------

export interface SaleFormValue {
  body_type: BodyType | "";
  make: string;
  model: string;
  year: string;
  registration: string;
  mileage_km: string;
  transmission: "automatic" | "manual" | "";
  fuel: "petrol" | "diesel" | "hybrid" | "electric" | "";
  engine_cc: string;
  colour: string;
  import_status: ImportStatus | "";
  accident_history: AccidentHistory | "";
  known_faults: string;
  encumbered: "yes" | "no" | "";
  price: string;
  negotiable: boolean;
  county: string;
  viewing_area: string;
  description: string;
}

export const EMPTY_SALE: SaleFormValue = {
  body_type: "",
  make: "",
  model: "",
  year: "",
  registration: "",
  mileage_km: "",
  transmission: "",
  fuel: "",
  engine_cc: "",
  colour: "",
  import_status: "",
  accident_history: "",
  known_faults: "",
  encumbered: "",
  price: "",
  negotiable: true,
  county: "",
  viewing_area: "",
  description: "",
};

const digits = (s: string) => s.replace(/[^\d]/g, "");
const num = (s: string) => Number(digits(s));

export function fromListing(l: SaleListing): SaleFormValue {
  return {
    body_type: l.body_type,
    make: l.make,
    model: l.model,
    year: String(l.year),
    registration: l.registration,
    mileage_km: String(l.mileage_km),
    transmission: l.transmission,
    fuel: l.fuel,
    engine_cc: l.engine_cc ? String(l.engine_cc) : "",
    colour: l.colour ?? "",
    import_status: l.import_status,
    accident_history: l.accident_history,
    known_faults: l.known_faults,
    encumbered: l.encumbered ? "yes" : "no",
    price: String(Math.round(l.asking_price.amount / 100)),
    negotiable: l.negotiable,
    county: l.county,
    viewing_area: l.viewing_area,
    description: l.description ?? "",
  };
}

/** Which fields are missing or wrong; empty when the form can be saved. */
export function saleFormErrors(v: SaleFormValue): Partial<Record<keyof SaleFormValue, string>> {
  const e: Partial<Record<keyof SaleFormValue, string>> = {};
  const year = num(v.year);
  if (!v.body_type) e.body_type = "Pick the body type.";
  if (!v.make.trim()) e.make = "Enter the make.";
  if (!v.model.trim()) e.model = "Enter the model.";
  if (year < 1950 || year > new Date().getFullYear() + 1) e.year = "Enter the year of manufacture.";
  if (v.registration.trim().length < 4) e.registration = "Enter the registration plate.";
  if (!digits(v.mileage_km)) e.mileage_km = "Enter the mileage in km.";
  if (!v.transmission) e.transmission = "Pick the gearbox.";
  if (!v.fuel) e.fuel = "Pick the fuel.";
  if (!v.import_status) e.import_status = "Pick one.";
  if (!v.accident_history) e.accident_history = "Pick one.";
  if (v.known_faults.trim().length < 2) e.known_faults = 'Describe any known faults, or write "None known".';
  if (!v.encumbered) e.encumbered = "Pick one.";
  if (num(v.price) < 1000) e.price = "Enter the asking price in shillings.";
  if (!v.county) e.county = "Pick the county the car is in.";
  if (v.viewing_area.trim().length < 2) e.viewing_area = "Say roughly where a buyer can view it.";
  return e;
}

export function toInput(v: SaleFormValue): SaleListingInput {
  return {
    body_type: v.body_type as BodyType,
    make: v.make.trim(),
    model: v.model.trim(),
    year: num(v.year),
    registration: v.registration.trim().toUpperCase(),
    mileage_km: num(v.mileage_km),
    transmission: v.transmission as SaleListingInput["transmission"],
    fuel: v.fuel as SaleListingInput["fuel"],
    engine_cc: digits(v.engine_cc) ? num(v.engine_cc) : null,
    colour: v.colour.trim() || null,
    import_status: v.import_status as ImportStatus,
    accident_history: v.accident_history as AccidentHistory,
    known_faults: v.known_faults.trim(),
    encumbered: v.encumbered === "yes",
    asking_price: { amount: num(v.price) * 100, currency: "KES" },
    negotiable: v.negotiable,
    county: v.county,
    viewing_area: v.viewing_area.trim(),
    description: v.description.trim() || null,
  };
}

/**
 * The asking price's helper line, in the form's old words: CRAL's fee for
 * this price (CS3e) once CRAL has set its fees, and the API's own listing
 * fee ("free" only when it is null or 0). Shillings only, never a rate.
 */
export function saleFeeLine(
  data: { fee_bands: SaleFeeBands | null; listing_fee: Money | null } | undefined,
  priceText: string,
): string | undefined {
  const fee = feeForAsking(data?.fee_bands, num(priceText) * 100);
  const listingFee = data ? data.listing_fee : undefined;
  const listingWords = listingFee === undefined ? "" : listingFee && listingFee.amount > 0 ? ` Listing it costs ${fmtKes(listingFee)}.` : " Listing is free.";
  return fee ? `When this car sells, CRAL's fee is ${fmtKes(fee)}.${listingWords}` : undefined;
}
