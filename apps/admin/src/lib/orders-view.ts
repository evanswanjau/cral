import { formatKes } from "@cral/ui/v2";
import type { AdminBookingDetail, AdminBookingStatus, AdminBookingSummary } from "./bookings-api.js";
import type { ServiceRequestCase, ServiceRequestQueueRow, ServiceRequestReason, ServiceRequestStatus } from "./services-api.js";
import type { FilterOption, QueueItem, StatusView } from "./queue-view.js";
import { nairobiDate, nairobiDateTime, nairobiDay } from "./review-cases.js";

/**
 * The Ops Orders group's rules (Phase 7 O3a: Bookings; O3a2: Services), pure so they are
 * tested without a DOM. Status words, filters, row builders and the
 * detail's fact rows. Money only from the API's own fields through
 * `formatKes`: nothing summed or derived here, never a percentage, never
 * a deposit (the admin booking API sends none and v1 showed none). No API
 * call lives here.
 */

/** v1's filter keys and labels, plus Declined, Expired and Cancelled (the API already takes them; orchestrator decision, O3). */
export const BOOKING_FILTERS: FilterOption<"" | AdminBookingStatus>[] = [
  { key: "", label: "All" },
  { key: "requested", label: "Waiting" },
  { key: "quote_requested", label: "Needs a price" },
  { key: "quoted", label: "Quote sent" },
  { key: "confirmed", label: "Confirmed" },
  { key: "active", label: "On hire" },
  { key: "completed", label: "Completed" },
  { key: "declined", label: "Declined" },
  { key: "expired", label: "Expired" },
  { key: "cancelled", label: "Cancelled" },
];

export type BookingFilter = (typeof BOOKING_FILTERS)[number]["key"];

/** v1's badge words in sentence case, with a tone (glyph and word, never colour alone; never `boosted`). */
export const BOOKING_STATUS_VIEW: Record<AdminBookingStatus, StatusView> = {
  requested: { tone: "pending", label: "Waiting" },
  quote_requested: { tone: "pending", label: "Needs a price" },
  quoted: { tone: "review", label: "Quote sent" },
  confirmed: { tone: "review", label: "Confirmed" },
  active: { tone: "verified", label: "On hire" },
  completed: { tone: "neutral", label: "Completed" },
  declined: { tone: "rejected", label: "Declined" },
  expired: { tone: "neutral", label: "Expired" },
  cancelled: { tone: "neutral", label: "Cancelled" },
};

export const BOOKING_NOUN = { one: "booking", many: "bookings" };

/** The list call's params, exactly v1's (`status` only when a filter is picked) plus the cursor. */
export function bookingListParams(status: BookingFilter, cursor?: string): { status?: string; cursor?: string } {
  return { ...(status ? { status } : {}), ...(cursor ? { cursor } : {}) };
}

/** "5 Dec to 8 Dec" in Nairobi (v1 used the browser's own zone). */
export function bookingDaysWords(b: Pick<AdminBookingSummary, "pickup_at" | "dropoff_at">): string {
  return `${nairobiDay(b.pickup_at)} to ${nairobiDay(b.dropoff_at)}`;
}

/** One booking row: one link named in full (ref, vehicle, renter, owner, days, status). No money on the list (v1 showed none). */
export function bookingItem(b: AdminBookingSummary): QueueItem {
  const status = BOOKING_STATUS_VIEW[b.status];
  const sub = `Renter ${b.hirer_name}`;
  const side = `Owner ${b.merchant_name}`;
  const meta = bookingDaysWords(b);
  return {
    id: b.id,
    to: `/bookings/${b.id}`,
    name: [`${b.ref} ${b.vehicle_label}`, sub, side, meta, status.label].join(", "),
    title: b.vehicle_label,
    reg: b.ref,
    sub,
    side,
    flags: [],
    meta,
    status,
  };
}

