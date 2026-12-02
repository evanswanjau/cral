import { apiGet } from "./api.js";
import type { HireGroup } from "./vehicle-categories.js";

/**
 * Typed client for the public catalog (`openapi/customer-catalog.yaml`).
 * Every call is anonymous - `auth: false` so no bearer header is attached
 * and a stale token can't turn a public read into a 401.
 */

const API_BASE_URL = import.meta.env.VITE_API_URL ?? "http://localhost:4000";

export interface Money {
  amount: number;
  currency: string;
}

export interface RatingSummary {
  average: number;
  count: number;
}

export interface CatalogOwner {
  display_name: string;
  since: string;
  listed_count: number;
  /** null until a hirer has ever rated this owner - nothing fabricated. */
  rating: RatingSummary | null;
}

export interface CatalogVehicleSummary {
  id: string;
  listing_ref: string | null;
  make: string;
  model: string;
  year: string;
  category: "sedan" | "suv" | "van" | "truck" | "machinery";
  registration: string;
  transmission: string;
  fuel: string;
  colour: string | null;
  seats: number;
  /** Set only when `category` is `truck` (PR T1). */
  truck_type: string | null;
  /** Kilograms, set only for a truck. */
  payload_kg: number | null;
  /** Set only when `category` is `machinery` (PR H1). */
  machine_type: string | null;
  /** "serial": a machine with no plate - `registration` is its serial number. */
  registration_kind: "plate" | "serial";
  chauffeured: boolean;
  county: string | null;
  daily_rate: Money;
  /** What `daily_rate`/`hourly_rate`/`trip_rate` actually prices a booking on (owner's call, 2026-09-23). */
  hiring_unit: "day" | "hour" | "trip" | "km" | "tonne";
  hourly_rate: Money | null;
  trip_rate: Money | null;
  /** Trucks only (PR T3): guide rates - the owner prices each job by quote. */
  km_rate: Money | null;
  tonne_rate: Money | null;
  /** "Doesn't move for less than", shown beside the guide rate. */
  minimum_charge: Money | null;
  /** True when a request here gets a price from the owner rather than an instant total. */
  quoted: boolean;
  /** A sample merchant's listing: shown tagged, never bookable (409 `sample_listing`). */
  sample: boolean;
  verified: boolean;
  primary_photo_url: string | null;
  owner: CatalogOwner;
  created_at: string;
}

export interface DocumentCleared {
  kind: "logbook" | "comprehensive_insurance" | "tracker_certificate";
  label: string;
  cleared: boolean;
}

/** One review left on a hire of this car. `text` may be a bare score. */
export interface VehicleReview {
  id: string;
  who: string;
  stars: number;
  text: string | null;
  when: string;
}

export interface CatalogVehicleDetail extends CatalogVehicleSummary {
  minimum_hire_days: number;
  photo_urls: string[];
  documents_cleared: DocumentCleared[];
  /** The owner's whole-account score, across every car they list. */
  owner_rating: RatingSummary | null;
  /**
   * This car's own score - a different set from `owner_rating`, and the
   * one the masthead claims to show. null, never all-zero, until rated.
   */
  rating: RatingSummary | null;
  /** Newest ten reviews of hires of this car. */
  reviews: VehicleReview[];
}

export interface CatalogCollection {
  key: string;
  kicker: string;
  title: string;
  sub: string;
  vehicles: CatalogVehicleSummary[];
}

export interface CatalogPage {
  data: CatalogVehicleSummary[];
  next_cursor: string | null;
  has_more: boolean;
}

export interface CatalogSearchParams {
  county?: string;
  from?: string;
  to?: string;
  /** cars = sedan + suv + van (PR H1); `category` narrows inside it. */
  group?: HireGroup;
  category?: CatalogVehicleSummary["category"];
  max_price?: number;
  seats_min?: number;
  transmission?: "automatic" | "manual";
  truck_type?: string;
  payload_min_kg?: number;
  machine_type?: string;
  /** PR H3: "fixed" = an instant total, "quote" = the owner prices it. */
  priced?: "fixed" | "quote";
  chauffeured?: boolean;
  sort?: "recommended" | "price_asc" | "price_desc" | "newest" | "rating_desc";
  cursor?: string;
  limit?: number;
}

function qs(params: Record<string, string | number | boolean | undefined>): string {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "") s.set(k, String(v));
  }
  const str = s.toString();
  return str ? `?${str}` : "";
}

export function searchCatalog(params: CatalogSearchParams): Promise<CatalogPage> {
  return apiGet<CatalogPage>(`/catalog/vehicles${qs({ ...params })}`, { auth: false });
}

export function getCatalogVehicle(id: string): Promise<CatalogVehicleDetail> {
  return apiGet<CatalogVehicleDetail>(`/catalog/vehicles/${encodeURIComponent(id)}`, {
    auth: false,
  });
}

export interface CatalogCounty {
  county: string;
  vehicle_count: number;
}

/** Counties with at least one live listing, busiest first. Takes no argument: it is passed straight to `queryFn`. */
export function getCounties(): Promise<{ counties: CatalogCounty[] }> {
  return apiGet<{ counties: CatalogCounty[] }>("/catalog/counties", { auth: false });
}

/** The same, counting one hire group only (PR H1), so a trucks page never offers a cars-only county. */
export function getGroupCounties(group: HireGroup): Promise<{ counties: CatalogCounty[] }> {
  return apiGet<{ counties: CatalogCounty[] }>(`/catalog/counties${qs({ group })}`, { auth: false });
}

/** One Hire door: how many live listings, and the cheapest in its own unit (null if none priced). */
export interface HireGroupSummary {
  count: number;
  from: Money | null;
  unit: "day" | "hour" | "trip" | null;
}

/** Count + from-price for cars, trucks and machinery (PR H1). */
export function getHireSummary(): Promise<Record<HireGroup, HireGroupSummary>> {
  return apiGet<Record<HireGroup, HireGroupSummary>>("/catalog/hire-summary", { auth: false });
}

export function getCollections(): Promise<{ collections: CatalogCollection[] }> {
  return apiGet<{ collections: CatalogCollection[] }>("/catalog/collections", { auth: false });
}

/** A relative photo path from the API turned into a load-able URL. */
export function photoSrc(relativePath: string): string {
  return `${API_BASE_URL}${relativePath}`;
}

/** "KES 4,200" - display formatting is the client's job (spec §2). */
export function formatMoney(m: Money): string {
  return `${m.currency} ${Math.round(m.amount / 100).toLocaleString("en-KE")}`;
}
