import { formatKes, type StatusTone } from "@cral/ui/v2";
import { ApiClientError } from "./api.js";
import { apiWords } from "./parts-orders-view.js";
import type {
  PayoutDestination,
  PayoutListResult,
  PayoutQuery,
  PayoutRunDetail,
  PayoutRunLine,
  PayoutRunSummary,
  PayoutStatus,
  PayoutSummary,
  PayoutTile,
  PayoutTileKey,
} from "./payouts-api.js";

/**
 * The words of a merchant's payouts (Phase 7 M8), kept pure so they are
 * tested. Display only: every figure is an API field shown with
 * `formatKes` (cents kept), never summed, subtracted or rounded here, and
 * never a rate. Each sentence is backed by
 * `apps/api/src/modules/payouts/service.ts` (`serializeRun`,
 * `serializeLine`, `buildSummary`, `composeFootnote`, `destinationPhrase`).
 * Strings from the API go through `clean` (merchant copy is "-" only).
 */

const NAIROBI_OFFSET_MS = 3 * 60 * 60 * 1000;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** API text as merchant copy: en and em dashes become "-", an ellipsis "...". */
export function clean(s: string | null | undefined): string {
  return (s ?? "").replace(/[\u2013\u2014]/g, "-").replace(/\u2026/g, "...");
}

/** True for an empty or placeholder value ("", "-", an em dash): nothing to show. */
function blank(s: string | null | undefined): boolean {
  return clean(s).trim().replace(/-/g, "") === "";
}

// ---------------------------------------------------------------------
// Days, in Nairobi
// ---------------------------------------------------------------------

/** The Nairobi calendar day an instant falls on, "YYYY-MM-DD". */
export function nairobiDayKey(instant: Date | string): string {
  const t = typeof instant === "string" ? Date.parse(instant) : instant.getTime();
  return new Date(t + NAIROBI_OFFSET_MS).toISOString().slice(0, 10);
}

/** The Nairobi calendar month, "YYYY-MM" (what the statement endpoint takes). */
export function nairobiMonth(now: Date = new Date()): string {
  return nairobiDayKey(now).slice(0, 7);
}

/** "2026-12" as "December 2026". */
export function monthWords(month: string): string {
  return `${MONTHS[Number(month.slice(5, 7)) - 1] ?? month.slice(5, 7)} ${month.slice(0, 4)}`;
}

/** A `YYYY-MM-DD` day as "9 December 2026". The day is already Nairobi's (a run date): no zone in play. */
export function runDate(day: string): string {
  const [y, m, d] = day.slice(0, 10).split("-");
  return `${Number(d)} ${MONTHS[Number(m) - 1] ?? m} ${y}`;
}

/** An instant's Nairobi day, "9 December 2026". */
export function nairobiDate(iso: string): string {
  return runDate(nairobiDayKey(iso));
}

/** An instant's Nairobi day, short: "9 Dec". */
export function nairobiShort(iso: string): string {
  const [, m, d] = nairobiDayKey(iso).split("-");
  return `${Number(d)} ${(MONTHS[Number(m) - 1] ?? "").slice(0, 3)}`;
}

// ---------------------------------------------------------------------
// A run
// ---------------------------------------------------------------------

/** The run's status: v2 tone (glyph + word, never colour alone) and the v1 word. */
export function payoutStatus(s: PayoutStatus): { tone: StatusTone; label: string } {
  switch (s) {
    case "scheduled":
      return { tone: "pending", label: "Scheduled" };
    case "processing":
      return { tone: "review", label: "Processing" };
    case "paid":
      return { tone: "verified", label: "Paid" };
    case "failed":
      return { tone: "rejected", label: "Failed" };
  }
}

/**
 * Where a run goes, from the destination frozen on the run (mirrors the
 * API's `destinationPhrase`): a bank run never reads M-Pesa.
 */
export function destinationWords(d: PayoutDestination): string {
  if (d.method === "bank") {
    const digits = clean(d.detail).replace(/\D/g, "");
    return digits.length >= 4 ? `your bank account ending ${digits.slice(-4)}` : "your bank account";
  }
  return blank(d.detail) ? "your M-Pesa number" : `M-Pesa ${clean(d.detail).trim()}`;
}

