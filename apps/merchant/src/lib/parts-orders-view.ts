import { formatKes, type StatusTone } from "@cral/ui/v2";
import type { Money, ShopOrder, ShopOrderFilter, ShopOrderPage, ShopOrderStatus } from "./parts-products-api.js";
import { ApiClientError } from "./api.js";
import { nairobiTime } from "./garage-view.js";
import { parseShillings, shillingsText } from "./product-view.js";

/**
 * The words, money gates and moves of a parts shop's store orders and its
 * delivery fees (Phase 7 M7b), kept pure so they are tested. Every claim
 * is backed by `apps/api/src/modules/parts-orders/{orders,fulfilment}.ts`
 * and `outlets/service.ts#setDeliveryFees`. Money is the API's figures in
 * shillings, never a rate, never summed or subtracted here: a fully
 * refunded order keeps its money columns on the wire (PT8), and a partly
 * refunded order's `total` and `take_home` drop only once it settles, so
 * what shows is gated by the status.
 */

type O = Pick<ShopOrder, "status" | "fulfilment">;
const delivery = (o: Pick<ShopOrder, "fulfilment">) => o.fulfilment === "delivery";

/** The status in words, with a tone that is never the only signal. */
export function orderStatus(o: O): { tone: StatusTone; label: string } {
  const d = delivery(o);
  switch (o.status) {
    case "paid":
      return { tone: "pending", label: d ? "To send" : "To get ready" };
    case "in_progress":
      return { tone: "pending", label: d ? "Sent" : "Ready to collect" };
    case "ready":
      return { tone: "review", label: d ? "Delivered" : "Collected" };
    case "completed":
      return { tone: "verified", label: "Done" };
    case "problem":
      return { tone: "rejected", label: "Problem reported" };
    case "refunded":
      return { tone: "rejected", label: "Refunded to the customer" };
    case "cancelled":
      // `cancelUnsent` writes `refunded`; nothing sets this on a store order. Shown plainly.
      return { tone: "rejected", label: "Cancelled" };
  }
}

/**
 * The paid order's clock (`cancellable_from`, 3 days after payment): by
 * then, send it (or get it ready); after it, the customer may cancel
 * (`cancelUnsent`). Times in Nairobi.
 */
export function sendBy(o: O & Pick<ShopOrder, "cancellable_from">, now: Date = new Date()): string | null {
  if (o.status !== "paid" || !o.cancellable_from) return null;
  const d = delivery(o);
  if (new Date(o.cancellable_from).getTime() <= now.getTime()) return d ? "The customer can cancel this now. Send it." : "The customer can cancel this now. Get it ready.";
  return `${d ? "Send it by" : "Get it ready by"} ${nairobiTime(o.cancellable_from)}. After that the customer can cancel.`;
}

/** What the page says comes next, in the API's terms. */
export function nextStep(
  o: O & Pick<ShopOrder, "cancellable_from" | "auto_confirm_at" | "seller_answer_by" | "seller_disputed" | "items">,
  now: Date = new Date(),
): string {
  const d = delivery(o);
  switch (o.status) {
    case "paid":
      return [d ? "The customer has paid CRAL. Send the parts with your rider, then mark it sent." : "The customer has paid CRAL. Get the parts ready, then mark them ready to collect.", sendBy(o, now)]
        .filter(Boolean)
        .join(" ");
    case "in_progress":
      return d ? "Sent. Mark it delivered once the customer has the parts." : "Ready to collect. Mark it collected once the customer has the parts.";
    case "ready":
      return o.auto_confirm_at
        ? `Handed over. The customer can report a problem until ${nairobiTime(o.auto_confirm_at)}. If they report nothing, it confirms itself then.`
        : "Handed over. Waiting for the customer to confirm.";
    case "completed":
      return o.items.some((i) => i.status === "refunded") ? "Done. Some parts were refunded to the customer." : "Done.";
    case "problem": {
      if (o.seller_disputed) return "You told CRAL why you disagree. CRAL support decides and you'll get a notification.";
      const by = o.seller_answer_by;
      if (by && new Date(by).getTime() <= now.getTime()) {
        return "Your 48 hours to answer have passed, so CRAL decides. Until it does, you can still refund the parts or tell CRAL why not.";
      }
      const when = by ? ` by ${nairobiTime(by)}` : "";
      // `reportProblem`: not received covers every item, and nothing comes back.
      if (notReceivedOnly(o.items.filter((i) => i.status === "problem"))) {
        return `The customer says the order didn't arrive. Refund it, or tell CRAL why not${when}. After that CRAL decides.`;
      }
      return `The customer reported a problem. Refund the parts once they're back with you, or tell CRAL why not${when}. After that CRAL decides.`;
    }
    case "refunded":
      return "Refunded to the customer. Nothing from this order is paid to you.";
    case "cancelled":
      return "Cancelled.";
  }
}

