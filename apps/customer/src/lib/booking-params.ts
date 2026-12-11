import { useLocation, useSearchParams } from "react-router-dom";
import type { CatalogVehicleDetail } from "./catalog-api.js";
import { earliestPickupDay, hireDays } from "./hire-dates.js";
import { listingBase } from "./vehicle-categories.js";

/** A real `YYYY-MM-DD`, so a mangled link never reaches a date function. */
export function isDay(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00.000Z`));
}

/**
 * The dates and driver a renter picked on a listing (Phase 7 C3), kept in
 * the address (`from`, `to`, `driver`) rather than in the panel's state, so
 * the booking panel, the phone bar and a reload all read the same choice -
 * and the same quote query.
 */
export function useBookingParams() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const minDay = earliestPickupDay();
  const rawFrom = params.get("from") ?? "";
  const rawTo = params.get("to") ?? "";
  // A day already past (an old link) or not a day at all is dropped.
  const from = isDay(rawFrom) && rawFrom >= minDay ? rawFrom : "";
  const to = from && isDay(rawTo) && rawTo >= from ? rawTo : "";
  const driverId = params.get("driver") ?? "";

  const set = (patch: { from?: string; to?: string; driver?: string }) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    // `replace`, and the router state kept: the back link to the search
    // results reads it (CarDetail).
    setParams(next, { replace: true, state: location.state });
  };
  return { from, to, driverId, minDay, set };
}

/** Where "Request to book" goes: the listing's own booking path, as today. */
export function bookingHref(car: Pick<CatalogVehicleDetail, "id" | "category">, from: string, to: string, driverId: string): string {
  const path = car.category === "truck" ? "request" : "book";
  return `${listingBase(car.category)}/${car.id}/${path}?from=${from}&to=${to}${driverId ? `&driver=${driverId}` : ""}`;
}

/**
 * The dates a car or machine's quote is asked for: none while the pair is
 * below the listing's minimum (a date rule the panel states itself), so
 * the panel and the phone bar always share one quote query.
 */
export function quoteDates(
  car: Pick<CatalogVehicleDetail, "hiring_unit" | "minimum_hire_days">,
  from: string,
  to: string,
): { from: string; to: string; belowMinimum: boolean } {
  const days = hireDays(from, to);
  const belowMinimum = car.hiring_unit === "day" && days > 0 && days < car.minimum_hire_days;
  return belowMinimum ? { from: "", to: "", belowMinimum } : { from, to, belowMinimum };
}
