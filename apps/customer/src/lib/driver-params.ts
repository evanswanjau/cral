import { isDay } from "./booking-params.js";
import type { DriverUnit } from "./drivers-api.js";

/**
 * A driver hire's rate and times (Phase 7 C4), read from the address
 * (`unit`, `from`, `to`, `start`, `end`) - the keys the `/drivers` search
 * has always carried to `/drivers/:id`. Pure, so the list, the driver's
 * page, its quote and its request all build the same window.
 *
 * By the day: 09:00 on the first day to 17:00 on the last (DR1; not
 * `hireInstants`, whose day ends at 18:00). By the hour or for a trip: one
 * day, between the two times picked. Nairobi time throughout.
 */

export interface DriverChoice {
  /** "" on the search when no rate is picked: the dates are read as days. */
  unit: DriverUnit | "";
  from: string;
  to: string;
  start: string;
  end: string;
}

export const DEFAULT_START = "09:00";
export const DEFAULT_END = "13:00";
const DAY_START = "09:00";
const DAY_END = "17:00";
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const UNITS: readonly DriverUnit[] = ["day", "hour", "trip"];

/**
 * What the address asks for, made safe. A mangled day, or one before
 * `minDay` (`earliestPickupDay()`, the server's floor), is dropped; a last
 * day before the first is dropped; a bad time is the default.
 *
 * With `offered` (the driver's page): a unit they don't offer - an old
 * link - becomes their first rate; a day hire with a first day and no
 * last day is one day; no first day at all opens on `minDay`. Without it
 * (the search) no rate stays "" and nothing is filled in.
 */
export function parseDriverParams(q: URLSearchParams, minDay: string, offered?: readonly DriverUnit[]): DriverChoice {
  const raw = q.get("unit") ?? "";
  let unit: DriverUnit | "" = (UNITS as readonly string[]).includes(raw) ? (raw as DriverUnit) : "";
  const rawFrom = q.get("from") ?? "";
  const rawTo = q.get("to") ?? "";
  let from = isDay(rawFrom) && rawFrom >= minDay ? rawFrom : "";
  // A last day may be picked first on the search; the window needs both.
  let to = isDay(rawTo) && rawTo >= minDay && (!from || rawTo >= from) ? rawTo : "";
  const start = TIME.test(q.get("start") ?? "") ? q.get("start")! : DEFAULT_START;
  const end = TIME.test(q.get("end") ?? "") ? q.get("end")! : DEFAULT_END;
  if (offered && offered.length) {
    if (!unit || !offered.includes(unit)) unit = offered[0]!;
    if (!from) from = minDay;
    if (unit === "day" && !to) to = from;
  }
  return { unit, from, to, start, end };
}

export const isTimed = (unit: DriverUnit | ""): boolean => unit === "hour" || unit === "trip";

const NAIROBI_MS = 3 * 60 * 60 * 1000;
const nairobiAt = (day: string, time: string) => new Date(Date.parse(`${day}T${time}:00.000Z`) - NAIROBI_MS).toISOString();

/** The window the hire covers, or null until it is complete and in order. */
export function driverWindow(c: DriverChoice): { pickup_at: string; dropoff_at: string } | null {
  if (isTimed(c.unit)) return c.from && c.end > c.start ? { pickup_at: nairobiAt(c.from, c.start), dropoff_at: nairobiAt(c.from, c.end) } : null;
  return c.from && c.to && c.to >= c.from ? { pickup_at: nairobiAt(c.from, DAY_START), dropoff_at: nairobiAt(c.to, DAY_END) } : null;
}

/** Why there is no window yet, in the page's words; null when there is one. */
export function windowProblem(c: DriverChoice): string | null {
  if (isTimed(c.unit)) {
    if (!c.from) return "Pick a date.";
    return c.end > c.start ? null : "The end time has to be after the start time.";
  }
  if (!c.from || !c.to) return "Pick your dates.";
  return null;
}

/**
 * A rate picked on the search (DR1's rules, kept from the Dropdown): by
 * the hour or trip keeps the first day and drops the last; by the day or
 * any rate drops the times; any rate drops a price sort, which has no rate
 * to order on.
 */
export function withUnit(params: URLSearchParams, unit: DriverUnit | ""): URLSearchParams {
  const next = new URLSearchParams(params);
  if (unit) next.set("unit", unit);
  else next.delete("unit");
  if (isTimed(unit)) next.delete("to");
  else {
    next.delete("start");
    next.delete("end");
  }
  if (!unit) next.delete("sort");
  return next;
}

/** A sort picked on the search: a price sort with no rate picked sorts by the day (the API 422s without one). */
export function withSort(params: URLSearchParams, sort: string): URLSearchParams {
  const next = new URLSearchParams(params);
  if (!sort || sort === "recommended") {
    next.delete("sort");
    return next;
  }
  next.set("sort", sort);
  if (!next.get("unit")) {
    next.set("unit", "day");
    next.delete("start");
    next.delete("end");
  }
  return next;
}

/** The body "Send request" posts for a driver alone (`POST /bookings`). */
export function driverRequestBody(
  driverId: string,
  unit: DriverUnit,
  window: { pickup_at: string; dropoff_at: string },
  car: string,
  note: string,
): {
  driver_id: string;
  driver_unit: DriverUnit;
  hire_car_details: string;
  pickup_at: string;
  dropoff_at: string;
  note_from_hirer?: string;
} {
  const n = note.trim();
  return {
    driver_id: driverId,
    driver_unit: unit,
    hire_car_details: car.trim(),
    pickup_at: window.pickup_at,
    dropoff_at: window.dropoff_at,
    ...(n ? { note_from_hirer: n } : {}),
  };
}
