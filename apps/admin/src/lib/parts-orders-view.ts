import { formatKes } from "@cral/ui/v2";
import type { FactRow } from "./orders-view.js";
import type { AdminStoreOrder, StoreOrderStatus } from "./parts-api.js";
import type { FilterOption, QueueFlag, QueueItem, StatusView } from "./queue-view.js";
import { nairobiDate, nairobiDateTime } from "./review-cases.js";
import { canConfirm } from "./review-view.js";

/**
 * Ops parts store orders, Phase 7 O3c: pure rules, so they are tested
 * without a DOM. Every figure is one the API sent, through `formatKes`:
 * nothing is summed or derived here, never a percentage, never a deposit.
 * The API keeps `total`, `commission` and `take_home` unchanged on a
 * refunded or cancelled order, and lowers them only when an order
 * completes with refunded parts, so the labels follow the status.
 */

export type StoreItem = AdminStoreOrder["items"][number];
export type StoreFilter = "problem" | "paid" | "ready" | "completed" | "refunded" | "all";

/** v1's filter keys and labels, in v1's order. */
export const STORE_FILTERS: FilterOption<StoreFilter>[] = [
  { key: "problem", label: "Problems" },
  { key: "paid", label: "Paid" },
  { key: "ready", label: "Handed over" },
  { key: "completed", label: "Completed" },
  { key: "refunded", label: "Refunded" },
  { key: "all", label: "All" },
];

export const STORE_NOUN = { one: "parts order", many: "parts orders" };

const STATUS_VIEW: Record<StoreOrderStatus, StatusView> = {
  paid: { tone: "pending", label: "Paid" },
  in_progress: { tone: "review", label: "Sent" },
  ready: { tone: "review", label: "Handed over" },
  completed: { tone: "verified", label: "Completed" },
  problem: { tone: "rejected", label: "Problem" },
  cancelled: { tone: "neutral", label: "Cancelled" },
  refunded: { tone: "neutral", label: "Refunded" },
};

/** v1's badge words in sentence case; `in_progress` on a pickup is ready to collect, not sent. */
export function storeStatusView(o: Pick<AdminStoreOrder, "status" | "fulfilment">): StatusView {
  const base = STATUS_VIEW[o.status];
  return o.status === "in_progress" && o.fulfilment === "pickup" ? { ...base, label: "Ready to collect" } : base;
}

type ShopAnswer = Pick<AdminStoreOrder, "status" | "seller_disputed" | "waiting_for_shop" | "seller_answer_by">;

/** Where the shop's 48 hours stand on an open problem, from the API's own flags; null on any other order. */
export function shopAnswer(o: ShopAnswer): QueueFlag | null {
  if (o.status !== "problem") return null;
  if (o.seller_disputed) return { words: "Shop disputes", tone: "rejected" };
  if (o.waiting_for_shop) return { words: "Waiting for the shop", tone: "pending" };
  return { words: o.seller_answer_by ? "Shop's 48 hours are up" : "Waiting on CRAL", tone: "rejected" };
}

/** Where the order stands, for the dock. */
export function storeStatusWords(o: ShopAnswer & Pick<AdminStoreOrder, "fulfilment">): string {
  const delivery = o.fulfilment === "delivery";
  const words: Record<StoreOrderStatus, string> = {
    paid: delivery ? "Paid. The shop hasn't sent it yet." : "Paid. Not ready to collect yet.",
    in_progress: delivery ? "Sent, on its way to the customer." : "Waiting for the customer to collect it.",
    ready: "Handed over. Waiting for the customer to confirm.",
    completed: "Completed.",
    problem: o.seller_disputed
      ? "The shop disputes it. Waiting on CRAL to settle it."
      : o.waiting_for_shop
        ? "Waiting for the shop's answer. You can settle it sooner."
        : o.seller_answer_by
          ? "The shop's 48 hours are up. Waiting on CRAL to settle it."
          : "Waiting on CRAL to settle it.",
    cancelled: "Cancelled.",
    refunded: "Closed with a refund.",
  };
  return words[o.status];
}

// ---------------------------------------------------------------------
// Money
// ---------------------------------------------------------------------

