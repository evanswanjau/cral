import type { StatusTone } from "@cral/ui/v2";
import { formatKes } from "@cral/ui/v2";
import { STILL_WAITING_MS } from "./pay-state.js";
import type { HeldPayView } from "../components/pay/MpesaPay.js";
import type { Checkout, CheckoutProblem, StoreOrder } from "./parts-store-api.js";

/**
 * Pure rules for the parts cart, checkout and store orders on v2 (Phase 7
 * C7b1), out of the pages so they can be tested. Nothing here decides
 * money: totals, fees and the M-Pesa limit are the API's.
 */

/** Which checkout screen: the form, the live payment, done, or the hold ran out. */
export type CheckoutScreen = "form" | "paying" | "done" | "closed";

export function checkoutScreen(c: Pick<Checkout, "status"> | undefined, hasId: boolean): CheckoutScreen {
  if (!hasId) return "form";
  if (!c) return "paying";
  if (c.status === "paid") return "done";
  if (c.status === "awaiting_payment") return "paying";
  return "closed";
}

/**
 * The pay panel's state for a checkout. Null once it isn't waiting for
 * payment. A reload mid-prompt has no send time: "waiting", never a fresh
 * Pay. A success before the checkout reads paid: "waiting" too.
 */
export function checkoutPayView(c: Pick<Checkout, "status" | "payment">, opts: { sentAt: number | null; now: number }): HeldPayView | null {
  if (c.status !== "awaiting_payment") return null;
  const p = c.payment;
  if (!p) return "ready";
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
      return "waiting";
  }
}

/**
 * When this tab first saw the checkout settle into something other than
 * paid or a live prompt: a prompt that ended without money, or the hold
 * running out. Cleared while a prompt is live; null once paid.
 */
export function checkoutEndedAt(c: Pick<Checkout, "status" | "payment"> | undefined, prev: number | null, now: number): number | null {
  if (!c || c.status === "paid") return null;
  const s = c.payment?.status;
  if (s === "pending") return null;
  if (c.status === "awaiting_payment" && s !== "failed" && s !== "expired" && s !== "cancelled") return null;
  return prev ?? now;
}

/**
 * 3 s while a prompt is live (even on a closed checkout: a PIN can still
 * land) or a success is landing; 10 s for two minutes after a prompt
 * ended or the hold ran out, so a late callback (re-held, or refunded)
 * shows; else not.
 */
export function checkoutPollMs(c: Pick<Checkout, "status" | "payment"> | undefined, opts: { endedAt: number | null; now: number }): number | false {
  if (!c || c.status === "paid") return false;
  const s = c.payment?.status;
  if (s === "pending") return 3000;
  if (c.status === "awaiting_payment" && s === "success") return 3000;
  if (opts.endedAt !== null && opts.now - opts.endedAt < 2 * 60_000) return 10_000;
  return false;
}

/** A closed checkout in words, by what happened to the money. Never "nothing was charged" when money came. */
export function closedWords(c: Pick<Checkout, "status" | "payment">): { title: string; body: string } {
  const s = c.payment?.status;
  const title = c.status === "expired" ? "The hold ran out" : "This checkout was closed";
  if (s === "success") return { title, body: "Your payment came after the hold ended. If the parts can't be held again, it's sent back to the M-Pesa number it came from." };
  if (s === "pending") return { title, body: "Don't enter your M-Pesa PIN for this one. Check out again from your cart." };
  return {
    title,
    body: c.status === "expired" ? "Your parts were held for 15 minutes. Nothing was charged. Check out again from your cart." : "Nothing was charged. Check out again from your cart.",
  };
}

/** A checkout problem in words, naming the part or shop. */
export function problemText(p: CheckoutProblem, titleOf: (id: string) => string, shopOf: (id: string) => string): string {
  switch (p.code) {
    case "product_unavailable":
      return `${titleOf(p.product_id)} isn't on sale any more. Remove it from your cart.`;
    case "sample_listing":
      return `${titleOf(p.product_id)} is a sample listing and can't be bought. Remove it from your cart.`;
    case "not_enough_stock":
      return p.available > 0
        ? `Only ${p.available} of ${titleOf(p.product_id)} left. Lower the quantity in your cart.`
        : `${titleOf(p.product_id)} has sold out. Remove it from your cart.`;
    case "delivery_unavailable":
      return `${shopOf(p.outlet_id)} doesn't deliver to that county. Choose pickup for it.`;
    case "delivery_address_required":
      return "Enter where the parts should be delivered.";
    case "checkout_over_mpesa_limit":
      return `That's more than one M-Pesa payment can take (${formatKes(p.limit)}). Split your cart into two orders.`;
  }
}

/** "Free delivery", "KES 300 delivery", or "No delivery" (null: the shop doesn't deliver there). */
export function feeWords(m: { amount: number } | null): string {
  if (m === null) return "No delivery";
  return m.amount === 0 ? "Free delivery" : `${formatKes(m.amount)} delivery`;
}

export const STORE_STATUS: Record<StoreOrder["status"], string> = {
  paid: "Paid, with the shop",
  in_progress: "Being got ready",
  ready: "Handed over",
  completed: "Done",
  problem: "Problem reported",
  cancelled: "Cancelled",
  refunded: "Refunded",
};

export function storeTone(o: Pick<StoreOrder, "status">): StatusTone {
  switch (o.status) {
    case "paid":
    case "in_progress":
      return "pending";
    case "ready":
    case "problem":
      return "review";
    case "completed":
      return "verified";
    default:
      return "rejected";
  }
}

/** What happens next on a store order. */
export function storeNext(o: Pick<StoreOrder, "status" | "fulfilment" | "seller_disputed" | "resolution_note">): string {
  switch (o.status) {
    case "paid":
    case "in_progress":
      return o.fulfilment === "delivery"
        ? "The shop delivers it with its own rider. CRAL holds your payment until it arrives."
        : "Collect it from the shop. CRAL holds your payment until you have it.";
    case "ready":
      return "Check the parts. Confirm they're right, or report a problem before the order confirms itself.";
    case "problem":
      return o.seller_disputed
        ? "The shop disagrees, so CRAL support is deciding. Your money stays with CRAL meanwhile."
        : "The shop has 48 hours to refund the parts you reported, or CRAL decides. Your money stays with CRAL meanwhile.";
    case "completed":
      return o.resolution_note ? `Settled: ${o.resolution_note}` : "Confirmed. The shop is paid.";
    case "refunded":
      return "Your money is being sent back to the M-Pesa number it came from.";
    case "cancelled":
      return "Cancelled. Nothing more is due.";
  }
}

/** The shop hasn't sent or readied it 3 days after payment: the customer may cancel for a refund. */
export function canCancelStore(o: Pick<StoreOrder, "status" | "cancellable_from">, now: number): boolean {
  return o.status === "paid" && o.cancellable_from !== null && Date.parse(o.cancellable_from) <= now;
}

/** After a failed confirm or cancel: did it land anyway? */
export function storeActionLanded(kind: "confirm" | "cancel" | "problem", o: Pick<StoreOrder, "status">): boolean {
  if (kind === "confirm") return o.status === "completed";
  if (kind === "cancel") return o.status === "refunded" || o.status === "cancelled";
  return o.status === "problem";
}
