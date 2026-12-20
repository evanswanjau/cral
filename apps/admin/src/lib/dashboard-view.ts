import { kesFigure } from "@cral/ui/v2";
import type { DueHandover } from "./dashboard-api.js";

/**
 * The Dashboard's rules (2026-12-17), pure so they are tested without a
 * DOM. Every figure is one the API sent: nothing is invented, and money is
 * formatted with `kesFigure` from integer cents (never divided here).
 */

export interface FigureCell {
  /** The figure as shown: a count, or shillings without the "KES" prefix. */
  text: string;
  /** The raw value the comparison reads (a count, or cents). */
  value: number;
}

/**
 * How a figure moved against the period before, in words a screen reader
 * can say: "up 3 on yesterday", "same as yesterday". Money compares cents
 * and states the gap in shillings. No colour judgement: more cancellations
 * aren't good, more bookings aren't always.
 */
export function changeWords(now: FigureCell, before: FigureCell, money: boolean, against: string): { short: string; long: string; dir: "up" | "down" | "same" } {
  const gap = now.value - before.value;
  if (gap === 0) return { short: "=", long: `same as ${against}`, dir: "same" };
  const size = money ? kesFigure(Math.abs(gap)) : String(Math.abs(gap));
  return gap > 0 ? { short: `+${size}`, long: `up ${size} on ${against}`, dir: "up" } : { short: `-${size}`, long: `down ${size} on ${against}`, dir: "down" };
}

const NAIROBI_TIME = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Nairobi", hour: "2-digit", minute: "2-digit", hour12: false });
const NAIROBI_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Nairobi", year: "numeric", month: "2-digit", day: "2-digit" });
const NAIROBI_WEEKDAY = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Nairobi", weekday: "short", day: "numeric", month: "short" });

/**
 * When a handover is due, in Nairobi: "14:30" today, "Tomorrow 09:00",
 * else "Mon 15 Dec 09:00". An overdue one says how late it is.
 */
export function dueWords(h: DueHandover, now: Date = new Date()): string {
  const at = new Date(h.at);
  const time = NAIROBI_TIME.format(at);
  const day = NAIROBI_DAY.format(at);
  const today = NAIROBI_DAY.format(now);
  const tomorrow = NAIROBI_DAY.format(new Date(now.getTime() + 86_400_000));
  const when = day === today ? time : day === tomorrow ? `Tomorrow ${time}` : `${NAIROBI_WEEKDAY.format(at)} ${time}`;
  if (!h.overdue) return when;
  return `${lateBy(at, now)} late, due ${when}`;
}

function lateBy(at: Date, now: Date): string {
  const minutes = Math.max(1, Math.floor((now.getTime() - at.getTime()) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} h`;
  return `${Math.floor(hours / 24)} days`;
}

/** "Pickup" / "Return", and what it is: "Return of KDL 442N for Jane Wanjiru". */
export function dueName(h: DueHandover): string {
  const what = h.kind === "pickup" ? "Pickup" : "Return";
  return `${what}${h.subject ? ` of ${h.subject}` : ""} for ${h.renter_name}`;
}

/** Today's Nairobi day ("2026-12-17") by this machine's clock, for the heading when the API hasn't answered. */
export function nairobiToday(now: Date = new Date()): string {
  return NAIROBI_DAY.format(now);
}

/** The day heading: "Wed 17 Dec 2026", Nairobi. */
export function dayHeading(isoDay: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Nairobi", weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(new Date(`${isoDay}T12:00:00+03:00`));
}

/** "Updated 14:05". */
export function updatedWords(iso: string): string {
  return `Updated ${NAIROBI_TIME.format(new Date(iso))}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * A Nairobi day ("2026-10-12") as "12 Oct", or "12 Oct 2025" when its year
 * isn't today's. Read from the string itself, never through `new Date()`
 * in the browser's zone.
 */
export function shortDay(isoDay: string, todayIso: string): string {
  const [y, m, d] = isoDay.split("-");
  const day = `${Number(d)} ${MONTHS[Number(m) - 1] ?? ""}`;
  return y === todayIso.slice(0, 4) ? day : `${day} ${y}`;
}

/** A waiting payout run's state line: failed, late (its day has passed), or when it goes out. */
export function runWhen(r: { status: string; run_date: string }, todayIso: string): { text: string; tone: "failed" | "late" | "plain" } {
  if (r.status === "failed") return { text: "Failed", tone: "failed" };
  if (r.run_date < todayIso) return { text: `Was due ${shortDay(r.run_date, todayIso)}`, tone: "late" };
  return { text: `Goes out ${shortDay(r.run_date, todayIso)}`, tone: "plain" };
}

/** The payout card's head: "24 runs, KES 129,248" ("1 run" for one). */
export function runsWords(total: number, netCents: number): string {
  return `${total} ${total === 1 ? "run" : "runs"}, KES ${kesFigure(netCents)}`;
}

/**
 * A chart's value axis: round steps (1, 2 or 5 times a power of ten, in
 * whole `unit`s) from zero to just past the largest value, about `lines`
 * of them. Counts use unit 1; money uses 100, so every tick is a whole
 * shilling and prints with `kesFigure` (never divided here).
 */
export function niceScale(max: number, unit = 1, lines = 4): { top: number; ticks: number[] } {
  const units = Math.max(1, Math.ceil(max / unit));
  const raw = units / lines;
  let step = 1;
  if (raw > 1) {
    const pow = Math.pow(10, Math.floor(Math.log10(raw)));
    const f = raw / pow;
    step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * pow;
  }
  const top = Math.ceil(units / step) * step;
  const ticks: number[] = [];
  for (let t = 0; t <= top; t += step) ticks.push(t * unit);
  return { top: top * unit, ticks };
}

/** A chart day's hover heading, "Mon 15 Dec", from the Nairobi day string. */
export function dayLong(isoDay: string): string {
  return NAIROBI_WEEKDAY.format(new Date(`${isoDay}T12:00:00+03:00`));
}

/** The words under a chart's days: "5 Dec" for each, "Today" for the last. */
export function dayAxis(days: string[], todayIso: string): string[] {
  return days.map((day) => (day === todayIso ? "Today" : shortDay(day, todayIso)));
}

/** "Good morning" from 05:00 to noon in Nairobi, "Good afternoon" until 17:00, "Good evening" otherwise. */
export function greeting(now: Date = new Date()): string {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Nairobi", hour: "2-digit", hour12: false }).format(now)) % 24;
  // The small hours belong to the evening before, not to the morning.
  return hour >= 5 && hour < 12 ? "Good morning" : hour >= 12 && hour < 17 ? "Good afternoon" : "Good evening";
}

/**
 * A figure's change on the period before as a whole percentage, for a
 * tile's pill. Null when there is nothing to compare against (the period
 * before was zero): the tile then says so in words rather than print a
 * percentage of nothing.
 */
export function percentChange(now: number, before: number): { dir: "up" | "down" | "same"; text: string } | null {
  if (before === 0) return now === 0 ? { dir: "same", text: "0%" } : null;
  const pct = Math.round(((now - before) / before) * 100);
  return { dir: pct > 0 ? "up" : pct < 0 ? "down" : "same", text: `${Math.abs(pct)}%` };
}