const someRefunded = (o: Pick<AdminStoreOrder, "items">) => o.items.some((i) => i.status === "refunded");

/**
 * How an order's money may be described. `closed`: refunded, cancelled or
 * with no `paid_at`, so its figures are only a record. `after_refunds`:
 * completed with a refunded part, where the API has already taken that
 * part off every figure. `paid`: nothing taken off yet.
 */
export function storeMoneyState(o: Pick<AdminStoreOrder, "status" | "paid_at" | "items">): "paid" | "after_refunds" | "closed" {
  if (o.status === "refunded" || o.status === "cancelled" || !o.paid_at) return "closed";
  return o.status === "completed" && someRefunded(o) ? "after_refunds" : "paid";
}

/** The list's figure: `total` with words that are true for the status. */
export function storeRowMoney(o: Pick<AdminStoreOrder, "status" | "paid_at" | "items" | "total">): string {
  const figure = formatKes(o.total.amount);
  const state = storeMoneyState(o);
  if (state === "paid") return `Paid ${figure}`;
  return state === "after_refunds" ? `${figure} after refunds` : `Order total ${figure}`;
}

/** The money panel: the API's own figures, labelled by status; commission in shillings, Ops only. A pickup has no delivery fee. */
export function storeMoneyRows(o: AdminStoreOrder): FactRow[] {
  const state = storeMoneyState(o);
  const part = o.status === "problem" && someRefunded(o);
  const label =
    state === "closed"
      ? { total: "Order total", commission: "CRAL commission on record (Ops only)", net: "Shop's share on record" }
      : {
          total: state === "paid" ? "Paid by the customer" : "Order total after refunds",
          commission: part ? "CRAL commission before refunds (Ops only)" : "CRAL commission (Ops only)",
          net: o.status === "completed" ? "Shop keeps" : part ? "Shop's share before refunds" : o.status === "problem" ? "Shop's share if you release every part" : "Shop's share",
        };
  const rows: FactRow[] = [{ label: label.total, value: formatKes(o.total.amount) }];
  if (o.delivery_fee.amount > 0) rows.push({ label: "Delivery fee, in that total", value: formatKes(o.delivery_fee.amount) });
  rows.push({ label: label.commission, value: formatKes(o.commission.amount) }, { label: label.net, value: formatKes(o.take_home.amount) });
  return rows;
}

/** What the figures leave out, or none. */
export function storeMoneyFoot(o: Pick<AdminStoreOrder, "status" | "items">): string | undefined {
  if (o.status === "refunded") return "These figures are from before the refund. What was sent back isn't shown here.";
  if (o.status === "cancelled") return "These figures are from the order. Any refund isn't shown here.";
  if (!someRefunded(o)) return undefined;
  return o.status === "problem"
    ? "These figures still count the parts already refunded. If any part is released, they come off once the order is settled."
    : "Refunded parts are off these figures. What was sent back isn't shown here.";
}

// ---------------------------------------------------------------------
// List
// ---------------------------------------------------------------------

const join = (parts: Array<string | null | undefined | false>) => parts.filter((p): p is string => Boolean(p)).join(", ");

export const itemTitle = (i: Pick<StoreItem, "qty" | "title">): string => `${i.qty} x ${i.title}`;

/** One row, one link named in full. */
export function storeItem(o: AdminStoreOrder): QueueItem {
  const status = storeStatusView(o);
  const title = o.items.map(itemTitle).join(", ");
  const sub = o.shop?.name ?? "Shop not on file";
  const side = `Ordered ${nairobiDate(o.created_at)}`;
  const answer = shopAnswer(o);
  const meta = storeRowMoney(o);
  return {
    id: o.id,
    to: `/parts-orders/${o.id}`,
    name: join([`${o.ref} ${title}`, sub, side, answer?.words, meta, status.label]),
    title,
    reg: o.ref,
    sub,
    side,
    flags: answer ? [answer] : [],
    meta,
    status,
  };
}

// ---------------------------------------------------------------------
// Case
// ---------------------------------------------------------------------

export function storeHeading(o: Pick<AdminStoreOrder, "shop">): string {
  return o.shop ? `Parts from ${o.shop.name}` : "Parts order";
}

