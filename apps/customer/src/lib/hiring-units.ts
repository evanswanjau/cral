import type { CatalogVehicleSummary, Money } from "./catalog-api.js";

/**
 * Hiring cadence (owner's call, 2026-09-23) - mirrors
 * `apps/api/src/modules/vehicles/hiring-units.ts`.
 *
 * A pre-submit total comes from the API's own quote since Phase 7 C3
 * (`lib/hire-quote.ts`, `GET /catalog/vehicles/{id}/quote`); this file
 * only names units and picks the rate a listing is advertised at.
 */

export const HIRING_UNIT_LABEL: Record<CatalogVehicleSummary["hiring_unit"], string> = {
  day: "day",
  hour: "hour",
  trip: "trip",
  km: "km",
  tonne: "tonne",
};

/** The rate that actually prices a booking for this listing - not always `daily_rate`. */
export function unitRate(
  car: Pick<CatalogVehicleSummary, "hiring_unit" | "daily_rate" | "hourly_rate" | "trip_rate"> &
    Partial<Pick<CatalogVehicleSummary, "km_rate" | "tonne_rate">>,
): Money {
  if (car.hiring_unit === "hour" && car.hourly_rate) return car.hourly_rate;
  if (car.hiring_unit === "trip" && car.trip_rate) return car.trip_rate;
  if (car.hiring_unit === "km" && car.km_rate) return car.km_rate;
  if (car.hiring_unit === "tonne" && car.tonne_rate) return car.tonne_rate;
  return car.daily_rate;
}
