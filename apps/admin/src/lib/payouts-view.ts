import { formatKes } from "@cral/ui/v2";
import { canOpenOps, type OpsViewer } from "@cral/types/src/ops-access";
import { OPS_MENU } from "../components/console/ops-menu.js";
import { ApiClientError } from "./api.js";
import type { FactRow } from "./orders-view.js";
import type { PayoutAttempt, PayoutRunDetail, PayoutRunItem, PayoutRunStatus } from "./payouts-api.js";
import type { FilterOption, QueueItem, StatusView } from "./queue-view.js";
import { nairobiDate, nairobiDateTime } from "./review-cases.js";

/**
 * Ops payout runs, Phase 7 O4: pure rules, so they are tested without a
 * DOM. Every figure is one the API sent, through `formatKes`: nothing is
 * summed or taken off here, commission in shillings only. Nothing here
 * says money was sent, refused or stayed put unless the API's status
 * proves it: a failed attempt may still have gone (docs/decisions/
 * payments.md, the payout owner items).
 */

export type PayoutFilter = "open" | "processing" | "paid" | "all";
export type PayoutLine = PayoutRunDetail["lines"][number];

const FILTERS: Array<FilterOption<PayoutFilter> & { of?: PayoutRunStatus[] }> = [
  { key: "open", label: "Needs action", of: ["scheduled", "failed"] },
  { key: "processing", label: "Sending", of: ["processing"] },
  { key: "paid", label: "Paid" },
  { key: "all", label: "All" },
];

/** v1's filters; its counts (the API's, whole-set) only on the two that wait, and only above 0. */
export function payoutFilters(counts: Record<PayoutRunStatus, number> | undefined): FilterOption<PayoutFilter>[] {
  return FILTERS.map(({ key, label, of }) => {
    const n = of && counts ? of.reduce((t, s) => t + (counts[s] ?? 0), 0) : 0;
    return n > 0 ? { key, label, count: n } : { key, label };
  });
}

/** The API's order per filter (`listRuns`). */
export const payoutOrder = (filter: PayoutFilter): string => (filter === "paid" || filter === "all" ? "newest first" : "oldest first");

export const PAYOUT_NOUN = { one: "payout", many: "payouts" };

const RUN_STATUS: Record<PayoutRunStatus, StatusView> = {
  scheduled: { tone: "pending", label: "To pay" },
  processing: { tone: "review", label: "Sending" },
  paid: { tone: "verified", label: "Paid" },
  failed: { tone: "rejected", label: "Failed" },
};

export const runStatusView = (status: PayoutRunStatus): StatusView => RUN_STATUS[status];

/** The account or number and its holder. Never a bank's name: the run doesn't hold one. */
export function destinationText(d: PayoutRunItem["destination"]): string {
  return `${d.method === "bank" ? "Bank account" : "M-Pesa"} ${d.detail}${d.account_name ? `, ${d.account_name}` : ""}`;
}

const jobs = (n: number) => `${n} ${n === 1 ? "job" : "jobs"}`;

/** One row, one link named in full. The figure is what Pay would send. */
export function payoutItem(r: PayoutRunItem): QueueItem {
  const status = runStatusView(r.status);
  const sub = destinationText(r.destination);
  const side = `Payout day ${nairobiDate(r.run_date)}`;
  const sideNote = jobs(r.hires);
  const meta = formatKes(r.sendable.amount);
  return {
    id: r.id,
    to: `/payouts/${r.id}`,
    name: [`${r.ref} ${r.merchant.name}`, sub, side, sideNote, meta, status.label].join(", "),
    title: r.merchant.name,
    reg: r.ref,
    sub,
    side,
    sideNote,
    flags: [],
    meta,
    status,
  };
}

// ---------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------

/** The payout panel. `sendable` is the figure; `net` is named only when it differs. */
export function runRows(r: PayoutRunDetail): FactRow[] {
  const sendable = formatKes(r.sendable.amount);
  const rows: FactRow[] = [
    { label: "Pays to", value: destinationText(r.destination) },
    {
      label: "Amount",
      value: r.sendable.amount === r.net.amount ? sendable : `${sendable} (${formatKes(r.net.amount)} on the run; only whole shillings go)`,
    },
    { label: "Payout day", value: nairobiDate(r.run_date) },
    { label: "Covers", value: jobs(r.hires) },
  ];
  if (r.provider_code) rows.push({ label: "Bank reference", value: r.provider_code });
  if (r.paid_at) rows.push({ label: "Paid", value: nairobiDateTime(r.paid_at) });
  return rows;
}