/**
 * The run's line under its amount. Scheduled: the cut day, or "Waiting to
 * be sent" once that day has passed (Finance pays a run by hand from Ops,
 * so the day is not a promise). Paid: the Nairobi day of `paid_at`.
 * A failed run never reads as scheduled.
 */
export function runLine(run: Pick<PayoutRunDetail, "status" | "run_date" | "paid_at" | "destination">, now: Date = new Date()): string {
  const dest = destinationWords(run.destination);
  switch (run.status) {
    case "paid":
      return run.paid_at ? `Sent to ${dest} on ${nairobiDate(run.paid_at)}.` : `Sent to ${dest}.`;
    case "processing":
      return `On its way to ${dest}.`;
    case "failed":
      return "This payout did not go through.";
    case "scheduled":
      return run.run_date.slice(0, 10) < nairobiDayKey(now) ? "Waiting to be sent." : `Scheduled for ${runDate(run.run_date)}.`;
  }
}

/** The transaction code: the provider's when recorded, else why there is none. */
export function codeWords(run: Pick<PayoutRunSummary, "status" | "provider_code">): { label: string; value: string } {
  const label = "Transaction code";
  if (!blank(run.provider_code)) return { label, value: clean(run.provider_code) };
  if (run.status === "paid") return { label, value: "Not recorded" };
  if (run.status === "failed") return { label, value: "None" };
  return { label, value: "Not sent yet" };
}

/**
 * The API's footnote, only where it adds to the run line: a paid run with
 * `paid_at` (the Nairobi time it was sent). Hidden on scheduled (its
 * clearing rule is terms detail), failed ("support is looking into it" has
 * no process behind it), processing ("the bank usually confirms" on an
 * M-Pesa run) and a paid run without `paid_at` (it repeats the line).
 */
export function footnoteWords(run: Pick<PayoutRunDetail, "status" | "footnote" | "paid_at">): string | null {
  if (run.status !== "paid" || !run.paid_at || blank(run.footnote)) return null;
  return clean(run.footnote);
}

/** "3 items" on a history row (the summary carries a count, not the kinds). */
export function itemsWords(n: number): string {
  return `${n} ${n === 1 ? "item" : "items"}`;
}

// ---------------------------------------------------------------------
// A run's lines: bookings and orders
// ---------------------------------------------------------------------

type Line = Pick<PayoutRunLine, "booking_id" | "order_id" | "booking_ref" | "vehicle_registration">;

/** A line is an order's (garage job or parts) when it names one; else a booking's, even once archived. */
export function lineKind(line: Pick<PayoutRunLine, "order_id">): "booking" | "order" {
  return line.order_id ? "order" : "booking";
}

/**
 * Where a line opens. A booking: its page. An order: a parts store order
 * (the API writes "PARTS ORDER" for its plate) on Parts orders, any other
 * `G-` or `P-` order on the garage orders page (which lists both). An
 * archived booking, an unknown ref or no id: not a link.
 */
export function lineTarget(line: Line): string | null {
  if (line.booking_id) return `/bookings/${line.booking_id}`;
  if (!line.order_id) return null;
  if (!/^[GP]-/.test(line.booking_ref)) return null;
  if (line.vehicle_registration === "PARTS ORDER") return `/parts-orders/${line.order_id}`;
  return `/garage/orders/${line.order_id}`;
}

/** The line's plate words: the API's markers ("DRIVER", "PARTS ORDER", "NO PLATE", a dash) in plain words. */
export function plateWords(reg: string): string {
  if (reg === "DRIVER") return "Driver job";
  if (reg === "PARTS ORDER") return "Parts order";
  if (reg === "NO PLATE" || blank(reg)) return "No plate";
  return clean(reg);
}

/**
 * The line's dates. A booking: pick-up to return. An order: the API
 * stores paid and completed in the same fields, so they read as such.
 */
export function lineDates(line: Pick<PayoutRunLine, "order_id" | "pickup_at" | "dropoff_at">): string {
  if (lineKind(line) === "order") return `Paid ${nairobiShort(line.pickup_at)}, completed ${nairobiShort(line.dropoff_at)}`;
  return `${nairobiShort(line.pickup_at)} to ${nairobiShort(line.dropoff_at)}`;
}