/** A booking that ended without a hire: no "nets" or "paid" words (its figures are what the API wrote on close). */
export function bookingClosed(status: AdminBookingStatus): boolean {
  return status === "declined" || status === "expired" || status === "cancelled";
}

export interface FactRow {
  label: string;
  value: string;
}

/** v1's `replace(/_/g, " ")`, in sentence case. */
export function codeWords(code: string): string {
  const s = code.replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** "about 2.5 t": v1's rounding of the API's kilograms, kept. */
export function loadWords(cargo: NonNullable<AdminBookingDetail["cargo"]>): string {
  return cargo.kg ? `${cargo.description}, about ${Number((cargo.kg / 1000).toFixed(1))} t` : cargo.description;
}

/** The owner's quote: the API's amount, the note as written, and when it is held until (Nairobi). */
export function quoteWords(q: NonNullable<AdminBookingDetail["quote"]>): string {
  return [formatKes(q.amount.amount), q.note ? `"${q.note}"` : null, q.expires_at ? `held until ${nairobiDateTime(q.expires_at)}` : null]
    .filter(Boolean)
    .join(", ");
}

/** The hire: the same fields and conditions as v1 (drop-off only on a route, the quote and load only when sent). */
export function bookingHireRows(b: AdminBookingDetail): FactRow[] {
  const rows: FactRow[] = [
    { label: "Status", value: BOOKING_STATUS_VIEW[b.status].label },
    { label: "Dates", value: `${nairobiDate(b.pickup_at)} to ${nairobiDate(b.dropoff_at)}` },
    { label: "Pickup location", value: b.pickup_location },
  ];
  if (b.route) rows.push({ label: "Drop-off location", value: b.dropoff_location });
  if (b.quote) rows.push({ label: "Owner's quote", value: quoteWords(b.quote) });
  if (b.cargo) rows.push({ label: "Load", value: loadWords(b.cargo) });
  if (b.note_from_hirer) rows.push({ label: "Renter's note", value: b.note_from_hirer });
  if (b.response_due_at) rows.push({ label: "Response due", value: nairobiDateTime(b.response_due_at) });
  if (b.decline_reason_code) rows.push({ label: "Decline reason", value: codeWords(b.decline_reason_code) });
  if (b.cancel_reason) rows.push({ label: "Cancel reason", value: b.cancel_reason });
  if (b.returned_at) rows.push({ label: "Returned", value: nairobiDateTime(b.returned_at) });
  return rows;
}

/** The people: "Renter ID verified" only from the API's `hirer_id_verified`. */
export function bookingPeopleRows(b: AdminBookingDetail): FactRow[] {
  return [
    { label: "Renter", value: b.hirer_name },
    { label: "Renter's email", value: b.hirer_email },
    { label: "Renter ID verified", value: b.hirer_id_verified ? "Yes, both documents accepted" : "Not yet" },
    { label: "Owner", value: b.merchant_name },
  ];
}

const PAYMENT_WORDS: Record<AdminBookingDetail["payment_status"], string> = {
  none: "No payment rail used for this booking",
  pending: "STK prompt sent, waiting for the M-Pesa result",
  success: "Paid",
  failed: "Payment failed",
  cancelled: "Payment cancelled",
};

/**
 * The payment line, labelled by the booking's status. A booking that
 * ended without a hire never says "Paid": the admin booking API sends no
 * refund, so the page can't say whether money went back.
 */
export function bookingPaymentWords(b: Pick<AdminBookingDetail, "status" | "payment_status">): string {
  if (bookingClosed(b.status) && b.payment_status === "success") {
    return `The M-Pesa payment went through, then the booking ${CLOSED_WORDS[b.status as ClosedStatus]}. Refunds aren't shown here.`;
  }
  return PAYMENT_WORDS[b.payment_status] ?? b.payment_status;
}

type ClosedStatus = "declined" | "expired" | "cancelled";

/** How each closed booking ended, for the payment line. */
const CLOSED_WORDS: Record<ClosedStatus, string> = {
  declined: "was declined",
  expired: "expired",
  cancelled: "was cancelled",
};

/**
 * The money, each figure the API's own (`gross`, `commission`,
 * `merchant_net`) in shillings with cents; the commission in shillings
 * only, Ops only, never a percentage. Labelled by status. On close the API
 * rewrites the commission and the owner's share (`bookings/service.ts`:
 * decline, expiry and an owner's cancel before pick-up set both to 0; an
 * owner's late cancel writes the late-fee split; a renter's cancel keeps
 * the booked figures), so a closed booking shows them as "on record",
 * never as what the owner nets.
 */
export function bookingMoneyRows(b: AdminBookingDetail): FactRow[] {
  const closed = bookingClosed(b.status);
  return [
    { label: closed ? "Gross, as booked" : "Gross", value: formatKes(b.gross.amount) },
    { label: closed ? "Commission on record (Ops only)" : "Commission (Ops only)", value: formatKes(b.commission.amount) },
    { label: closed ? "Owner's share on record" : "Owner nets", value: formatKes(b.merchant_net.amount) },
    { label: "Payment", value: bookingPaymentWords(b) },
  ];
}

/** The line under a closed booking's money, or none while it is live. */
export function bookingMoneyFoot(status: AdminBookingStatus): string | undefined {
  return bookingClosed(status) ? "A closed booking shows what it records after closing." : undefined;
}

// ---------------------------------------------------------------------
// Services: towing and recovery (O3a2)
// ---------------------------------------------------------------------

/** v1's filter keys and labels, unchanged. "open" is the API's default set, sent as no `status`. */
export const SERVICE_FILTERS: FilterOption<ServiceFilter>[] = [
  { key: "open", label: "Open" },
  { key: "requested", label: "Needs a quote" },
  { key: "quoted", label: "Quoted" },
  { key: "accepted", label: "Accepted" },
  { key: "all", label: "All" },
];

export type ServiceFilter = "open" | "requested" | "quoted" | "accepted" | "all";

export const SERVICE_NOUN = { one: "towing request", many: "towing requests" };

/** v1's reason words. */
const SERVICE_REASON_WORDS: Record<ServiceRequestReason, string> = {
  mechanical_breakdown: "Mechanical breakdown",
  accident: "Accident",
};

/** v1's reason words, or the API's code for one v1 didn't know. */
export function serviceReasonWords(reason: string): string {
  return SERVICE_REASON_WORDS[reason as ServiceRequestReason] ?? reason;
}

/** v1's badge words in sentence case, with a tone (glyph and word, never colour alone; never `boosted`). */
export const SERVICE_STATUS_VIEW: Record<ServiceRequestStatus, StatusView> = {
  requested: { tone: "pending", label: "Needs a quote" },
  quoted: { tone: "review", label: "Quoted" },
  accepted: { tone: "pending", label: "Accepted" },
  declined: { tone: "rejected", label: "Declined" },
  completed: { tone: "neutral", label: "Completed" },
  cancelled: { tone: "neutral", label: "Cancelled" },
};

/** v1's line under the case's heading: where it stands and what Ops does next. */
export const SERVICE_STATUS_WORDS: Record<ServiceRequestStatus, string> = {
  requested: "Needs a quote",
  quoted: "Quoted - waiting on the renter",
  accepted: "Accepted - dispatch this",
  declined: "Declined",
  completed: "Completed",
  cancelled: "Cancelled by the renter",
};

/** The list call's params: v1's `status` (the filter key; "open" becomes no param in `serviceRequestsPath`) plus the cursor. */
export function serviceListParams(filter: ServiceFilter, cursor?: string): { status: string; cursor?: string } {
  return { status: filter, ...(cursor ? { cursor } : {}) };
}

/** "Mechanical breakdown at Yaya Centre": the row's and the case's title (v1 joined them with a middle dot). */
export function serviceTitle(r: Pick<ServiceRequestQueueRow, "reason" | "pickup_location">): string {
  return `${serviceReasonWords(r.reason)} at ${r.pickup_location}`;
}

/** One request row: one link named in full (what, where, who, when filed in Nairobi, status). No money on the list (v1 showed none). */
export function serviceItem(r: ServiceRequestQueueRow): QueueItem {
  const status = SERVICE_STATUS_VIEW[r.status];
  const title = serviceTitle(r);
  const sub = r.requester_name ?? r.requester_email;
  const meta = `Filed ${nairobiDate(r.created_at)}`;
  return {
    id: r.id,
    to: `/services/${r.id}`,
    name: [title, sub, meta, status.label].join(", "),
    title,
    sub,
    flags: [],
    meta,
    status,
  };
}

/** What Ops can do on a request, exactly v1's `canQuote` / `canDecline` / `canComplete` (the API's own state checks). */
export function serviceActions(status: ServiceRequestStatus): { quote: boolean; decline: boolean; complete: boolean } {
  return {
    quote: status === "requested" || status === "quoted",
    decline: !["completed", "cancelled", "declined"].includes(status),
    complete: status === "accepted",
  };
}

/** The quote call's body, exactly as v1 sent it. */
export interface ServiceQuoteBody {
  distance_km: number | null;
  amount_cents: number | null;
  note: string | null;
}

/** v1's message when the distance or the amount isn't a number. */
export const QUOTE_NUMBERS_WORDS = "Distance and amount must be numbers.";

/**
 * v1's input check and body, byte for byte (the float multiply included:
 * the payload must match v1). Run before the confirm sheet opens, so the
 * sheet shows exactly what is sent. A blank amount is "subject to
 * discussion" (`amount_cents: null`), never zero.
 */
export function serviceQuoteBody(form: {
  distanceKm: string;
  amount: string;
  note: string;
}): { ok: true; body: ServiceQuoteBody } | { ok: false; words: string } {
  const { distanceKm, amount, note } = form;
  if ((distanceKm.trim() && !Number.isFinite(Number(distanceKm))) || (amount.trim() && !Number.isFinite(Number(amount)))) {
    return { ok: false, words: QUOTE_NUMBERS_WORDS };
  }
  const body: ServiceQuoteBody = {
    distance_km: distanceKm.trim() ? Number(distanceKm) : null,
    amount_cents: amount.trim() ? Math.round(Number(amount) * 100) : null,
    note: note.trim() || null,
  };
  // The API's own limits (`QuoteServiceRequestSchema`: distance 0 to 9999,
  // amount_cents not negative), checked on the body that would be sent, so
  // a quote the API would refuse never reaches the sheet. Valid bodies are
  // unchanged.
  if (body.amount_cents !== null && body.amount_cents < 0) return { ok: false, words: QUOTE_AMOUNT_WORDS };
  if (body.distance_km !== null && (body.distance_km < 0 || body.distance_km > QUOTE_MAX_KM)) return { ok: false, words: QUOTE_DISTANCE_WORDS };
  return { ok: true, body };
}

/** The API's longest quoted distance (`distance_km` max). */
export const QUOTE_MAX_KM = 9999;
export const QUOTE_AMOUNT_WORDS = "The amount can't be below zero.";
export const QUOTE_DISTANCE_WORDS = "The distance must be between 0 and 9999 km.";

/** A quote's price in words: the cents as the API holds them, or "Subject to discussion" when none (never KES 0 or a blank). */
export function serviceQuoteFigure(amountCents: number | null): string {
  return amountCents === null ? "Subject to discussion" : formatKes(amountCents);
}

/**
 * The quote confirm sheet's lines: the figure from the cents actually
 * sent (not the typed text: "4999.5" is KES 4,999.50, "1e5" is KES
 * 100,000), the distance if given, the note as written, and who is told.
 * The API emails the renter the price and the note, never the distance.
 */
export function serviceQuoteSheetPoints(body: ServiceQuoteBody): string[] {
  const points = [
    body.amount_cents === null
      ? "Price: Subject to discussion. You agree it with the renter on the call."
      : `Price: ${serviceQuoteFigure(body.amount_cents)}`,
  ];
  if (body.distance_km !== null) points.push(`Distance: ${body.distance_km} km`);
  if (body.note !== null) points.push(`Your note, as written: "${body.note}"`);
  if (body.amount_cents === null) {
    points.push(
      body.note !== null
        ? "The renter is emailed that the price is subject to discussion, and your note."
        : "The renter is emailed that the price is subject to discussion.",
    );
  } else {
    points.push(body.note !== null ? "The renter is emailed the price and your note." : "The renter is emailed the price.");
  }
  points.push("Nothing is dispatched until the renter accepts.");
  return points;
}

/** The request as the renter filed it, v1's fields (Nairobi times), plus the closing reason when the API has one. */
export function serviceRequestRows(c: ServiceRequestCase): FactRow[] {
  const rows: FactRow[] = [
    { label: "Requester", value: `${c.requester_name ?? "Not given"}, ${c.requester_email}` },
    { label: "Contact number", value: c.contact_phone },
    { label: "Pickup", value: c.pickup_location },
    { label: "Destination", value: c.destination_location ?? "Not given" },
  ];
  if (c.description) rows.push({ label: "Notes", value: c.description });
  rows.push({ label: "Filed", value: nairobiDateTime(c.created_at) });
  if (c.decline_reason) rows.push({ label: "Decline reason", value: c.decline_reason });
  if (c.cancel_reason) rows.push({ label: "Renter's cancel reason", value: c.cancel_reason });
  return rows;
}

/** Whether a quote was ever sent (the API sets `quoted_at` on every quote; v1 keyed off the status and showed "Subject to discussion" on a request declined before any quote). */
export function serviceHasQuote(c: Pick<ServiceRequestCase, "quoted_at">): boolean {
  return c.quoted_at !== null;
}

/**
 * The quote's price label, by status. The API never rewrites the quote on
 * close (decline and cancel keep it), and towing has no payment rail, so
 * no status says paid: quoted is the price offered, accepted and completed
 * the price the renter accepted, a closed request the quote on record. A
 * quote with no figure is never "agreed": the price is still settled on
 * the call, so it stays "Quoted price: Subject to discussion".
 */
export function serviceQuoteLabel(status: ServiceRequestStatus, hasAmount = true): string {
  if ((status === "accepted" || status === "completed") && hasAmount) return "Agreed price";
  if (status === "declined" || status === "cancelled") return "Quote on record";
  return "Quoted price";
}

/** The quote panel's rows, the API's own figure and words; none when no quote was ever sent. */
export function serviceQuoteRows(c: ServiceRequestCase): FactRow[] {
  if (!serviceHasQuote(c)) return [];
  const rows: FactRow[] = [{ label: serviceQuoteLabel(c.status, c.quoted_amount !== null), value: serviceQuoteFigure(c.quoted_amount ? c.quoted_amount.amount : null) }];
  if (c.distance_km !== null) rows.push({ label: "Distance", value: `${c.distance_km} km` });
  if (c.quote_note) rows.push({ label: "Note", value: c.quote_note });
  if (c.quoted_at) rows.push({ label: "Quoted", value: nairobiDateTime(c.quoted_at) });
  return rows;
}

/** Under the quote: what the page can't show (towing takes no money through CRAL). */
export const SERVICE_QUOTE_FOOT = "Towing has no payment rail: no money moves through CRAL for it.";

/** The complete sheet's lines: the API emails nobody on complete, and a completed request is closed for good. */
export const SERVICE_COMPLETE_POINTS = [
  "The renter isn't emailed: only the status changes.",
  "It leaves the Open list and can't be reopened.",
];