/** The API writes the attempt before it hands it over, and a crash in between leaves it so. */
const NOT_HANDED = "Not shown as handed to the bank.";

const ATTEMPT_STATUS: Record<PayoutAttempt["status"], string> = {
  pending: "Waiting for the bank's answer",
  processing: "Accepted by the bank, confirming",
  success: "Sent",
  failed: "Failed. It may still have gone.",
};

const CHANNEL: Record<PayoutAttempt["channel"], string> = {
  mpesa: "Send to M-Pesa",
  pesalink: "Pesalink",
  internal: "Co-op internal transfer",
};

export interface AttemptView {
  title: string;
  failed: boolean;
  detail: string;
  reason: string | null;
  amount: string;
  ref: string | null;
}

/** One attempt: how it stands, how it went out and when, what came back, and its own figure. */
export function attemptView(a: PayoutAttempt): AttemptView {
  return {
    title: a.status === "pending" && !a.sent_at ? `Started. ${NOT_HANDED}` : ATTEMPT_STATUS[a.status],
    failed: a.status === "failed",
    detail: `${CHANNEL[a.channel]}${a.bank_code ? ` (bank code ${a.bank_code})` : ""}, ${nairobiDateTime(a.created_at)}`,
    reason: a.failure_reason ? `Reason given: ${a.failure_reason}` : null,
    amount: formatKes(a.sent.amount),
    ref: a.provider_transaction_id,
  };
}

/** The API's stand-ins for a line with no car. A value with no letter or digit in it is no plate at all. */
const NO_CAR: Record<string, string> = { DRIVER: "Driver only", "PARTS ORDER": "Parts order", "NO PLATE": "No plate" };

/** One job the run pays for. An order's dates run from paid to completed, not a hire. */
export function lineView(l: PayoutLine): { title: string; detail: string; net: string; split: string } {
  const plate = l.vehicle_registration;
  const car = NO_CAR[plate] ?? (/[a-z0-9]/i.test(plate) ? plate : null);
  const dates = `${nairobiDate(l.pickup_at)} to ${nairobiDate(l.dropoff_at)}`;
  return {
    title: car ? `${l.booking_ref}, ${car}` : l.booking_ref,
    detail: `${l.hirer_name}, ${l.booking_id ? dates : `order ${dates}`}`,
    net: formatKes(l.net.amount),
    split: `${formatKes(l.gross.amount)} less CRAL commission ${formatKes(l.commission.amount)} (Ops only)`,
  };
}

/**
 * A link to another console page, or null when this person can't open it:
 * the menu's own access row (`canOpenOps`), so Finance isn't sent to a
 * page that answers 403.
 */
export function pageLink(me: OpsViewer | undefined, page: "/merchants" | "/bookings" | "/vehicles" | "/drivers", id: string | null): string | null {
  const link = OPS_MENU.flatMap((g) => g.links).find((l) => l.to === page);
  return me && link && id && canOpenOps(me, link.access) ? `${page}/${id}` : null;
}

/**
 * "The payment failed: {reason}. It may still have gone." Never "the bank
 * answered no": the API's reason can be its own (a gateway status), and it
 * doesn't say whose.
 */
function noWords(reason: string | null | undefined): string {
  return `The payment failed${reason ? `: ${reason.replace(/\.+$/, "")}` : ""}. It may still have gone.`;
}

/** The API's `payout_amount_zero`: whole shillings only, and this run holds none. */
const NOTHING_WORDS = "This run is under one shilling, so there is nothing to send.";

const DAY_MS = 24 * 60 * 60 * 1000;
const NO_RAIL = "Payouts aren't set up on this server, so Pay is off.";

