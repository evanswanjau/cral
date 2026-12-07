import { ApiClientError } from "./api.js";
import type { ViewingSlot } from "./sales-api.js";

/**
 * The pure parts of the buying steps on `/buy/:id` (Phase 7 C5, the
 * preview's "Look it over, Ask, Book a viewing"). They feed the existing
 * `POST /sale-listings/{id}/viewings` (CS3c): a Nairobi day from today to
 * 30 days ahead (the form offers 14), a part of the day, and a note of up
 * to 500 characters. Nothing is reserved or paid.
 */

/** The preview's common questions; the ones picked open the note to the seller. */
export const VIEWING_QUESTIONS = [
  "Is the price open to offers?",
  "Any accidents?",
  "Is the logbook ready?",
  "Can I bring a mechanic?",
] as const;

export const MESSAGE_MAX = 500;
export const DAYS_OFFERED = 14;
const SEP = "; ";
const NAIROBI = "Africa/Nairobi";
const DAY_MS = 86_400_000;

/**
 * The questions picked, then the buyer's own words, as one note (the
 * seller's page shows it inline, so "; " not new lines); null when empty.
 */
export function viewingMessage(questions: readonly string[], note: string): string | null {
  const text = [...questions, note.trim()].filter(Boolean).join(SEP);
  return text || null;
}

/** How long the buyer's own words may be, so the whole note fits in 500 and nothing is cut. */
export function noteMax(questions: readonly string[]): number {
  const used = questions.length ? questions.join(SEP).length + SEP.length : 0;
  return Math.max(0, MESSAGE_MAX - used);
}

/** The next 14 Nairobi days as `YYYY-MM-DD` keys with a short label (CS3c's list). */
export function viewingDays(now: Date = new Date()): Array<{ key: string; label: string }> {
  const out: Array<{ key: string; label: string }> = [];
  for (let i = 0; i < DAYS_OFFERED; i++) {
    const d = new Date(now.getTime() + i * DAY_MS);
    const key = d.toLocaleDateString("en-CA", { timeZone: NAIROBI });
    const label = d.toLocaleDateString("en-KE", { timeZone: NAIROBI, weekday: "short", day: "numeric", month: "short" });
    out.push({ key, label: i === 0 ? `Today, ${label}` : i === 1 ? `Tomorrow, ${label}` : label });
  }
  return out;
}

/** The day to send: the one picked if still offered, else tomorrow (a stale draft after midnight). */
export function sendableDay(day: string, days: ReadonlyArray<{ key: string }>): string {
  return days.some((d) => d.key === day) ? day : (days[1]?.key ?? days[0]!.key);
}

/** What the steps say when a request is refused; the server's own words otherwise. */
export function viewingError(e: unknown): { code: string; message: string } {
  if (!(e instanceof ApiClientError)) return { code: "network", message: "Couldn't send that. Check your connection and try again." };
  switch (e.code) {
    case "viewing_already_requested":
      return { code: e.code, message: "You've already asked to view this car." };
    case "sale_listing_not_found":
      return { code: e.code, message: "This car isn't for sale any more." };
    case "own_listing":
      return { code: e.code, message: "This is your own car." };
    case "sample_listing":
      return { code: e.code, message: "This is a sample. It can't be bought." };
    case "preferred_day_out_of_range":
      return { code: e.code, message: "Pick another day." };
  }
  if (e.status === 429) return { code: "rate_limited", message: "Too many requests. Try again in an hour." };
  if (e.status >= 500) return { code: "server", message: "Couldn't send that. Try again." };
  return { code: e.code, message: e.message };
}

/** What rides through sign-in and the phone check, per car. */
export interface BuyDraft {
  step: number;
  questions: string[];
  note: string;
  day: string;
  slot: ViewingSlot;
}

export const buyDraftKey = (listingId: string): string => `cral.buy-steps.${listingId}`;

const SLOTS: readonly ViewingSlot[] = ["morning", "afternoon", "evening"];

/** A stored draft made safe: unknown questions, a bad slot or step, or a day no longer offered are dropped. */
export function readBuyDraft(raw: unknown, days: ReadonlyArray<{ key: string }>): Partial<BuyDraft> {
  if (!raw || typeof raw !== "object") return {};
  const r = raw as Record<string, unknown>;
  const out: Partial<BuyDraft> = {};
  if (typeof r.step === "number" && [0, 1, 2].includes(r.step)) out.step = r.step;
  if (Array.isArray(r.questions)) out.questions = r.questions.filter((q): q is string => (VIEWING_QUESTIONS as readonly string[]).includes(q as string));
  if (typeof r.note === "string") out.note = r.note.slice(0, noteMax(out.questions ?? []));
  if (typeof r.day === "string" && days.some((d) => d.key === r.day)) out.day = r.day;
  if (typeof r.slot === "string" && (SLOTS as readonly string[]).includes(r.slot)) out.slot = r.slot as ViewingSlot;
  return out;
}
