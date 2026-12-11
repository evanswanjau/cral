import { formatKes, type SlipLine, type StatusTone } from "@cral/ui/v2";
import { ApiClientError } from "./api.js";
import {
  CONDITION_LABELS,
  FULFILMENT_LABELS,
  LINE_LABELS,
  type Fulfilment,
  type GarageRequest,
  type GarageRequestPage,
  type LineKind,
  type MyQuote,
  type PartCondition,
  type QuoteLineInput,
  type RequestKind,
} from "./garage-api.js";

/**
 * The words and gates of the merchant's quote requests (Phase 7 M6b),
 * kept pure so they are tested. Every claim is backed by
 * `apps/api/src/modules/garage/service.ts` (and `schemas.ts` for the
 * limits). Take-home is the API's `take_home` in shillings, never a rate.
 * A parts request reads as an order from a dealer, never a garage's job.
 */

const TZ = "Africa/Nairobi";

/** "9 Dec", in Nairobi. */
export function nairobiDay(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { timeZone: TZ, day: "numeric", month: "short" });
}

/** "9 Dec, 14:05", in Nairobi (the one formatter for quote times). */
export function nairobiTime(iso: string): string {
  const time = new Date(iso).toLocaleTimeString("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false });
  return `${nairobiDay(iso)}, ${time}`;
}

/** The words that change with the kind of request. A parts request never says garage or job. */
export function kindWords(kind: RequestKind) {
  return kind === "part"
    ? {
        thing: "order",
        cant: "We can't supply this part",
        declined: "You said you can't supply this part.",
        declinedToast: "Marked as a part you can't supply.",
        other: "The customer chose another dealer this time.",
        days: "Days to hand over",
      }
    : {
        thing: "job",
        cant: "We can't do this job",
        declined: "You said you can't do this job.",
        declinedToast: "Marked as a job you can't do.",
        other: "The customer chose another garage this time.",
        days: "Days of work",
      };
}

/**
 * A request's status for this merchant, in order: said no, closed by the
 * customer, accepted (yours, another's, or closed), quote out, to price.
 * `expired` counts only on a sent quote (the API sets it on any quote
 * past `valid_until`).
 */
export function requestStatus(r: Pick<GarageRequest, "declined" | "status" | "my_quote">): { tone: StatusTone; label: string } {
  const q = r.my_quote;
  if (r.declined) return { tone: "rejected", label: "You said no" };
  if (r.status === "cancelled") return { tone: "rejected", label: "Closed by customer" };
  if (r.status === "accepted") {
    if (q?.status === "accepted") return { tone: "verified", label: "Accepted" };
    if (q?.status === "superseded") return { tone: "rejected", label: "Customer chose another" };
    return { tone: "rejected", label: "Closed" };
  }
  if (q?.status === "sent") return q.expired ? { tone: "rejected", label: "Quote expired" } : { tone: "review", label: "Quote sent" };
  return { tone: "pending", label: "Needs your price" };
}

/**
 * The validity line of a sent quote on an open request; null on any other
 * (a customer's cancel leaves the quote `sent`, but nobody can accept it).
 */
export function quoteValidity(r: Pick<GarageRequest, "status" | "my_quote">): string | null {
  const q = r.my_quote;
  if (r.status !== "open" || !q || q.status !== "sent") return null;
  return q.expired ? `Expired ${nairobiTime(q.valid_until)}` : `Valid until ${nairobiTime(q.valid_until)}`;
}

/**
 * Take-home shows only on a quote that is out or accepted. A withdrawn or
 * superseded quote's `take_home` is today's estimate for a price nobody
 * can accept, so it isn't shown.
 */
export function showsTakeHome(q: Pick<MyQuote, "status"> | null): q is MyQuote {
  return !!q && (q.status === "sent" || q.status === "accepted");
}

/** The keep line shows on a quote out or accepted, never once the customer cancelled (nothing is owed). */
export function showsKeep(r: Pick<GarageRequest, "status" | "my_quote">): boolean {
  return r.status !== "cancelled" && showsTakeHome(r.my_quote);
}

/** What the merchant keeps, in shillings from the API. Never a rate. */
export function keepWords(cents: number): string {
  return `You keep ${formatKes(cents)} after CRAL's service fee.`;
}

/** A row's money: the total quoted while out or accepted; nothing once the customer closed the request. */
export function rowMoney(r: Pick<GarageRequest, "status" | "my_quote">): string | null {
  const q = r.my_quote;
  return r.status !== "cancelled" && showsTakeHome(q) ? `Quoted ${formatKes(q.total.amount)}` : null;
}

/** "2 days of work - ..." or, for a part, "1 day - Genuine - We deliver it". */
export function quoteFacts(q: Pick<MyQuote, "days_needed" | "part_condition" | "fulfilment">, kind: RequestKind): string {
  const days = `${q.days_needed} ${q.days_needed === 1 ? "day" : "days"}${kind === "part" ? "" : " of work"}`;
  return [days, q.part_condition ? CONDITION_LABELS[q.part_condition] : null, q.fulfilment ? FULFILMENT_LABELS[q.fulfilment] : null]
    .filter(Boolean)
    .join(" - ");
}

/** A quote's lines for the v2 slip; the total is passed apart (the API's `total`). */
export function slipLines(lines: Array<{ kind: LineKind; description: string; amount: { amount: number } }>): SlipLine[] {
  return lines.map((l, i) => ({ id: String(i), label: l.description, detail: LINE_LABELS[l.kind], cents: l.amount.amount }));
}

export interface RequestActions {
  /** Open and not declined: the merchant can still quote, change, withdraw or say no. */
  open: boolean;
  /** No quote out (none yet, or withdrawn): the form shows straight away. */
  formFirst: boolean;
  /** The sent quote's change button: "Send again" once expired (sending restarts the 48 hours). */
  change: string | null;
  withdraw: boolean;
  decline: boolean;
}

/** What the request page offers, mirroring the API's moves. */
export function requestActions(r: Pick<GarageRequest, "status" | "declined" | "my_quote">): RequestActions {
  const open = r.status === "open" && !r.declined;
  const sent = open && r.my_quote?.status === "sent" ? r.my_quote : null;
  return {
    open,
    formFirst: open && !sent,
    change: sent ? (sent.expired ? "Send again" : "Change quote") : null,
    withdraw: !!sent,
    decline: open,
  };
}

/**
 * An API refusal in words for this kind: 409 `request_declined` says
 * "garage" and "job", so a parts dealer gets its own words.
 */
export function refusalWords(err: unknown, kind: RequestKind, fallback: string): string {
  if (!(err instanceof ApiClientError)) return fallback;
  return err.code === "request_declined" ? kindWords(kind).declined : err.message;
}

/** The decline sheet's words: it also withdraws a sent quote, and stops any new one (409 `request_declined`). */
export function declineWords(r: Pick<GarageRequest, "my_quote">): string {
  return r.my_quote?.status === "sent"
    ? "Your quote is withdrawn too, and you can't quote on this request again."
    : "You can't quote on this request again.";
}

export type LineDraft = { kind: LineKind; description: string; shillings: string };
export const blankLine = (kind: LineKind = "labour"): LineDraft => ({ kind, description: "", shillings: "" });

export interface QuoteDraft {
  lines: LineDraft[];
  days: string;
  note: string;
  condition: PartCondition | "";
  fulfilment: Fulfilment | "";
}

/** The form's starting point: the merchant's last quote, or two blank lines by kind. */
export function draftFrom(r: Pick<GarageRequest, "kind" | "my_quote">): QuoteDraft {
  const q = r.my_quote;
  if (!q) {
    return {
      lines: r.kind === "part" ? [blankLine("part"), blankLine("delivery")] : [blankLine("part"), blankLine("labour")],
      days: "1",
      note: "",
      condition: "",
      fulfilment: "",
    };
  }
  return {
    lines: q.lines.map((l) => ({ kind: l.kind, description: l.description, shillings: String(Math.round(l.amount.amount / 100)) })),
    days: String(q.days_needed),
    note: q.note ?? "",
    condition: q.part_condition ?? "",
    fulfilment: q.fulfilment ?? "",
  };
}

/** The API's limits (`QuoteSchema`, `QuoteLineSchema`). */
export const MAX_LINES = 30;
export const MAX_LINE_TEXT = 200;
export const MAX_NOTE = 1000;

const filled = (l: LineDraft) => l.description.trim() !== "" || l.shillings !== "";
const cents = (shillings: string) => Number(shillings) * 100;
const lineOk = (l: LineDraft) => l.description.trim().length >= 2 && Number.isSafeInteger(cents(l.shillings)) && cents(l.shillings) > 0;

/** Which lines stop a send (marked invalid on the form). */
export function badLines(lines: LineDraft[]): boolean[] {
  return lines.map((l) => filled(l) && (!lineOk(l) || l.description.trim().length > MAX_LINE_TEXT));
}

/** The lines the preview can price: a description and an amount each (whole cents from digits). */
export function previewLines(lines: LineDraft[]): QuoteLineInput[] {
  return lines.filter(lineOk).map((l) => ({ kind: l.kind, description: l.description.trim(), amount: cents(l.shillings) }));
}

export type QuoteField = "lines" | "days" | "note" | "condition" | "fulfilment";
export type QuoteBody = {
  lines: QuoteLineInput[];
  days_needed: number;
  note: string | null;
  part_condition?: PartCondition;
  fulfilment?: Fulfilment;
};

/**
 * The form's checks before sending, in the API's words where it has them,
 * then the same payload as before. `scope: "extra"` (an extra-work quote
 * on a job) takes no part fields (the API's `noExtrasOnParts`).
 */
export function quoteBody(d: QuoteDraft, kind: RequestKind, scope: "quote" | "extra" = "quote"): { body: QuoteBody } | { error: string; field: QuoteField } {
  const isPart = kind === "part" && scope === "quote";
  const used = d.lines.filter(filled);
  if (used.length === 0) return { error: "Add at least one line with a description and an amount.", field: "lines" };
  if (used.some((l) => !lineOk(l))) return { error: "Each line needs a description and an amount, or remove it.", field: "lines" };
  if (used.some((l) => l.description.trim().length > MAX_LINE_TEXT)) return { error: `Keep each line to ${MAX_LINE_TEXT} characters.`, field: "lines" };
  if (used.length > MAX_LINES) return { error: `Up to ${MAX_LINES} lines.`, field: "lines" };
  const days = Number(d.days);
  if (!Number.isInteger(days) || days < 1 || days > 60) {
    const words = isPart
      ? "Say how many days until the part is fitted or delivered, 1 to 60."
      : scope === "extra"
        ? "Say how many more days the work takes, 1 to 60."
        : "Say how many days the work takes, 1 to 60.";
    return { error: words, field: "days" };
  }
  if (d.note.trim().length > MAX_NOTE) return { error: "Keep the note to 1,000 characters.", field: "note" };
  const lines = previewLines(used);
  const body: QuoteBody = { lines, days_needed: days, note: d.note.trim() || null };
  if (!isPart) return { body };
  if (!d.condition) return { error: "Say whether the part is genuine, OEM or used.", field: "condition" };
  if (!d.fulfilment) return { error: "Say whether you fit the part or deliver it.", field: "fulfilment" };
  if (d.fulfilment === "delivered" && !lines.some((l) => l.kind === "delivery")) {
    return { error: "Add a delivery line with its price. The customer pays it with the part.", field: "lines" };
  }
  if (d.fulfilment === "fitted" && lines.some((l) => l.kind === "delivery")) {
    return { error: "A part you fit at your premises has no delivery line.", field: "lines" };
  }
  return { body: { ...body, part_condition: d.condition, fulfilment: d.fulfilment } };
}

/** The API's field names mapped to the form's, so a 422 lands on its field. */
export function apiField(field: string | undefined): QuoteField | null {
  if (!field) return null;
  if (field.startsWith("lines")) return "lines";
  const named: Record<string, QuoteField> = { days_needed: "days", note: "note", part_condition: "condition", fulfilment: "fulfilment" };
  return named[field] ?? null;
}

/** The list's counts come from the first page (the API counts the whole set on every page). */
export function pageCounts(pages: GarageRequestPage[] | undefined): GarageRequestPage["counts"] | undefined {
  return pages?.[0]?.counts;
}