/** Where the run stands, for the dock. `can_pay` false on an open run means no rail (`getRun`). */
export function runWords(r: PayoutRunDetail, now: Date = new Date()): string {
  if (isOpenRun(r.status) && r.sendable.amount <= 0) return NOTHING_WORDS;
  switch (r.status) {
    case "scheduled":
      return r.can_pay ? "Waiting to be paid." : `Waiting to be paid. ${NO_RAIL}`;
    case "paid":
      return r.paid_at ? `Paid ${nairobiDateTime(r.paid_at)}.` : "Paid.";
    case "failed": {
      const words = noWords(r.last_attempt?.failure_reason);
      return r.can_pay ? words : `${words} ${NO_RAIL}`;
    }
    case "processing": {
      const a = r.last_attempt;
      if (!a) return "Sending. No attempt shows on this run. Tell the owner.";
      const since = a.sent_at ?? a.created_at;
      const late = now.getTime() - new Date(since).getTime() > DAY_MS;
      if (!a.sent_at) return `Started ${nairobiDateTime(since)}. ${NOT_HANDED}${late ? " Tell the owner." : ""}`;
      const lead = `Sending since ${nairobiDateTime(since)}.`;
      return late ? `${lead} No answer from the bank. Tell the owner.` : `${lead} Waiting for the bank's answer.`;
    }
  }
}

// ---------------------------------------------------------------------
// Watching a run that is on its way
// ---------------------------------------------------------------------

export const WATCH_EVERY_MS = 10_000;
/** Then it stops and offers Check again: an open page must not hold off the idle sign-out (20 min). */
export const WATCH_FOR_MS = 2 * 60 * 1000;

export function watchEvery(status: PayoutRunStatus | undefined, watching: boolean): number | false {
  return status === "processing" && watching ? WATCH_EVERY_MS : false;
}

// ---------------------------------------------------------------------
// The pay sheet
// ---------------------------------------------------------------------

export const isOpenRun = (status: PayoutRunStatus): boolean => status === "scheduled" || status === "failed";

/** A run with any attempt behind it is a retry: the statement has to be checked first. */
export const isRetry = (r: Pick<PayoutRunDetail, "status" | "attempts">): boolean => r.status === "failed" || r.attempts.length > 0;

/** Pay is offered: the API says it can be paid, and there is a whole shilling to send. */
export const payable = (r: Pick<PayoutRunDetail, "status" | "can_pay" | "sendable">): boolean => isOpenRun(r.status) && r.can_pay && r.sendable.amount > 0;

export const payLabel = (r: Pick<PayoutRunDetail, "status">): string => (r.status === "failed" ? "Try paying again" : "Pay this run");

export const payTitle = (r: Pick<PayoutRunDetail, "sendable">): string => `Send ${formatKes(r.sendable.amount)}?`;

export const REAL_MONEY_WORDS = "This is real money from CRAL's account. It can't be called back from here.";
export const CHECKED_WORDS = "I checked the statement. It did not go.";

/**
 * What to read before a retry. `unclear`: the last press ended with no
 * usable answer, so it may have gone though no attempt shows. The figure
 * to look for is the last attempt's own, and the narration is the one the
 * API sends (`payRun`).
 */
export function retryWords(r: Pick<PayoutRunDetail, "ref" | "status" | "attempts" | "sendable" | "last_attempt">, unclear: boolean): string[] {
  const figure = (unclear ? r.sendable : (r.last_attempt?.sent ?? r.sendable)).amount;
  return [
    ...(unclear ? ["We couldn't confirm the last press. It may have gone."] : []),
    ...(isRetry(r) ? [noWords(r.last_attempt?.failure_reason)] : []),
    `Look in CRAL's bank statement for ${formatKes(figure)} and "CRAL payout ${r.ref}".`,
  ];
}

/** Send payout: off while sending, checking or offline, on a run that can't be paid, and on a retry until the statement is ticked. */
export function canSend({
  busy,
  checking,
  online,
  run,
  retry,
  ticked,
}: {
  busy: boolean;
  checking: boolean;
  online: boolean;
  run: Pick<PayoutRunDetail, "status" | "can_pay" | "sendable">;
  retry: boolean;
  ticked: boolean;
}): boolean {
  return !busy && !checking && online && payable(run) && (!retry || ticked);
}

// ---------------------------------------------------------------------
// After Pay
// ---------------------------------------------------------------------

