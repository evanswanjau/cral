import { formatKes } from "@cral/ui/v2";
import { CONDITION_LABELS, orderTitle, type AdminGarageOrder, type AdminOrderQuote, type GarageOrderStatus, type OrderKind } from "./garage-orders-api.js";
import type { FactRow } from "./orders-view.js";
import type { FilterOption, Noun, QueueItem, StatusView } from "./queue-view.js";
import { nairobiDate, nairobiDateTime } from "./review-cases.js";
import { canConfirm } from "./review-view.js";

/**
 * Ops garage jobs (and spare-parts orders made from a quote), Phase 7 O3b:
 * pure rules, so they are tested without a DOM. Every figure is one the
 * API sent, through `formatKes`: nothing is summed or derived here, never
 * a percentage, never a deposit. The API keeps `total`, `commission` and
 * `merchant_net` unchanged when a job is refunded or cancelled, so the
 * labels follow the status: no "keeps" and no "paid" on those.
 */

export type GarageFilter = GarageOrderStatus | "all";
export type GarageKindFilter = OrderKind | "all";
export type SettleOutcome = "release" | "refund";

/** v1's filter keys and labels, in v1's order. */
export const GARAGE_FILTERS: FilterOption<GarageFilter>[] = [
  { key: "problem", label: "Problems" },
  { key: "ready", label: "Ready" },
  { key: "in_progress", label: "In progress" },
  { key: "paid", label: "Paid, not started" },
  { key: "awaiting_payment", label: "Awaiting payment" },
  { key: "completed", label: "Completed" },
  { key: "refunded", label: "Refunded" },
  { key: "all", label: "All" },
];

export const GARAGE_KINDS: FilterOption<GarageKindFilter>[] = [
  { key: "all", label: "Garage and parts" },
  { key: "service", label: "Garage" },
  { key: "part", label: "Parts" },
];

export const GARAGE_NOUN: Record<GarageKindFilter, Noun> = {
  all: { one: "job or order", many: "jobs and orders" },
  service: { one: "garage job", many: "garage jobs" },
  part: { one: "parts order", many: "parts orders" },
};

const STATUS_VIEW: Record<GarageOrderStatus, StatusView> = {
  problem: { tone: "rejected", label: "Problem raised" },
  awaiting_payment: { tone: "pending", label: "Awaiting payment" },
  paid: { tone: "review", label: "Paid, not started" },
  in_progress: { tone: "review", label: "In progress" },
  ready: { tone: "review", label: "Ready, awaiting confirm" },
  completed: { tone: "verified", label: "Completed" },
  refunded: { tone: "neutral", label: "Refunded" },
  cancelled: { tone: "neutral", label: "Cancelled" },
};

/** v1's badge words in sentence case; a parts order has its own for three of them. */
export function garageStatusView(o: Pick<AdminGarageOrder, "kind" | "status" | "fulfilment">): StatusView {
  const base = STATUS_VIEW[o.status];
  if (o.kind !== "part") return base;
  if (o.status === "problem") return { ...base, label: "Wrong part disputed" };
  if (o.status === "ready") return { ...base, label: `${o.fulfilment === "fitted" ? "Fitted" : "Delivered"}, awaiting confirm` };
  if (o.status === "paid") return { ...base, label: "Paid, not handed over" };
  return base;
}

