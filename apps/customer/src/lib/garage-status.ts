import type { StatusTone } from "@cral/ui/v2";
import { ORDER_STATUS_LABELS, type GarageOrder, type GarageRequest, type OrderQuote, type OrderStatus } from "./garage-api.js";
import { STILL_WAITING_MS, type PayView } from "./pay-state.js";

/**
 * Pure rules for the garage pages on v2 (Phase 7 C7a), lifted out of the
 * pages so they can be tested. A parts request and its order (PT1,
 * `kind: "part"`) read the same pages: every line here says dealer and
 * part for those, never garage or job. Nothing here decides money: every
 * amount the pages show is the API's.
 */

export function fmtDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Nairobi" });
}

/** "Visited by CRAL on 3 May 2026": only from a real `visited_on`. */
export function fmtDay(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

/**
 * A part order's state where its fulfilment isn't known (a request's
 * `order` carries only id, ref and status): dealer and part, never garage.
 */
export const PART_ORDER_LABELS: Record<OrderStatus, string> = {
  awaiting_payment: "Waiting for your payment",
  paid: "Paid, waiting for the dealer",
  in_progress: "The dealer is getting it ready",
  ready: "Handed over, check it's the right part",
  completed: "Done",
  problem: "Wrong part reported, CRAL is on it",
  cancelled: "Cancelled",
  refunded: "Refunded",
};

/** A request's state in words; never by colour alone. */
export function requestStatusLine(r: Pick<GarageRequest, "status" | "kind" | "order" | "quote_count" | "garages_asked">): string {
  if (r.status === "cancelled") return "Closed by you";
  const part = r.kind === "part";
  if (r.order) return `${part ? "Order" : "Job"} ${r.order.ref} · ${(part ? PART_ORDER_LABELS : ORDER_STATUS_LABELS)[r.order.status]}`;
  if (r.status === "accepted") return "Quote accepted";
  if (r.quote_count > 0) return `${r.quote_count} ${r.quote_count === 1 ? "quote" : "quotes"} to compare`;
  const who = part ? (r.garages_asked === 1 ? "dealer" : "dealers") : r.garages_asked === 1 ? "garage" : "garages";
  return `Waiting on quotes from ${r.garages_asked} ${who}`;
}

export function requestTone(r: Pick<GarageRequest, "status" | "order" | "quote_count">): StatusTone {
  if (r.status === "cancelled") return "rejected";
  if (r.order) return orderTone(r.order);
  if (r.status === "accepted" || r.quote_count > 0) return "review";
  return "pending";
}

export function orderTone(o: Pick<GarageOrder, "status">): StatusTone {
  switch (o.status) {
    case "awaiting_payment":
    case "paid":
    case "in_progress":
      return "pending";
    case "ready":
      return "review";
    case "completed":
      return "verified";
    default:
      return "rejected";
  }
}

/** What happens next on an order, in one or two short lines. */
export function orderNext(o: Pick<GarageOrder, "kind" | "status" | "fulfilment" | "auto_confirm_at" | "confirmed_by">): string {
  const part = o.kind === "part";
  const who = part ? "dealer" : "garage";
  const thing = part ? "order" : "job";
  switch (o.status) {
    case "awaiting_payment":
      return part ? "Pay CRAL to order the part. The dealer sends or fits it once your payment lands." : "Pay CRAL to book the job. The garage starts once your payment lands.";
    case "paid":
    case "in_progress":
      if (part) return o.fulfilment === "fitted" ? "Your payment is with CRAL. The dealer will fit the part at their premises." : "Your payment is with CRAL. The dealer will deliver the part to your address.";
      if (o.status === "paid") return "Your payment is with CRAL. The garage will start on your car.";
      return "The garage is working on your car. If it finds more to do, you'll get a second quote here first.";
    case "ready": {
      const ask = part ? "Check it's the right part for your car and confirm." : "Collect your car and confirm the job.";
      return o.auto_confirm_at ? `${ask} If you say nothing, it confirms itself on ${fmtDateTime(o.auto_confirm_at)}.` : ask;
    }
    case "completed":
      if (o.confirmed_by !== "auto") return `Confirmed. The ${who} is being paid.`;
      return part
        ? "Confirmed automatically 72 hours after the part was handed over. The dealer is being paid."
        : "Confirmed automatically 72 hours after the car was ready. The garage is being paid.";
    case "problem":
      return part
        ? "CRAL support is looking into the wrong part you reported and will contact you. The money stays with CRAL until it's settled."
        : "CRAL support is looking into the problem you raised and will contact you. The money stays with CRAL until it's settled.";
    case "refunded":
      return "Your payment is being sent back to the M-Pesa number it came from.";
    case "cancelled":
      return `You cancelled this ${thing} before paying. Nothing was charged.`;
  }
}

/** A quote's state on the order page. */
export function quoteState(q: Pick<OrderQuote, "paid_at" | "status" | "expired" | "valid_until">): string {
  if (q.paid_at) return `Paid ${fmtDateTime(q.paid_at)}`;
  if (q.status === "accepted") return "Agreed, not paid yet";
  if (q.status === "declined") return "You said no";
  if (q.status === "withdrawn") return "Withdrawn";
  if (q.status === "superseded") return "Replaced by a newer price";
  if (q.expired) return `Expired ${fmtDateTime(q.valid_until)}`;
  return `Waiting for your answer, valid until ${fmtDateTime(q.valid_until)}`;
}

/** An extra-work quote the customer can still answer yes or no. */
export function extraAsk(o: Pick<GarageOrder, "status">, q: Pick<OrderQuote, "kind" | "status" | "expired">): boolean {
  return q.kind === "extra" && q.status === "sent" && !q.expired && o.status === "in_progress";
}

/** An agreed extra not yet paid, with no prompt live (`live`: this tab just sent one): can still be dropped. */
export function extraCanUndo(o: Pick<GarageOrder, "payment">, q: Pick<OrderQuote, "kind" | "status" | "paid_at">, live = false): boolean {
  return q.kind === "extra" && q.status === "accepted" && !q.paid_at && o.payment?.status !== "pending" && !live;
}

/**
 * The pay panel's state for whatever is due, from the order the API sent
 * (the C3 `PayView` words). Null when nothing is due. A payment for an
 * earlier quote doesn't count: a new extra starts at "ready". A reload
 * mid-prompt has no send time, so it reads "waiting", never a fresh Pay.
 */
/** The C3 pay words a garage order can be in; never "paid" (that is the order's own state). */
export type GaragePayView = Exclude<PayView, "loading" | "unknown" | "paid">;

export function garagePayView(
  o: Pick<GarageOrder, "amount_due" | "due_quote_id" | "payment">,
  opts: { sentAt: number | null; now: number },
): GaragePayView | null {
  if (!o.amount_due) return null;
  const p = o.payment;
  if (!p || p.quote_id !== o.due_quote_id) return "ready";
  switch (p.status) {
    case "pending":
      if (opts.sentAt === null) return "waiting";
      return opts.now - opts.sentAt < STILL_WAITING_MS ? "sent" : "waiting";
    case "failed":
      return "failed";
    case "cancelled":
      return "cancelled";
    case "expired":
      return "timed-out";
    default:
      // "success" while something is still due: the order hasn't caught
      // up yet. Never offer a second charge on a stale read.
      return "waiting";
  }
}

/**
 * How often to read the order: every 4 s while a prompt is live or a
 * payment is landing, then every 10 s for two minutes after a prompt ended
 * without money (`endedAt`, when this tab saw it end), so a late M-Pesa
 * callback still lands as paid (the C3 rule, `pay-state.ts`).
 */
export function garagePollMs(
  o: Pick<GarageOrder, "amount_due" | "due_quote_id" | "payment"> | undefined,
  opts: { endedAt: number | null; now: number } = { endedAt: null, now: 0 },
): number | false {
  if (!o?.payment) return false;
  if (o.payment.status === "pending") return 4000;
  if (o.amount_due && o.payment.status === "success" && o.payment.quote_id === o.due_quote_id) return 4000;
  if (o.amount_due && opts.endedAt !== null && opts.now - opts.endedAt < 2 * 60_000) return 10_000;
  return false;
}

/**
 * When this tab first saw the prompt for what's due end without money,
 * for `garagePollMs`. Cleared while a prompt is live or nothing is due.
 */
export function promptEndedAt(o: Pick<GarageOrder, "amount_due" | "due_quote_id" | "payment"> | undefined, prev: number | null, now: number): number | null {
  const p = o?.payment;
  if (!o?.amount_due || !p || p.quote_id !== o.due_quote_id) return null;
  if (p.status === "failed" || p.status === "expired" || p.status === "cancelled") return prev ?? now;
  return null;
}

/** A prompt for what's due is live, or this tab just sent one. */
export function promptLive(view: GaragePayView | null): boolean {
  return view === "sent" || view === "waiting";
}

/**
 * Whether an action already went through, read from the order after a
 * failed call. The garage routes don't store their response for a key, so
 * a retry after a lost response is refused: if the order has moved on, it landed and no
 * error is shown.
 */
export type OrderAction = { kind: "confirm" } | { kind: "cancel" } | { kind: "extra-yes"; quoteId: string } | { kind: "extra-no"; quoteId: string };

export function actionLanded(a: OrderAction, o: Pick<GarageOrder, "status" | "quotes">): boolean {
  switch (a.kind) {
    case "confirm":
      return o.status === "completed";
    case "cancel":
      return o.status === "cancelled";
    case "extra-yes":
      return o.quotes.find((q) => q.id === a.quoteId)?.status === "accepted";
    case "extra-no":
      return o.quotes.find((q) => q.id === a.quoteId)?.status === "declined";
  }
}

export function canCancelOrder(o: Pick<GarageOrder, "status" | "payment">, live = false): boolean {
  return o.status === "awaiting_payment" && o.payment?.status !== "pending" && !live;
}

export function canReport(o: Pick<GarageOrder, "status">): boolean {
  return o.status === "in_progress" || o.status === "ready";
}