/** Statuses whose `take_home` is what the shop keeps (the money is with CRAL, not refunded, no open problem). */
const KEEPS: ReadonlySet<ShopOrderStatus> = new Set(["paid", "in_progress", "ready", "completed"]);

export interface OrderMoney {
  /** [label, shillings] pairs, from API fields only. */
  rows: [string, string][];
  note: string | null;
}

/**
 * The order's money card, by status. Refunded: no figures (the API still
 * returns the snapshot). Problem: what was paid (`total` is unchanged
 * until it settles), no keep figure. Cancelled: nothing at all.
 */
export function orderMoney(o: O & Pick<ShopOrder, "total" | "take_home" | "delivery_fee" | "items">): OrderMoney | null {
  if (o.status === "cancelled") return null;
  if (o.status === "refunded") return { rows: [], note: "Refunded to the customer. Nothing from this order is paid to you." };
  const anyRefunded = o.items.some((i) => i.status === "refunded");
  if (o.status === "problem") {
    return {
      rows: [["Customer paid", formatKes(o.total.amount)]],
      note: `What you keep is set once the problem is settled.${anyRefunded ? " Some parts were already refunded to the customer." : ""}`,
    };
  }
  // A settled order with a refunded item: `settleIfDone` lowered `total` and `take_home` by the refunded lines.
  const rows: [string, string][] = [
    [o.status === "completed" && anyRefunded ? "Customer paid, after refunds" : "Customer paid", formatKes(o.total.amount)],
    ["You keep, after CRAL's service fee", formatKes(o.take_home.amount)],
  ];
  const fee = delivery(o) && o.delivery_fee.amount > 0;
  if (fee) rows.push(["Delivery fee", formatKes(o.delivery_fee.amount)]);
  return { rows, note: fee ? "What you keep includes the whole delivery fee." : null };
}

/** A row's money: what you keep while it counts; what was paid while a problem is open; nothing once refunded or cancelled. */
export function rowMoney(o: O & Pick<ShopOrder, "total" | "take_home">): string | null {
  if (KEEPS.has(o.status)) return `You keep ${formatKes(o.take_home.amount)}`;
  if (o.status === "problem") return `Paid ${formatKes(o.total.amount)}, held`;
  return null;
}

type Item = ShopOrder["items"][number];

/** An item's take-home: only while the order's keep shows, never on a refunded item. */
export function lineKeep(o: O, item: Pick<Item, "status" | "take_home">): Money | null {
  if (!KEEPS.has(o.status) || item.status === "refunded") return null;
  return item.take_home;
}

const REASONS: Record<string, string> = {
  wrong_part: "Wrong part",
  damaged: "Damaged",
  not_as_described: "Not as described",
  not_received: "Not received",
};

/** An item's state in words: refunded, or the customer's problem and reason. */
export function itemState(item: Pick<Item, "status" | "problem_reason">): string | null {
  if (item.status === "refunded") return "Refunded to the customer";
  if (item.status === "problem") return `Problem: ${REASONS[item.problem_reason ?? ""] ?? "reported"}`;
  return null;
}

export interface ShopOrderActions {
  /** "Mark it sent" / "Ready to collect" on a paid order. */
  sent: string | null;
  /** "Mark it delivered" / "Mark it collected" on a paid or in-progress order. */
  handedOver: string | null;
  /** The problem items the shop can refund; empty when it can't. */
  refundable: Item[];
  dispute: boolean;
}