/** v1's facts: the customer, the shop and how the parts reach the customer. */
export function storeOrderRows(o: AdminStoreOrder): FactRow[] {
  return [
    { label: "Customer", value: join([o.customer.name, o.customer.phone]) || "Not on file" },
    { label: "Shop", value: o.shop ? join([o.shop.name, o.shop.county]) : "Not on file" },
    { label: "How it gets there", value: o.fulfilment === "pickup" ? "Collected at the shop" : o.delivery_county ? `Delivery to ${o.delivery_county}` : "Delivery" },
  ];
}

/** What happened and when (Nairobi). */
export function storeTimeline(o: Pick<AdminStoreOrder, "created_at" | "paid_at" | "ready_at" | "completed_at">): FactRow[] {
  const steps: Array<[string, string | null]> = [
    ["Order placed", o.created_at],
    ["Payment received", o.paid_at],
    ["Handed over", o.ready_at],
    ["Completed", o.completed_at],
  ];
  return steps.flatMap(([label, at]) => (at ? [{ label, value: nairobiDateTime(at) }] : []));
}

/** The problem while it waits, or how it was settled after; null when none was reported. */
export function storeProblem(o: AdminStoreOrder): { title: string; rows: FactRow[]; foot?: string } | null {
  const open = o.status === "problem";
  if (!open && !o.problem_note && !o.seller_dispute_note && !o.resolution_note) return null;
  const rows: FactRow[] = [];
  if (o.problem_note || open) rows.push({ label: "The customer said", value: o.problem_note ?? "No note given" });
  if (o.seller_dispute_note) rows.push({ label: "The shop said", value: o.seller_dispute_note });
  if (o.waiting_for_shop && o.seller_answer_by) rows.push({ label: "The shop can refund or dispute until", value: nairobiDateTime(o.seller_answer_by) });
  if (o.resolution_note) rows.push({ label: "Ops note", value: o.resolution_note });
  if (!open) return { title: "Problem and how it was settled", rows };
  return {
    title: "The customer reported a problem",
    rows,
    foot: someRefunded(o)
      ? "The money for the other parts stays with CRAL until it's settled. Speak to both sides first."
      : "The money stays with CRAL until it's settled. Speak to both sides first.",
  };
}

const REASON: Record<string, string> = {
  wrong_part: "Wrong part",
  damaged: "Damaged",
  not_as_described: "Not as described",
  not_received: "Not received",
};

/** One line's state in words, v1's: refunded, or the problem and what was said; null when nothing is wrong. */
export function itemState(i: Pick<StoreItem, "status" | "problem_reason" | "problem_note">): string | null {
  if (i.status === "refunded") return "Refunded";
  if (i.status === "ok") return null;
  const reason = (i.problem_reason && REASON[i.problem_reason]) || "Reported";
  return `Problem: ${reason}${i.problem_note ? `, "${i.problem_note}"` : ""}`;
}

/** One line's money: the API's line, and its commission in shillings (Ops only), which CRAL doesn't take on a refunded one. */
export function itemMoney(i: Pick<StoreItem, "line" | "commission" | "status">): { line: string; commission: string } {
  const label = i.status === "refunded" ? "CRAL commission on record, not taken (Ops only)" : "CRAL commission on this line (Ops only)";
  return { line: formatKes(i.line.amount), commission: `${label}: ${formatKes(i.commission.amount)}` };
}

// ---------------------------------------------------------------------
// Settle
// ---------------------------------------------------------------------

export function togglePick(picked: string[], id: string): string[] {
  return picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id];
}

/** The picks still worth sending, in the order they were ticked: a part the shop refunded meanwhile drops out. */
export function livePick(items: StoreItem[], picked: string[]): string[] {
  return picked.filter((id) => items.some((i) => i.id === id && i.status === "problem"));
}

/**
 * What settling does to each line, as the API does it (`opsResolve`):
 * ticked problem parts are refunded, the other problem parts released,
 * and a part refunded earlier is left alone. `all`: every part on the
 * order then reads refunded, the one case where the API closes it as
 * refunded and the delivery fee goes back (`settleIfDone`).
 */
