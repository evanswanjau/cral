import { formatKes, type StatusTone } from "@cral/ui/v2";
import type { RequestKind } from "./garage-api.js";
import type { GarageOrder, GarageOrderPage, OrderQuote, OrderStatus } from "./garage-orders-api.js";
import { kindWords, nairobiTime } from "./garage-view.js";

/**
 * The words, money gates and moves of the merchant's garage jobs and parts
 * orders (Phase 7 M6c), kept pure so they are tested. Every claim is
 * backed by `apps/api/src/modules/garage/orders.ts` and
 * `order-settlement.ts`. Money is the API's figures in shillings, never a
 * rate, never summed or subtracted here. The order's `total` and
 * `take_home` are written at accept (before payment) and kept after a
 * refund, so what shows is gated by the status, never by the amount.
 * A parts order reads as a dealer's order, never a garage's job.
 */

/** "9 Dec 2026", in Nairobi. */
export function nairobiDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Nairobi", day: "numeric", month: "short", year: "numeric" });
}

/** The status in words, with a tone that is never the only signal. */
export function orderStatusView(o: Pick<GarageOrder, "kind" | "status" | "fulfilment">): { tone: StatusTone; label: string } {
  const fitted = o.fulfilment === "fitted";
  const part = o.kind === "part";
  switch (o.status) {
    case "awaiting_payment":
      return { tone: "review", label: "Waiting for payment" };
    case "paid":
      return { tone: "pending", label: part ? (fitted ? "Paid, fit the part" : "Paid, deliver the part") : "Paid, start the work" };
    case "in_progress":
      return { tone: "pending", label: part ? "Getting it ready" : "In progress" };
    case "ready":
      return { tone: "review", label: part ? `${fitted ? "Fitted" : "Delivered"}, waiting on customer` : "Ready, waiting on customer" };
    case "completed":
      return { tone: "verified", label: "Done" };
    case "problem":
      return { tone: "rejected", label: part ? "Customer says wrong part" : "Problem raised" };
    case "cancelled":
      return { tone: "rejected", label: "Cancelled" };
    case "refunded":
      return { tone: "rejected", label: "Refunded to customer" };
  }
}

/** The API's own rule (`openExtra`): an extra sent (expired too) or accepted and unpaid. It blocks "ready" and a new extra. */
export function openExtra(o: Pick<GarageOrder, "quotes">): OrderQuote | null {
  return o.quotes.find((q) => q.kind === "extra" && (q.status === "sent" || (q.status === "accepted" && !q.paid_at))) ?? null;
}

/** The customer's money is with CRAL and not refunded: the only statuses that show what the merchant keeps. */
const KEEPS: ReadonlySet<OrderStatus> = new Set(["paid", "in_progress", "ready", "completed"]);

/** What the page says comes next, in the API's terms. */
export function nextStep(o: Pick<GarageOrder, "kind" | "status" | "fulfilment" | "auto_confirm_at" | "quotes">): string {
  const part = o.kind === "part";
  const fitted = o.fulfilment === "fitted";
  switch (o.status) {
    case "awaiting_payment":
      // Unpaid orders don't expire on their own (garage.md "Not built").
      return part
        ? "The customer accepted your quote and hasn't paid yet. Don't hand the part over until this says paid."
        : "The customer accepted your quote and hasn't paid yet. Don't start until this says paid.";
    case "paid":
      if (!part) return "The customer has paid CRAL. Start the work when the car is with you.";
      return fitted
        ? "The customer has paid CRAL. Fit the part, then mark it fitted."
        : "The customer has paid CRAL. Deliver the part to the address below, then mark it delivered.";
    case "in_progress":
      if (part) {
        return fitted
          ? "The customer has paid CRAL. Fit the part, then mark it fitted."
          : "The customer has paid CRAL. Deliver the part to the address below, then mark it delivered.";
      }
      return openExtra(o)
        ? "Carry on with the work the customer paid for."
        : "Found more to do? Send an extra-work quote. Nothing extra is billed unless the customer says yes and pays.";
    case "ready": {
      const waiting = part ? "Waiting for the customer to confirm it's the right part." : "Waiting for the customer to confirm.";
      if (!o.auto_confirm_at) return waiting;
      return part
        ? `${waiting} If they report nothing, it confirms itself on ${nairobiTime(o.auto_confirm_at)}.`
        : `${waiting} If they raise no problem, it confirms itself on ${nairobiTime(o.auto_confirm_at)}.`;
    }
    case "completed":
      return "Confirmed. What you keep is paid in a payout run.";
    case "problem":
      // The API's own notice words (`raiseProblem`).
      return `${part ? "The customer says it's the wrong part." : "The customer raised a problem."} CRAL is looking into it and will be in touch. The payment stays with CRAL until it's settled.`;
    case "cancelled":
      return "The customer cancelled before paying. Nothing is owed either way.";
    case "refunded":
      return `CRAL settled the ${part ? "dispute" : "problem"} by refunding the customer.`;
  }
}