/** What the page offers, mirroring the API's moves. Refund and dispute go once the shop has disputed (v1 parity). */
export function orderActions(o: O & Pick<ShopOrder, "seller_disputed" | "items">): ShopOrderActions {
  const d = delivery(o);
  const answering = o.status === "problem" && !o.seller_disputed;
  return {
    sent: o.status === "paid" ? (d ? "Mark it sent" : "Ready to collect") : null,
    handedOver: o.status === "paid" || o.status === "in_progress" ? (d ? "Mark it delivered" : "Mark it collected") : null,
    refundable: answering ? o.items.filter((i) => i.status === "problem") : [],
    dispute: answering,
  };
}

/** The toast after a move, from what the API tells the customer. */
export function movedWords(move: "sent" | "handedOver", o: O): string {
  if (move === "sent") return delivery(o) ? "Marked sent. The customer has been told it's on its way." : "Marked ready. The customer has been told they can collect.";
  return "Handed over. The customer has 72 hours to check the parts.";
}

/** The refund's line when we can't tell whether it landed (network, 5xx, no API envelope). */
export const REFUND_UNSURE = "We couldn't tell if it went through. Try again - it won't refund twice.";

/**
 * An error in words: the API's own message only for a refusal it explained
 * (a 4xx with its envelope); a network failure, a 5xx or a proxy's bare
 * 4xx (`unknown_error`) gets the plain fallback.
 */
export function apiWords(err: unknown, fallback = "Something went wrong. Try again."): string {
  if (err instanceof ApiClientError && err.status < 500 && err.code !== "unknown_error") return err.message;
  return fallback;
}

/** Every refundable item reported not received: nothing comes back, so no "back with you" words. */
export function notReceivedOnly(items: Pick<Item, "problem_reason">[]): boolean {
  return items.length > 0 && items.every((i) => i.problem_reason === "not_received");
}

// ---------------------------------------------------------------------
// Refund: one Idempotency-Key per attempt, bound to the picked items
// ---------------------------------------------------------------------

export interface RefundAttempt {
  ids: string[];
  key: string;
}

/**
 * The refund's attempt: the same picked items (in any order) keep the key,
 * so a retry after a lost response is replayed by the API, never a second
 * refund; other items (or no previous attempt, as when the sheet reopens)
 * get a new key.
 */
export function refundAttempt(ids: string[], prev: RefundAttempt | null, mint: () => string = () => `mer-refund-${crypto.randomUUID()}`): RefundAttempt {
  const sorted = [...new Set(ids)].sort();
  if (prev && prev.ids.length === sorted.length && prev.ids.every((id, i) => id === sorted[i])) return prev;
  return { ids: sorted, key: mint() };
}

/** The confirm sheet's lines about what follows, each from `refundItems` / `settleIfDone`. */
export function refundNotes(o: Pick<ShopOrder, "fulfilment" | "delivery_fee" | "items">, ids: string[]): string[] {
  const picked = new Set(ids);
  const notes = ["What you keep drops by these parts."];
  const everyItem = o.items.every((i) => i.status === "refunded" || picked.has(i.id));
  if (everyItem) {
    notes.push(
      delivery(o) && o.delivery_fee.amount > 0
        ? "Every part on this order is then refunded, so the delivery fee goes back too."
        : "Every part on this order is then refunded, so nothing from it is paid to you.",
    );
  } else if (o.items.some((i) => i.status === "problem" && !picked.has(i.id))) {
    notes.push("The order stays open until every reported part is settled.");
  }
  return notes;
}

/** After a failed refund and a re-read: did it land, did the order move on, or is it still open? */
export function refundOutcome(o: Pick<ShopOrder, "status" | "items">, ids: string[]): "done" | "moved" | "open" {
  const picked = o.items.filter((i) => ids.includes(i.id));
  if (picked.length > 0 && picked.every((i) => i.status === "refunded")) return "done";
  if (o.status !== "problem") return "moved";
  return "open";
}

// ---------------------------------------------------------------------
// The list
// ---------------------------------------------------------------------

