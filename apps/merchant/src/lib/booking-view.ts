import { nairobiDeadline } from "@cral/types";
import type { StatusTone } from "@cral/ui/v2";
import type { BookingDetail, BookingStatus, Handover } from "./bookings-api.js";

/**
 * The words of the merchant's Bookings (Phase 7 M2), kept pure so they are
 * tested. Shilling amounts only, straight from the API: never a commission
 * percentage, never a hirer's deposit (the merchant API sends none), and
 * nothing here computes money.
 */

const TZ = "Africa/Nairobi";

const STATUS: Record<BookingStatus, { tone: StatusTone; label: string }> = {
  requested: { tone: "pending", label: "New request" },
  quote_requested: { tone: "pending", label: "Needs a price" },
  quoted: { tone: "review", label: "Price sent" },
  confirmed: { tone: "verified", label: "Confirmed" },
  active: { tone: "verified", label: "On hire" },
  completed: { tone: "verified", label: "Completed" },
  declined: { tone: "rejected", label: "Declined" },
  expired: { tone: "rejected", label: "Expired" },
  cancelled: { tone: "rejected", label: "Cancelled" },
};

/** A booking's status as glyph + word. */
export function bookingStatus(status: BookingStatus): { tone: StatusTone; label: string } {
  return STATUS[status];
}

function parts(iso: string): { day: number; month: string; year: number; ymd: string } {
  const d = new Date(iso);
  return {
    day: Number(d.toLocaleDateString("en-GB", { timeZone: TZ, day: "numeric" })),
    month: d.toLocaleDateString("en-GB", { timeZone: TZ, month: "short" }),
    year: Number(d.toLocaleDateString("en-GB", { timeZone: TZ, year: "numeric" })),
    ymd: d.toLocaleDateString("en-CA", { timeZone: TZ }),
  };
}

/** "9 - 12 Dec", "28 Dec - 2 Jan", "9 Dec" for a one-day hire (Nairobi). */
export function dateSpan(pickupIso: string, dropoffIso: string): string {
  const a = parts(pickupIso);
  const b = parts(dropoffIso);
  if (a.ymd === b.ymd) return `${a.day} ${a.month}`;
  if (a.month === b.month && a.year === b.year) return `${a.day} - ${b.day} ${b.month}`;
  return `${a.day} ${a.month} - ${b.day} ${b.month}`;
}

