import { formatKes } from "@cral/ui/v2";
import type { AdminBookingDetail, AdminBookingStatus, AdminBookingSummary } from "./bookings-api.js";
import type { FilterOption, QueueItem, StatusView } from "./queue-view.js";
import { nairobiDate, nairobiDateTime, nairobiDay } from "./review-cases.js";

/**
 * The Ops Orders group's rules (Phase 7 O3a: Bookings), pure so they are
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