/** "3 bookings", "2 orders", or "5 items" when a run mixes them. */
export function countWords(lines: Pick<PayoutRunLine, "order_id">[]): string {
  const n = lines.length;
  const orders = lines.filter((l) => lineKind(l) === "order").length;
  const noun = orders === 0 ? "booking" : orders === n ? "order" : "item";
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

// ---------------------------------------------------------------------
// The list: tiles, footer, pages
// ---------------------------------------------------------------------

export const TILE_LABEL: Record<PayoutTileKey, string> = {
  next_payout: "Next payout",
  clearing: "Clearing",
  paid_this_month: "Paid this month",
};

/** A tile as shown: the label, the API's amount and the API's note verbatim (cleaned). */
export function tileView(tile: PayoutTile): { key: PayoutTileKey; label: string; amount: string; note: string } {
  return { key: tile.key, label: TILE_LABEL[tile.key], amount: formatKes(tile.amount.amount), note: clean(tile.note) };
}

/** The tiles and the all-time footer come from page one (`buildSummary` returns the same on every page). */
export function pageSummary(pages: PayoutListResult[] | undefined): PayoutSummary | undefined {
  return pages?.[0]?.summary;
}

/**
 * "12 payout runs, KES 48,000 net across all of them, paid or not":
 * `run_count` and `net_total`, which `buildSummary` sums over every run,
 * whatever its status, all time.
 */
export function footerWords(s: Pick<PayoutSummary, "run_count" | "net_total">): string {
  if (s.run_count === 1) return `1 payout run, ${formatKes(s.net_total.amount)} net, paid or not`;
  return `${s.run_count} payout runs, ${formatKes(s.net_total.amount)} net across all of them, paid or not`;
}

/** The next cursor, only while the API says there is more. */
export function payoutNextPage(last: Pick<PayoutListResult, "has_more" | "next_cursor">): string | undefined {
  return last.has_more && last.next_cursor ? last.next_cursor : undefined;
}

export const PAYOUTS_LEDE = "CRAL pays out weekly or monthly, as set in Settings.";
export const PAYOUTS_EMPTY = {
  title: "No payouts yet",
  body: "A payout shows here once a finished job is ready to pay.",
};

/**
 * Whether a downloaded statement has no runs: the API writes a header and
 * a TOTAL row even for an empty month (`buildStatement`).
 */
export function statementIsEmpty(csv: string): boolean {
  const rows = csv
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .filter((r) => r.trim() !== "");
  return rows.length <= 2 && (rows[rows.length - 1] ?? "").startsWith("TOTAL");
}

// ---------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------

/** A query's state. Nothing in the API sets "answered" yet; shown if it ever is. */
export function queryStatus(q: Pick<PayoutQuery, "status" | "response">): { tone: StatusTone; label: string; response: string | null } {
  if (q.status === "answered") return { tone: "verified", label: "Answered", response: blank(q.response) ? null : clean(q.response) };
  return { tone: "pending", label: "With CRAL support", response: null };
}

export interface QueryAttempt {
  message: string;
  key: string;
}

/**
 * The query's Idempotency-Key: one per sheet open and trimmed message. A
 * retry of the same words reuses it, so a lost response is replayed, not
 * filed twice; changed words get a new key (the API hashes the body and
 * would refuse the old key with 409 `idempotency_conflict`). The page
 * keeps the attempt (and the words) across the sheet closing, until a send
 * succeeds or the run changes, so a reopen and resend of the same words
 * keeps the key.
 */
export function queryAttempt(message: string, prev: QueryAttempt | null, mint: () => string = () => `mer-payout-query-${crypto.randomUUID()}`): QueryAttempt {
  const m = message.trim();
  if (prev && prev.message === m) return prev;
  return { message: m, key: mint() };
}

/** The query's line when we can't tell whether it was filed (network, 5xx, no API envelope). */
export const QUERY_UNSURE = "We couldn't tell if it went through. Send the same words again - it won't be sent twice.";
export const QUERY_IN_FLIGHT = "Still sending. Try again in a moment.";

/** The query's error: the key's own 409s read as still sending; else the API's words only when it explained. */
export function queryErrorWords(err: unknown): string {
  if (err instanceof ApiClientError && (err.code === "idempotency_in_progress" || err.code === "idempotency_conflict")) return QUERY_IN_FLIGHT;
  return apiWords(err, QUERY_UNSURE);
}