/** "Wed 9 Dec, 10:00" (Nairobi). */
export function dayTime(iso: string): string {
  const d = new Date(iso);
  const day = d.toLocaleDateString("en-GB", { timeZone: TZ, weekday: "short", day: "numeric", month: "short" });
  const time = d.toLocaleTimeString("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false });
  return `${day}, ${time}`;
}

/** Whole days of the hire, at least one. */
export function hireDays(pickupIso: string, dropoffIso: string): number {
  return Math.max(1, Math.round((Date.parse(dropoffIso) - Date.parse(pickupIso)) / 86_400_000));
}

/** "1 day", "3 days". */
export function daysWord(n: number): string {
  return `${n} ${n === 1 ? "day" : "days"}`;
}

/** "Answer by 14:00 today" / "tomorrow" / "Wed 9 Dec, 14:00", against the Nairobi day of `now`. */
export function answerBy(dueIso: string, now: Date): string {
  const due = new Date(dueIso);
  const dueDay = due.toLocaleDateString("en-CA", { timeZone: TZ });
  const today = now.toLocaleDateString("en-CA", { timeZone: TZ });
  const tomorrow = new Date(Date.parse(`${today}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const time = due.toLocaleTimeString("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false });
  if (dueDay === today) return `Answer by ${time} today`;
  if (dueDay === tomorrow) return `Answer by ${time} tomorrow`;
  return `Answer by ${dayTime(dueIso)}`;
}

export type BookingAction = "accept" | "quote" | "pickup" | "return" | "rate";

/** True while the hirer can still be rated and hasn't been. */
export function canRate(b: Pick<BookingDetail, "status" | "rating_open_until" | "events">, now: Date): boolean {
  return (
    b.status === "completed" &&
    !!b.rating_open_until &&
    Date.parse(b.rating_open_until) > now.getTime() &&
    !b.events.some((e) => e.kind === "rated")
  );
}

/**
 * The one primary action for a booking's status, or null when there is
 * none. A driver-only job (no vehicle of yours) reads as a job: the driver
 * normally starts it with the renter's code, and this is the fallback.
 * Nothing to accept while another renter has the dates, and nothing to
 * start until the hire is paid (HS5); `holdLine` says so instead.
 */
export function nextAction(
  b: Pick<BookingDetail, "status" | "rating_open_until" | "events" | "vehicle_registration" | "payment_state" | "payment_required" | "dates_held">,
  now: Date,
): { kind: BookingAction; label: string } | null {
  const job = !b.vehicle_registration;
  switch (b.status) {
    case "requested":
      if (b.dates_held) return null;
      return { kind: "accept", label: job ? "Accept job" : "Accept booking" };
    case "quote_requested":
      if (b.dates_held) return null;
      return { kind: "quote", label: "Send a price" };
    case "confirmed":
      if (b.payment_required && b.payment_state !== "paid") return null;
      return { kind: "pickup", label: job ? "Start the job" : "Start the hire" };
    case "active":
      return { kind: "return", label: job ? "Mark the job done" : "Mark returned" };
    case "completed":
      return canRate(b, now) ? { kind: "rate", label: "Rate the hirer" } : null;
    default:
      return null;
  }
}

/**
 * Where the dates and the money stand, in one line, or null when there is
 * nothing to say. Never another renter's name, never a deposit.
 */
export function holdLine(
  b: Pick<BookingDetail, "status" | "hold" | "payment_state" | "payment_required" | "dates_held" | "close_reason">,
  now: Date,
): string | null {
  if (b.dates_held) {
    return b.dates_held.until ? `Held for another renter until ${nairobiDeadline(b.dates_held.until)}.` : "Another renter has these dates.";
  }
  if (b.status === "expired" && b.close_reason) {
    return b.close_reason === "not_paid"
      ? "The renter didn't pay in time, so the dates were released."
      : "CRAL couldn't clear the renter's papers in time, so the dates were released.";
  }
  if (b.status !== "confirmed") return null;
  if (b.payment_state === "paid") return "Paid.";
  if (b.hold && Date.parse(b.hold.due_at) <= now.getTime()) return "The time is up. The dates are being released.";
  if (b.hold?.step === "papers") return `Dates held. CRAL is checking the renter's papers (until ${nairobiDeadline(b.hold.due_at)}).`;
  if (b.hold) return `Waiting for payment until ${nairobiDeadline(b.hold.due_at)}.`;
  return b.payment_required ? "Waiting for payment." : "Not paid yet.";
}

export interface PayLine {
  id: string;
  label: string;
  cents: number;
  /** Taken off the booking value. */
  minus?: boolean;
}

/**
 * What the booking pays, in the API's own shilling amounts. Null while a
 * quote request has no price (never a KES 0). The commission is an amount,
 * never a percentage.
 */
export function payLines(b: Pick<BookingDetail, "status" | "gross" | "commission" | "cancellation_fee" | "refund" | "merchant_net">): { lines: PayLine[]; keepCents: number } | null {
  if (b.status === "quote_requested") return null;
  const lines: PayLine[] = [
    { id: "gross", label: "Booking value", cents: b.gross.amount },
    { id: "commission", label: "CRAL commission", cents: b.commission.amount, minus: true },
  ];
  if (b.cancellation_fee) lines.push({ id: "fee", label: "Late cancellation fee", cents: b.cancellation_fee.amount });
  if (b.refund) lines.push({ id: "refund", label: "Refunded to the hirer", cents: b.refund.amount });
  return { lines, keepCents: b.merchant_net.amount };
}

/**
 * Where the handover sheet is: opening the session, asking for the code
 * (a pickup until the code is verified; a return carries no code), or the
 * walk-round check before finishing.
 */
export function handoverStep(h: Pick<Handover, "state" | "required"> | null): "opening" | "code" | "check" {
  if (!h) return "opening";
  const verified = h.state !== "otp_sent" && h.state !== "created";
  return h.required.includes("otp") && !verified ? "code" : "check";
}

/** "4.6 from 12 ratings", or null before the first rating (never a zero). */
export function ratingWords(r: { average: number; count: number } | null): string | null {
  if (!r || r.count === 0) return null;
  return `${r.average.toFixed(1)} from ${r.count} ${r.count === 1 ? "rating" : "ratings"}`;
}

/** What the row says the booking is for: the vehicle, the driver, or both. */
export function rowSubject(b: { vehicle_registration: string | null; vehicle_make: string | null; vehicle_model: string | null; driver: { full_name: string } | null }): string {
  if (!b.vehicle_registration) return `${b.driver?.full_name ?? "Driver"} - hirer's own car`;
  const car = [b.vehicle_make, b.vehicle_model].filter(Boolean).join(" ");
  return `${car ? `${car} ` : ""}${b.vehicle_registration}${b.driver ? ` with ${b.driver.full_name}` : ""}`;
}

/**
 * The hirer's papers, from `id_verified` (the same check the API's pickup
 * gate runs). Null while the history hasn't loaded or failed, and once the
 * booking is over: never a claim either way without the fact behind it.
 */
export function papersLine(history: { id_verified: boolean } | undefined, status: BookingStatus, hasVehicle: boolean): string | null {
  if (!history) return null;
  if (status !== "requested" && status !== "quote_requested" && status !== "quoted" && status !== "confirmed") return null;
  if (history.id_verified) return "Papers cleared by CRAL.";
  return hasVehicle ? "Papers not cleared yet. The keys can't change hands until CRAL clears them." : "Papers not cleared yet. The job can't start until CRAL clears them.";
}

/** "M-Pesa" for the only method the contract has today; anything else reads as a bank. */
export function payoutMethodLabel(method: string): string {
  return method === "mpesa" ? "M-Pesa" : "Bank";
}