export const ORDER_FILTERS: Array<{ key: ShopOrderFilter; label: string }> = [
  { key: "active", label: "Open" },
  // The API's `to_send` is paid and in progress: everything not yet handed over.
  { key: "to_send", label: "To hand over" },
  { key: "done", label: "Done" },
  { key: "all", label: "All" },
];

export const ORDER_EMPTY: Record<ShopOrderFilter, { title: string; body: string }> = {
  active: { title: "No open orders", body: "When a customer buys one of your products, the order shows here and you get a notification." },
  to_send: { title: "Nothing to hand over", body: "Paid orders you haven't handed over yet show here." },
  done: { title: "Nothing done yet", body: "Confirmed and refunded orders show here." },
  all: { title: "No orders yet", body: "When a customer buys one of your products, the order shows here and you get a notification." },
};

/** The list's count comes from the first page (the API counts the whole set on every page). */
export function orderPageCounts(pages: ShopOrderPage[] | undefined): ShopOrderPage["counts"] | undefined {
  return pages?.[0]?.counts;
}

/** "2 x Front brake pads, 1 x Oil filter". */
export function itemsLine(o: Pick<ShopOrder, "items">): string {
  return o.items.map((i) => `${i.qty} x ${i.title}`).join(", ");
}

// ---------------------------------------------------------------------
// Delivery fees (PT4): a fee, free, or doesn't deliver, per zone
// ---------------------------------------------------------------------

export type FeeMode = "fee" | "free" | "no";
export interface FeeDraft {
  mode: FeeMode;
  text: string;
}

/** The API's max (`DeliveryFeesSchema`): KES 1,000,000. */
const MAX_FEE_CENTS = 1_000_000 * 100;

/** A saved zone as the sheet starts it: null doesn't deliver, 0 free, else the fee with its cents. */
export function feeDraft(m: Money | null): FeeDraft {
  if (m === null) return { mode: "no", text: "" };
  if (m.amount === 0) return { mode: "free", text: "" };
  return { mode: "fee", text: shillingsText(m.amount) };
}

/** A zone's saved fee in words. */
export function feeWords(m: Money | null): string {
  if (m === null) return "Doesn't deliver";
  return m.amount === 0 ? "Free" : formatKes(m.amount);
}

/** One zone's Money to send, or the reason it can't be. An untouched zone sends what was saved, unchanged. */
export function zoneFee(d: FeeDraft, current: Money | null): { ok: true; value: Money | null } | { ok: false; error: string } {
  const was = feeDraft(current);
  if (d.mode === was.mode && d.text === was.text) return { ok: true, value: current };
  if (d.mode === "no") return { ok: true, value: null };
  if (d.mode === "free") return { ok: true, value: { amount: 0, currency: "KES" } };
  if (!d.text.trim()) return { ok: false, error: "Enter the fee, or pick Free delivery or Doesn't deliver." };
  const cents = parseShillings(d.text);
  if (cents === null) return { ok: false, error: "Enter the fee in shillings, like 300 or 250.50." };
  if (cents === 0) return { ok: false, error: "Pick Free delivery for no fee." };
  if (cents > MAX_FEE_CENTS) return { ok: false, error: "The most a delivery fee can be is KES 1,000,000." };
  return { ok: true, value: { amount: cents, currency: "KES" } };
}

export type DeliveryFeesBody = { delivery_in_county: Money | null; delivery_elsewhere: Money | null };

/** The `PUT .../delivery-fees` body, or each zone's error. */
export function deliveryFeeBody(
  drafts: { in_county: FeeDraft; elsewhere: FeeDraft },
  current: { in_county: Money | null; elsewhere: Money | null },
): { ok: true; body: DeliveryFeesBody } | { ok: false; errors: { in_county?: string; elsewhere?: string } } {
  const a = zoneFee(drafts.in_county, current.in_county);
  const b = zoneFee(drafts.elsewhere, current.elsewhere);
  if (a.ok && b.ok) return { ok: true, body: { delivery_in_county: a.value, delivery_elsewhere: b.value } };
  return { ok: false, errors: { ...(a.ok ? {} : { in_county: a.error }), ...(b.ok ? {} : { elsewhere: b.error }) } };
}