export interface OrderMoney {
  /** "Paid by the customer ... so far" (the order's `total`), or null where it isn't shown. */
  paidCents: number | null;
  /** The API's `take_home`, or null where it isn't shown. */
  keepCents: number | null;
  /** The line under the figures. */
  note: string;
}

/**
 * The order's money card. None while unpaid or cancelled (the API's
 * `total` is the accepted quote's price, not money paid). Refunded: no
 * figures (the API still returns the snapshot `take_home`). Problem: what
 * was paid and that it is held, no keep line.
 */
export function orderMoney(o: Pick<GarageOrder, "kind" | "status" | "total" | "take_home">): OrderMoney | null {
  const thing = kindWords(o.kind).thing;
  if (o.status === "awaiting_payment" || o.status === "cancelled") return null;
  if (o.status === "refunded") return { paidCents: null, keepCents: null, note: `Refunded to the customer. Nothing from this ${thing} is paid to you.` };
  if (o.status === "problem") return { paidCents: o.total.amount, keepCents: null, note: "The payment stays with CRAL until it's settled." };
  return {
    paidCents: o.total.amount,
    keepCents: o.take_home.amount,
    note: o.status === "completed" ? "What you keep is paid in a payout run." : `It joins a payout run once the ${thing} is confirmed.`,
  };
}

/** A row's money: what you keep once paid; the price while unpaid; what was paid while a problem is open; nothing else. */
export function rowMoney(o: Pick<GarageOrder, "status" | "total" | "take_home" | "amount_due">): string | null {
  if (KEEPS.has(o.status)) return `You keep ${formatKes(o.take_home.amount)}`;
  if (o.status === "awaiting_payment" && o.amount_due) return `Quoted ${formatKes(o.amount_due.amount)}`;
  if (o.status === "problem") return `Paid ${formatKes(o.total.amount)}, held`;
  return null;
}

type QuoteOnOrder = Pick<OrderQuote, "kind" | "status" | "paid_at" | "expired">;

/**
 * An unpaid quote the customer can still accept or pay: the original only
 * while the order waits for payment, an extra only while the job is in
 * progress. An Ops release or refund, or a cancel, leaves a quote `sent`
 * or accepted-unpaid on a closed order; nobody can pay it.
 */
function quoteLive(o: Pick<GarageOrder, "status">, q: QuoteOnOrder): boolean {
  if (q.paid_at) return false;
  if (!(q.status === "accepted" || (q.status === "sent" && !q.expired))) return false;
  return q.kind === "original" ? o.status === "awaiting_payment" : o.status === "in_progress";
}

/** A quote on the order, in words. `expired` counts only on a sent quote. */
export function quoteState(o: Pick<GarageOrder, "status">, q: QuoteOnOrder & Pick<OrderQuote, "valid_until">): string {
  if (q.paid_at) return `Paid ${nairobiTime(q.paid_at)}`;
  const open = q.status === "accepted" || q.status === "sent";
  if (open && !quoteLive(o, q) && !(q.status === "sent" && q.expired)) return "Closed, not paid";
  if (q.status === "accepted") return "Accepted, not paid yet";
  if (q.status === "declined") return "Customer said no";
  if (q.status === "withdrawn") return "Withdrawn";
  if (q.status === "superseded") return "Closed";
  if (q.expired) return `Expired ${nairobiTime(q.valid_until)}`;
  return `Waiting on the customer, valid until ${nairobiTime(q.valid_until)}`;
}