/** The run as it stood when the sheet opened: what a failed press is compared with. */
export interface PayBase {
  status: PayoutRunStatus;
  attempts: number;
  lastAttemptId: string | null;
}

export function payBase(r: Pick<PayoutRunDetail, "status" | "attempts" | "last_attempt">): PayBase {
  return { status: r.status, attempts: r.attempts.length, lastAttemptId: r.last_attempt?.id ?? null };
}

/** An attempt was started since: told by the attempts, never by the status (a retry that failed again also reads failed). */
export function attemptAdded(base: Pick<PayBase, "attempts" | "lastAttemptId">, now: Pick<PayoutRunDetail, "attempts" | "last_attempt">): boolean {
  return now.attempts.length !== base.attempts || (now.last_attempt?.id ?? null) !== base.lastAttemptId;
}

/** Why a press started no payment, in words. `hold`: the API is still working on it, so Pay stays off. */
export interface PayRefusal {
  words: string;
  hold: boolean;
}

const no = (words: string): PayRefusal => ({ words, hold: false });

/** Every refusal Pay can give (`createPayoutDisbursement`, `payRun`, the idempotency middleware), each raised before an attempt is written. */
const REFUSALS: Record<string, PayRefusal> = {
  payout_rail_unconfigured: no("Payouts aren't set up on this server, so this press started no payment."),
  payout_run_not_payable: no("This run isn't waiting to be paid any more. Read where it stands before you do anything else."),
  payout_run_not_found: no("That run isn't on file any more."),
  bank_details_missing: no("This merchant has no bank on file, so this press started no payment. Tell the owner."),
  bank_code_unknown: no("CRAL has no bank code for this merchant's bank, so this press started no payment. Tell the owner."),
  payout_phone_invalid: no("The M-Pesa number on this run isn't a Kenyan mobile number, so this press started no payment. Tell the owner."),
  payout_amount_zero: no(NOTHING_WORDS),
  idempotency_in_progress: { words: "That payment is still being worked on.", hold: true },
};

/** The API's own refusal, or null when the answer proves nothing (a timeout, a 5xx, an unknown code). */
export function payRefusal(err: unknown): PayRefusal | null {
  if (!(err instanceof ApiClientError)) return null;
  const known = new Map(Object.entries(REFUSALS)).get(err.code);
  if (known) return known;
  return err.status === 403 ? no("Your account can't pay this run, so this press started no payment.") : null;
}

export const SHEET_CHECK_FAILED_WORDS = "We couldn't check where this run stands. Try again before you pay.";
export const SHEET_CHANGED_WORDS = "This run changed while you had it open. Read it again before you pay.";
export const PAID_WORDS = "This run is paid.";

/** After an answer, from the status it came back with. */
export function payAnswer(status: PayoutRunStatus): { note: boolean; words: string } {
  if (status === "paid") return { note: true, words: PAID_WORDS };
  if (status === "processing") return { note: true, words: "Payment started. Waiting for the bank's answer." };
  return { note: false, words: "The payment failed. It may still have gone. Read the attempt below before you do anything else." };
}

/** Pay's mutation: never parked while offline to be sent by itself later, never retried. */
export const PAY_MUTATION = { networkMode: "always", retry: false } as const;

/** A press that hangs (a token refresh has no timeout of its own) ends here as unclear: it may still leave later. */
export const PAY_TIMEOUT_MS = 45_000;

export async function endBy<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, fail) => {
    timer = setTimeout(() => fail(new Error("no answer in time")), ms);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

export const runKey = (id: string) => ["admin", "payout-runs", id];
export const listKey = (filter: PayoutFilter) => ["admin", "payout-runs", "list", filter];

/** Longer than the API client's own 30 s, for what it doesn't time out (the token refresh). */
export const READ_TIMEOUT_MS = 35_000;

/** One plain read that always ends: the run (or any record with an id), or null on a failure, an empty or wrong answer, or no answer in time. */
export async function readRun<T extends { id: string } = PayoutRunDetail>(id: string, read: (id: string) => Promise<T | null>, ms: number = READ_TIMEOUT_MS): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((done) => {
    timer = setTimeout(() => done(null), ms);
  });
  try {
    const run = await Promise.race([read(id), late]);
    return run?.id === id ? run : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