/** Who did the work: the API calls a parts seller a dealer (`WORDS` in `garage/orders.ts`). */
export function businessWord(kind: OrderKind): "garage" | "dealer" {
  return kind === "part" ? "dealer" : "garage";
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Where the job stands, for the dock. */
export function garageStatusWords(o: Pick<AdminGarageOrder, "kind" | "status">): string {
  const who = businessWord(o.kind);
  const words: Record<GarageOrderStatus, string> = {
    awaiting_payment: "Waiting for the customer's payment.",
    paid: o.kind === "part" ? "Paid. The dealer hasn't handed it over yet." : "Paid. The garage hasn't started yet.",
    in_progress: `The ${who} is working on it.`,
    ready: "Waiting for the customer to confirm.",
    completed: "Completed.",
    problem: "Waiting on CRAL to settle it.",
    cancelled: "Cancelled by the customer.",
    refunded: "Settled with a refund.",
  };
  return words[o.status];
}

// ---------------------------------------------------------------------
// Money
// ---------------------------------------------------------------------

/**
 * How a job's money may be described. `paid` only with the API's
 * `paid_at`; a refunded or cancelled job is `closed` whatever its
 * timestamps say (its figures are what the quotes recorded).
 */
export function garageMoneyState(o: Pick<AdminGarageOrder, "status" | "paid_at">): "unpaid" | "paid" | "closed" {
  if (o.status === "refunded" || o.status === "cancelled") return "closed";
  if (o.status === "awaiting_payment") return "unpaid";
  return o.paid_at ? "paid" : "closed";
}

/** The list's figure: `total` with words that are true for the status. */
export function garageRowMoney(o: Pick<AdminGarageOrder, "status" | "paid_at" | "total">): string {
  const figure = formatKes(o.total.amount);
  const state = garageMoneyState(o);
  if (state === "paid") return `Paid ${figure}`;
  return state === "unpaid" ? `${figure}, not paid` : `Order total ${figure}`;
}

const PROMPT_WORDS: Record<string, string> = {
  pending: "Sent, waiting for the customer",
  success: "Went through",
  failed: "Failed",
  cancelled: "Cancelled",
  expired: "Expired",
};

/** The latest M-Pesa prompt: its state, its own amount, the receipt and why it failed. */
export function promptWords(p: NonNullable<AdminGarageOrder["payment"]>): string {
  return [PROMPT_WORDS[p.status] ?? p.status, formatKes(p.amount.amount), p.receipt, p.failure_reason].filter(Boolean).join(", ");
}

/** The money panel: the API's own figures, labelled by status; commission in shillings, Ops only. */
export function garageMoneyRows(o: AdminGarageOrder): FactRow[] {
  const who = cap(businessWord(o.kind));
  const total = formatKes(o.total.amount);
  const commission = formatKes(o.commission.amount);
  const net = formatKes(o.merchant_net.amount);
  const state = garageMoneyState(o);
  let rows: FactRow[];
  if (state === "paid") {
    rows = [
      { label: "Paid by the customer", value: total },
      { label: "CRAL commission (Ops only)", value: commission },
      { label: o.status === "problem" ? `${who} keeps if you release it` : `${who} keeps`, value: net },
    ];
  } else if (state === "unpaid") {
    rows = [
      { label: "Order total (not paid)", value: total },
      { label: "CRAL commission once paid (Ops only)", value: commission },
      { label: `${who} would keep`, value: net },
    ];
  } else {
    rows = [
      { label: "Order total", value: total },
      { label: "CRAL commission on record (Ops only)", value: commission },
      { label: `${who}'s share on record`, value: net },
    ];
  }
  if (o.amount_due) rows.push({ label: "Due now", value: formatKes(o.amount_due.amount) });
  if (o.payment) rows.push({ label: "Latest M-Pesa prompt", value: promptWords(o.payment) });
  return rows;
}

/** The line under a closed job's money, or none. */
export function garageMoneyFoot(status: GarageOrderStatus): string | undefined {
  if (status === "refunded") return "These figures are from before the refund. What was sent back isn't shown here.";
  if (status === "cancelled") return "These figures are from the quote. A payment that arrived after it closed is due back to the customer; that refund isn't shown here.";
  return undefined;
}

// ---------------------------------------------------------------------
// List
// ---------------------------------------------------------------------

const join = (parts: Array<string | null | undefined | false>) => parts.filter((p): p is string => Boolean(p)).join(", ");

/** One row, one link named in full. "Raised" on the problem filter, else "Opened", as v1. */
export function garageItem(o: AdminGarageOrder, filter: GarageFilter): QueueItem {
  const status = garageStatusView(o);
  const title = orderTitle(o);
  const sub = join([o.outlet ? `${o.outlet.name}, ${o.outlet.county}` : cap(businessWord(o.kind)), o.car?.plate, o.customer_first_name]);
  const side = filter === "problem" && o.problem_raised_at ? `Raised ${nairobiDate(o.problem_raised_at)}` : `Opened ${nairobiDate(o.created_at)}`;
  const meta = garageRowMoney(o);
  return {
    id: o.id,
    to: `/garage-orders/${o.id}`,
    name: [`${o.ref} ${title}`, sub, side, meta, status.label].join(", "),
    title,
    reg: o.ref,
    sub,
    side,
    flags: [],
    meta,
    status,
  };
}

// ---------------------------------------------------------------------
// Case
// ---------------------------------------------------------------------

const carName = (c: NonNullable<AdminGarageOrder["car"]>) => `${c.year} ${c.make} ${c.model}`;

/** "Servicing, 2015 Toyota Axio". */
export function garageHeading(o: Pick<AdminGarageOrder, "kind" | "service_type" | "part_name" | "car">): string {
  return join([orderTitle(o), o.car && carName(o.car)]);
}

export function garageJobRows(o: AdminGarageOrder): FactRow[] {
  const rows: FactRow[] = [
    { label: "Customer", value: `${o.customer_first_name ?? "Not given"}, ${o.customer_phone ?? "no phone on file"}` },
    { label: "Car", value: o.car ? `${carName(o.car)}, ${o.car.plate}` : "Not on file" },
    { label: cap(businessWord(o.kind)), value: o.outlet ? `${o.outlet.name}, ${o.outlet.address}, ${o.outlet.county}` : "Not on file" },
  ];
  if (o.description) rows.push({ label: "What the customer asked for", value: o.description });
  if (o.kind === "part") {
    const part = join([
      o.part_condition && CONDITION_LABELS[o.part_condition],
      o.fulfilment === "fitted" ? "fitted at the dealer" : o.fulfilment === "delivered" ? `delivered to ${o.delivery_address ?? "the customer"}` : null,
    ]);
    if (part) rows.push({ label: "The part", value: part });
  }
  return rows;
}

/** The customer's problem while it waits, or how it was settled after; null when none was raised. */
export function garageProblem(o: AdminGarageOrder): { title: string; rows: FactRow[]; foot?: string } | null {
  if (o.status === "problem") {
    const rows: FactRow[] = [{ label: "The customer said", value: o.problem_note ?? "No note given" }];
    if (o.problem_raised_at) rows.push({ label: "Raised", value: nairobiDateTime(o.problem_raised_at) });
    return {
      title: o.kind === "part" ? "The customer says it's the wrong part" : "The customer raised a problem",
      rows,
      foot: `The money stays with CRAL until you settle it. Speak to both sides first: the customer on ${o.customer_phone ?? "the number on their account"}, the ${businessWord(o.kind)} through its merchant file.`,
    };
  }
  if (!o.problem_note) return null;
  const rows: FactRow[] = [{ label: "The customer said", value: o.problem_note }];
  if (o.resolution_note) rows.push({ label: "Ops note", value: o.resolution_note });
  return { title: "Problem and how it was settled", rows };
}

/** v1's set: paid, accepted, or still with the customer. */
export function garageQuotes(o: Pick<AdminGarageOrder, "quotes">): AdminOrderQuote[] {
  return o.quotes.filter((q) => q.paid_at || q.status === "accepted" || q.status === "sent");
}

const QUOTE_STATE: Record<AdminOrderQuote["status"], string> = {
  sent: "Sent, waiting on the customer",
  accepted: "Accepted, no payment yet",
  declined: "Declined by the customer",
  withdrawn: "Withdrawn",
  superseded: "Not picked",
};

/**
 * One quote's state. Extra work can only be answered or paid for while the
 * job is in progress (the API's own checks), so on any other job an open
 * one waits on nobody.
 */
export function garageQuoteWords(q: AdminOrderQuote, status: GarageOrderStatus): string {
  if (q.paid_at) return `Payment received ${nairobiDateTime(q.paid_at)}`;
  const open = status === "in_progress" || (q.kind === "original" && status === "awaiting_payment");
  if (q.status === "sent") return !open ? "Sent, never answered" : q.expired ? "Sent, now expired" : QUOTE_STATE.sent;
  if (q.status === "accepted" && !open) return "Accepted, not paid into this job";
  return QUOTE_STATE[q.status];
}

export const garageQuoteTitle = (q: Pick<AdminOrderQuote, "kind">): string => (q.kind === "original" ? "The quote accepted" : "Extra work");

const LINE_LABELS: Record<string, string> = { part: "Part", labour: "Labour", delivery: "Delivery", other: "Other" };

/** A quote's lines as the API sent them, then its own total (never a sum made here). */
export function garageQuoteRows(q: AdminOrderQuote): FactRow[] {
  return [
    ...q.lines.map((l) => ({ label: `${LINE_LABELS[l.kind] ?? l.kind}: ${l.description}`, value: formatKes(l.amount.amount) })),
    { label: `Total, ${q.days_needed} ${q.days_needed === 1 ? "day" : "days"}`, value: formatKes(q.total.amount) },
  ];
}

export function garageQuoteFoot(q: Pick<AdminOrderQuote, "commission">): string | undefined {
  return q.commission ? `CRAL commission on this quote (Ops only): ${formatKes(q.commission.amount)}` : undefined;
}

const COMPLETED_BY: Record<"customer" | "auto" | "ops", string> = {
  customer: "Completed, confirmed by the customer",
  auto: "Completed by itself, 72 h after ready",
  ops: "Completed, released by Ops",
};

/** What happened and when (Nairobi), in v1's order. */
export function garageTimeline(o: AdminGarageOrder): FactRow[] {
  const steps: Array<[string, string | null]> = [
    ["Quote accepted", o.created_at],
    ["Payment received", o.paid_at],
    [`${cap(businessWord(o.kind))} started`, o.started_at],
    [o.kind === "part" ? "Dealer handed it over" : "Garage marked ready", o.ready_at],
    ["Problem raised", o.problem_raised_at],
    ["Settled by Ops", o.resolved_at],
    [o.confirmed_by ? COMPLETED_BY[o.confirmed_by] : "Completed", o.completed_at],
    ["Cancelled by the customer", o.cancelled_at],
    ["Confirms itself if the customer says nothing", o.auto_confirm_at],
  ];
  return steps.flatMap(([label, at]) => (at ? [{ label, value: nairobiDateTime(at) }] : []));
}

// ---------------------------------------------------------------------
// Settle
// ---------------------------------------------------------------------

/** The API's own note limits (`ResolveSchema`). */
export const SETTLE_NOTE_MIN = 5;
export const SETTLE_NOTE_MAX = 2000;

export function settleChoices(o: Pick<AdminGarageOrder, "kind">): Array<{ key: SettleOutcome; label: string; cta: string }> {
  return [
    { key: "release", label: `Release to the ${businessWord(o.kind)}`, cta: "Release the money" },
    { key: "refund", label: "Refund the customer", cta: "Send the refund" },
  ];
}

/**
 * What the picked outcome does. Release names the API's `merchant_net`.
 * Refund names no figure: what goes back can be more or less than the
 * order total (a duplicate payment, or one already sent back, which the
 * API skips).
 */
export function settlePoint(o: Pick<AdminGarageOrder, "kind" | "merchant_net">, outcome: SettleOutcome): string {
  const who = businessWord(o.kind);
  return outcome === "release"
    ? `The job completes and the ${who} is paid ${formatKes(o.merchant_net.amount)} in its next payout run.`
    : `The customer's payments on this job go back to the M-Pesa number each came from. Any already sent back isn't sent again. The ${who} isn't paid for this job.`;
}

/** v1's rule (an outcome, and a note of at least 5 characters) plus online and not busy. */
export function canSettle({ busy, online, outcome, note }: { busy: boolean; online: boolean; outcome: SettleOutcome | null; note: string }): boolean {
  return outcome !== null && note.trim().length >= SETTLE_NOTE_MIN && canConfirm({ pending: busy, online, note, noteRequired: true });
}

/** A lost answer may still have settled the job, so this never says it failed. */
export const SETTLE_FAILED_WORDS = "We couldn't confirm that. Check where the job stands before trying again.";

/** A job someone (or a lost answer) already settled, by what the API now says it is. */
export function alreadySettledWords(status: GarageOrderStatus): string {
  if (status === "completed") return "Already settled: released.";
  if (status === "refunded") return "Already settled: refunded.";
  return "Already settled.";
}

/**
 * After a failed settle, from the status the job has when read again
 * (null: that read failed too). Only a job known to have left `problem`
 * is settled; anything else keeps the alert, the outcome and the note.
 */
export function afterSettleFailure(status: GarageOrderStatus | null): { settled: true; words: string } | { settled: false } {
  return status !== null && status !== "problem" ? { settled: true, words: alreadySettledWords(status) } : { settled: false };
}

export const settledToast = (status: GarageOrderStatus): string => (status === "refunded" ? "Settled as a refund." : "Settled and released.");