/** The slip's total label: paid, still to pay, or only quoted (said no, withdrawn, expired, closed unpaid). */
export function quoteTotalLabel(o: Pick<GarageOrder, "status">, q: QuoteOnOrder): string {
  if (q.paid_at) return "Customer paid";
  return quoteLive(o, q) ? "Customer pays" : "Quoted";
}

/**
 * Take-home on a quote card. A paid quote: only while the order's money
 * is with CRAL and not refunded or in dispute. An unpaid quote: only an
 * extra the customer can still accept or pay (job in progress). Never the
 * original while the order waits for payment (no take-home before money
 * arrives), and never a declined, withdrawn, expired or closed quote: its
 * `take_home` is an estimate for a price nobody can pay.
 */
export function quoteKeep(o: Pick<GarageOrder, "status">, q: QuoteOnOrder & Pick<OrderQuote, "take_home">): number | null {
  if (q.paid_at) return KEEPS.has(o.status) && q.status === "accepted" ? q.take_home.amount : null;
  return q.kind === "extra" && quoteLive(o, q) ? q.take_home.amount : null;
}

export interface OrderActions {
  start: boolean;
  /** "The car is ready", or a part's "Mark it fitted/delivered". */
  ready: string | null;
  quoteExtra: boolean;
  /** The open extra the merchant can withdraw (an expired one too: it still blocks). */
  withdrawExtra: OrderQuote | null;
  /** Why "The car is ready" is missing while an extra is open. */
  readyBlocked: string | null;
}

/** What the job page offers, mirroring the API's moves. */
export function orderActions(o: Pick<GarageOrder, "kind" | "status" | "fulfilment" | "quotes">): OrderActions {
  const part = o.kind === "part";
  const extra = openExtra(o);
  const working = !part && o.status === "in_progress";
  let ready: string | null = null;
  if (!extra) {
    if (part && (o.status === "paid" || o.status === "in_progress")) ready = o.fulfilment === "fitted" ? "Mark it fitted" : "Mark it delivered";
    if (working) ready = "The car is ready";
  }
  return {
    start: !part && o.status === "paid",
    ready,
    quoteExtra: working && !extra,
    withdrawExtra: working && extra ? extra : null,
    readyBlocked: working && extra ? readyBlockedWords(extra) : null,
  };
}

/** The line where "The car is ready" would be, by the open extra's state (409 `extra_pending`). */
export function readyBlockedWords(q: Pick<OrderQuote, "status" | "expired">): string {
  if (q.status === "sent" && q.expired) {
    return "Your extra-work quote has expired, so the customer can't accept it. It still stops \"The car is ready\" until you withdraw it.";
  }
  if (q.status === "accepted") {
    return "The customer said yes to the extra work and hasn't paid it yet. \"The car is ready\" shows once they pay, or after you withdraw it.";
  }
  return "\"The car is ready\" shows once the customer has answered your extra-work quote, and paid it if they say yes, or after you withdraw it.";
}

/** The withdraw sheet's words, by the extra's state. */
export function withdrawExtraWords(q: Pick<OrderQuote, "status" | "expired">): string {
  if (q.status === "accepted") return "The customer said yes but hasn't paid. Once withdrawn they can't pay it, and you can mark the car ready or quote again.";
  return "Once withdrawn, the customer can't accept it. You can mark the car ready or send a new extra-work quote.";
}

/** The back link and headings by kind: a parts order never says job. */
export function orderWords(kind: RequestKind) {
  return kind === "part"
    ? { back: "All orders", ref: "Order", fallback: "A part", original: "The quote the customer accepted" }
    : { back: "All jobs", ref: "Job", fallback: "Garage job", original: "The quote the customer accepted" };
}

/** The list's count comes from the first page (the API counts the whole set on every page). */
export function orderPageCounts(pages: GarageOrderPage[] | undefined): GarageOrderPage["counts"] | undefined {
  return pages?.[0]?.counts;
}