export function settlePlan(items: StoreItem[], picked: string[]) {
  const refund = items.filter((i) => i.status === "problem" && picked.includes(i.id));
  const already = items.filter((i) => i.status === "refunded");
  return {
    refund,
    release: items.filter((i) => i.status === "problem" && !picked.includes(i.id)),
    already,
    all: refund.length + already.length === items.length,
  };
}

export type SettlePlan = ReturnType<typeof settlePlan>;

/** What becomes of the order. */
export function settleOutcomeWords(plan: Pick<SettlePlan, "refund" | "already" | "all">): string {
  if (plan.all) return "The order closes as refunded and the shop isn't paid for it.";
  if (plan.refund.length + plan.already.length === 0) return "The order completes and joins the shop's next payout run.";
  return "The order completes without the refunded parts, and the rest joins the shop's next payout run.";
}

/** The delivery fee, by the API's rule; null with no fee (a pickup) or nothing refunded. */
export function settleFeeWords(plan: Pick<SettlePlan, "refund" | "already" | "all">, fee: AdminStoreOrder["delivery_fee"]): string | null {
  if (fee.amount <= 0) return null;
  if (plan.all) return `Every part is refunded, so the delivery fee (${formatKes(fee.amount)}) is due back too.`;
  return plan.refund.length + plan.already.length > 0 ? "The delivery fee isn't refunded: that happens only when every part is." : null;
}

/** The API caps or skips a refund, so the lines' amounts are not a promise of what goes back. */
export const REFUND_CAP_WORDS = "Refunds go to the M-Pesa number that paid, and never add up to more than that payment. What goes back can be less than shown here.";

const parts = (n: number) => `${n} ${n === 1 ? "part" : "parts"}`;

export function settleCta(refunds: number): string {
  return refunds ? `Refund ${parts(refunds)} and settle` : "Release to the shop and settle";
}

/** The dock's line on what is ticked so far. */
export function pickWords(refunds: number): string {
  return refunds ? `${parts(refunds)} ticked to refund.` : "No parts ticked: settling releases every reported part to the shop.";
}

/** The API's own note limits (`ResolveSchema`). */
export const STORE_NOTE_MIN = 3;
export const STORE_NOTE_MAX = 2000;

/** v1's rule (a note of at least 3 characters) plus online and not busy. */
export function canSettleStore({ busy, online, note }: { busy: boolean; online: boolean; note: string }): boolean {
  return note.trim().length >= STORE_NOTE_MIN && canConfirm({ pending: busy, online, note, noteRequired: true });
}

/** A lost answer may still have settled the order, so this never says it failed. */
export const STORE_SETTLE_FAILED_WORDS = "We couldn't confirm that. Check where the order stands before trying again.";

/** The read behind the settle sheet failed. Nothing was sent. */
export const SETTLE_CHECK_FAILED_WORDS = "We couldn't check where the order stands, so nothing was settled. Try again.";

/**
 * After a failed settle, from the status the order has when read again
 * (null: that read failed too). Only one known to have left `problem` is
 * settled (by the lost answer, someone else, or the shop's own refund);
 * anything else keeps the alert, the ticks and the note.
 */
export function afterStoreSettleFailure(status: StoreOrderStatus | null): { settled: true; words: string } | { settled: false } {
  if (status === null || status === "problem") return { settled: false };
  if (status === "refunded") return { settled: true, words: "Already settled: the order closed as refunded." };
  return { settled: true, words: status === "completed" ? "Already settled: the order is completed." : "Already settled." };
}

/**
 * The settle sheet is open and the order, as last read, has left
 * `problem`: the words to close it with. Null leaves it alone (closed, a
 * settle on its way has its own answer, or the problem is still open).
 */
export function sheetClosedWords({ open, pending, status }: { open: boolean; pending: boolean; status: StoreOrderStatus | null }): string | null {
  if (!open || pending) return null;
  const after = afterStoreSettleFailure(status);
  return after.settled ? after.words : null;
}

export const storeSettledToast = (status: StoreOrderStatus): string =>
  status === "refunded" ? "Settled: the order closed as refunded." : "Settled: the order is completed.";
