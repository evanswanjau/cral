import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { formatKes, type SlipLine } from "@cral/ui/v2";
import { apiGet } from "./api.js";
import type { CatalogVehicleDetail, Money } from "./catalog-api.js";
import type { DriverUnit, PublicDriver } from "./drivers-api.js";
import { hireInstants } from "./hire-dates.js";

/**
 * The live price slip's figures (Phase 7 C3), from
 * `GET /catalog/vehicles/{id}/quote` - priced by the same functions
 * `POST /bookings` uses. The client never multiplies or adds a price: it
 * formats the API's own cents, and the slip's total is the API's `total`.
 */

export interface HireQuoteLine {
  id: "hire" | "driver";
  unit: "day" | "hour" | "trip";
  quantity: number;
  rate: Money;
  amount: Money;
  /** Another owner's driver: booked and paid on its own. */
  separate: boolean;
}

export interface HireQuote {
  quoted: boolean;
  lines: HireQuoteLine[];
  total: Money | null;
}

export function getHireQuote(
  vehicleId: string,
  q: { pickup_at: string; dropoff_at: string; driver_id?: string | undefined },
): Promise<HireQuote> {
  const p = new URLSearchParams({ pickup_at: q.pickup_at, dropoff_at: q.dropoff_at });
  if (q.driver_id) p.set("driver_id", q.driver_id);
  return apiGet<HireQuote>(`/catalog/vehicles/${encodeURIComponent(vehicleId)}/quote?${p}`);
}

function hireLabel(l: HireQuoteLine): string {
  if (l.unit === "trip") return "Trip";
  const word = l.unit === "hour" ? "hour" : "day";
  return `${l.quantity} ${word}${l.quantity === 1 ? "" : "s"}`;
}

/** "Total", or "Total, 2 payments" when another owner's driver is paid on its own. */
export function slipTotalLabel(q: HireQuote): string {
  return q.lines.some((l) => l.separate) ? "Total, 2 payments" : "Total";
}

/**
 * The API's lines as `PriceSlip` lines: labels and formatting only. A
 * driver alone (C4: no `hire` line) is labelled by what is hired - "3
 * days", "5 hours", "Trip" - since the whole slip is the driver.
 */
export function slipLines(q: HireQuote): SlipLine[] {
  const driverOnly = q.lines.every((l) => l.id === "driver" && !l.separate);
  return q.lines.map((l) => {
    const detail = l.unit === "trip" ? undefined : `${formatKes(l.rate.amount)} x ${l.quantity}`;
    const label = l.id === "hire" || driverOnly ? hireLabel(l) : l.separate ? "Driver (separate payment)" : "Driver";
    return { id: l.id, label, ...(detail ? { detail } : {}), cents: l.amount.amount };
  });
}

/**
 * The quote for these dates (and driver), shared by the booking panel, the
 * phone bar and the booking page through one query key. Off for a quoted
 * listing (the owner prices it) and until both days are picked in order.
 */
export function useHireQuote(car: Pick<CatalogVehicleDetail, "id" | "quoted"> | undefined, from: string, to: string, driverId: string) {
  const ready = !!car && !car.quoted && !!from && !!to && from <= to;
  return useQuery({
    queryKey: ["catalog", "quote", car?.id ?? "", from, to, driverId],
    queryFn: () => getHireQuote(car!.id, { ...hireInstants(from, to), driver_id: driverId || undefined }),
    enabled: ready,
    placeholderData: keepPreviousData,
    retry: false,
    staleTime: 60_000,
  });
}

/** `GET /catalog/drivers/{id}/quote` (C4): a driver for the renter's own car. */
export function getDriverQuote(
  driverId: string,
  q: { pickup_at: string; dropoff_at: string; unit: DriverUnit },
): Promise<HireQuote> {
  const p = new URLSearchParams({ pickup_at: q.pickup_at, dropoff_at: q.dropoff_at, unit: q.unit });
  return apiGet<HireQuote>(`/catalog/drivers/${encodeURIComponent(driverId)}/quote?${p}`);
}

/**
 * The driver page's quote for this rate and window (C4). Off for a sample
 * (never bookable) and until the window is complete and in order
 * (`driverWindow`), so it is never asked for a figure the request would
 * refuse on its face.
 */
export function useDriverQuote(
  driver: Pick<PublicDriver, "id" | "sample"> | undefined,
  unit: DriverUnit | "",
  window: { pickup_at: string; dropoff_at: string } | null,
) {
  const ready = !!driver && !driver.sample && !!unit && !!window;
  return useQuery({
    queryKey: ["catalog", "driver-quote", driver?.id ?? "", unit, window?.pickup_at ?? "", window?.dropoff_at ?? ""],
    queryFn: () => getDriverQuote(driver!.id, { ...window!, unit: unit as DriverUnit }),
    enabled: ready,
    placeholderData: keepPreviousData,
    retry: false,
    staleTime: 60_000,
  });
}
