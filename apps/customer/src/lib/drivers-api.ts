import { apiGet } from "./api.js";
import type { Money } from "./catalog-api.js";

/**
 * Drivers for hire (docs/plans/drivers.md) - the public catalog side,
 * `openapi/customer-catalog.yaml`. A thin projection: the driver's full
 * name, county, rates, and who they drive for.
 */

export type DriverUnit = "day" | "hour" | "trip";

export interface PublicDriver {
  id: string;
  display_name: string;
  county: string;
  rates: { day: Money | null; hour: Money | null; trip: Money | null };
  merchant_id: string;
  /** A sample merchant's driver: shown tagged, never bookable (409 `sample_listing`). */
  sample: boolean;
  merchant_name: string;
  /** API path of the driver's photo (DR2), or null - load it with `photoSrc`. */
  photo_url: string | null;
}

/** The `/drivers` search (DR1): every filter is the server's, paged by cursor. */
export interface DriverSearchParams {
  county?: string;
  unit?: DriverUnit;
  /** A window, both or neither: drivers booked over it are left out. */
  pickup_at?: string;
  dropoff_at?: string;
  /** A price sort orders on `unit`'s rate, so it needs `unit`. */
  sort?: "recommended" | "price_asc" | "price_desc";
  cursor?: string;
  limit?: number;
}

export interface DriverPage {
  data: PublicDriver[];
  has_more: boolean;
  next_cursor: string | null;
  total_count: number;
}

export function listDrivers(params: DriverSearchParams = {}) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "") q.set(k, String(v));
  }
  const s = q.toString();
  return apiGet<DriverPage>(`/catalog/drivers${s ? `?${s}` : ""}`);
}

/** Counties with a live driver, busiest first - the county picker. */
export function getDriverCounties() {
  return apiGet<{ counties: Array<{ county: string; count: number }> }>("/catalog/drivers/counties");
}

export function getDriver(id: string) {
  return apiGet<PublicDriver>(`/catalog/drivers/${id}`);
}

/**
 * Drivers for a self-drive car: `owner` - the car's own owner's, shown
 * whenever there are any; `other_owners` - only when the owner has none,
 * and booking one sends a second, linked request to that driver's owner.
 */
export function driversForCar(vehicleId: string) {
  return apiGet<{ source: "owner" | "other_owners"; data: PublicDriver[] }>(`/catalog/vehicles/${vehicleId}/drivers`);
}

export const UNIT_WORD: Record<DriverUnit, string> = { day: "day", hour: "hour", trip: "trip" };

/** "KES 3,000 / day · KES 500 / hour" - only the rates the driver offers. */
export function rateLine(d: PublicDriver): string {
  const fmt = (m: Money) => `KES ${(m.amount / 100).toLocaleString("en-KE")}`;
  return (["day", "hour", "trip"] as const)
    .filter((u) => d.rates[u])
    .map((u) => `${fmt(d.rates[u]!)} / ${UNIT_WORD[u]}`)
    .join(" · ");
}

/**
 * The driver's part of a quote, in cents - the same rules the server
 * prices on (inclusive days, hours rounded up, a flat trip). Shown before
 * sending; the server's own figure is what is charged.
 */
export function driverQuote(d: PublicDriver, unit: DriverUnit, days: number, hours: number): number | null {
  const rate = d.rates[unit];
  if (!rate) return null;
  if (unit === "trip") return rate.amount;
  if (unit === "hour") return hours > 0 ? rate.amount * hours : null;
  return days > 0 ? rate.amount * days : null;
}
