import { apiGet, apiPost } from "./api.js";
import type { Money } from "./catalog-api.js";

/**
 * Cars for sale, the buyer's side (Phase 6 CS3b,
 * `openapi/customer-sales.yaml`). The reads are anonymous (`auth: false`)
 * and only ever return live listings, with no plate, logbook, surname or
 * phone. Reporting needs a sign-in.
 */

export type SaleBodyType = "sedan" | "suv" | "van" | "pickup" | "hatchback" | "wagon" | "truck" | "other";
export type SaleSort = "newest" | "price_asc" | "price_desc";

export interface SaleSeller {
  /** First name, or a dealer's trading name. Never the surname. */
  name: string;
  kind: "individual" | "dealer";
}

export interface SaleListingSummary {
  id: string;
  ref: string;
  make: string;
  model: string;
  year: number;
  body_type: SaleBodyType;
  mileage_km: number;
  transmission: "automatic" | "manual";
  fuel: "petrol" | "diesel" | "hybrid" | "electric";
  import_status: "locally_used" | "foreign_used" | "new";
  asking_price: Money;
  negotiable: boolean;
  county: string;
  photo_url: string | null;
  seller: SaleSeller;
  /** A demo seller's car (`lib/sample-listings.ts`): tagged, never for sale. */
  is_sample: boolean;
  live_at: string;
  /** CS4: the seller paid for a boost that's running now. Only a settled payment sets it. */
  boosted: boolean;
}

export interface SaleListingDetail extends SaleListingSummary {
  engine_cc: number | null;
  colour: string | null;
  accident_history: "none" | "minor" | "major";
  known_faults: string;
  /** The seller declared a lender (a bank) on the logbook. */
  encumbered: boolean;
  viewing_area: string;
  description: string | null;
  photo_urls: string[];
}

export interface SalePage {
  data: SaleListingSummary[];
  /** CS4: first page only, up to 4 boosted cars matching the same filters. */
  boosted: SaleListingSummary[];
  next_cursor: string | null;
  has_more: boolean;
}

export interface SaleFacets {
  total: number;
  from_price: Money | null;
  makes: Array<{ make: string; count: number }>;
  counties: Array<{ county: string; count: number }>;
}

export interface SaleSearchParams {
  make?: string | undefined;
  county?: string | undefined;
  body_type?: SaleBodyType | undefined;
  transmission?: "automatic" | "manual" | undefined;
  /** Integer cents. */
  price_min?: number | undefined;
  price_max?: number | undefined;
  year_min?: number | undefined;
  sort?: SaleSort | undefined;
  limit?: number | undefined;
  cursor?: string | undefined;
}

function qs(params: Record<string, string | number | undefined>): string {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") s.set(k, String(v));
  const str = s.toString();
  return str ? `?${str}` : "";
}

export function searchSaleListings(params: SaleSearchParams): Promise<SalePage> {
  return apiGet<SalePage>(`/sale-listings${qs({ ...params })}`, { auth: false });
}

export function getSaleFacets(): Promise<SaleFacets> {
  return apiGet<SaleFacets>("/sale-listings/facets", { auth: false });
}

export function getSaleListing(id: string): Promise<SaleListingDetail> {
  return apiGet<SaleListingDetail>(`/sale-listings/${encodeURIComponent(id)}`, { auth: false });
}

export type ReportReason = "scam" | "not_this_car" | "wrong_details" | "already_sold" | "offensive" | "other";

export function reportSaleListing(id: string, body: { reason: ReportReason; details?: string | null }) {
  return apiPost<{ id: string; status: "open" }>(`/sale-listings/${encodeURIComponent(id)}/reports`, body);
}

// --- Display words ------------------------------------------------------

/** Price bands for the filter, in shillings. `max` undefined = and above. */
export const PRICE_BANDS: Array<{ key: string; label: string; min?: number; max?: number }> = [
  { key: "u1m", label: "Under KES 1M", max: 1_000_000 },
  { key: "1-2m", label: "KES 1M to 2M", min: 1_000_000, max: 2_000_000 },
  { key: "2-4m", label: "KES 2M to 4M", min: 2_000_000, max: 4_000_000 },
  { key: "4-7m", label: "KES 4M to 7M", min: 4_000_000, max: 7_000_000 },
  { key: "7m+", label: "Over KES 7M", min: 7_000_000 },
];

export const BODY_LABELS: Record<SaleBodyType, string> = {
  sedan: "Saloon",
  suv: "SUV",
  van: "Van",
  pickup: "Pickup",
  hatchback: "Hatchback",
  wagon: "Station wagon",
  truck: "Truck",
  other: "Other",
};

export const IMPORT_LABELS: Record<SaleListingSummary["import_status"], string> = {
  locally_used: "Locally used",
  foreign_used: "Foreign used",
  new: "New",
};

export const ACCIDENT_LABELS: Record<SaleListingDetail["accident_history"], string> = {
  none: "None declared",
  minor: "Minor, declared by the seller",
  major: "Major, declared by the seller",
};

export const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export const km = (n: number): string => `${n.toLocaleString("en-KE")} km`;

// --- Viewings (CS3c) ------------------------------------------------------

export type ViewingSlot = "morning" | "afternoon" | "evening";
export type ViewingStatus = "requested" | "confirmed" | "declined" | "cancelled" | "lapsed" | "done";

/** A viewing request as the buyer sees it. `seller.phone` is set only while confirmed. */
export interface MySaleViewing {
  id: string;
  status: ViewingStatus;
  listing: { id: string; ref: string; title: string; county: string };
  preferred_day: string;
  preferred_slot: ViewingSlot;
  message: string | null;
  scheduled_at: string | null;
  place: string | null;
  decline_reason: string | null;
  cancelled_by: "buyer" | "seller" | "system" | null;
  cancel_reason: string | null;
  lapses_at: string | null;
  created_at: string;
  responded_at: string | null;
  // CS3d: the after-viewing answers.
  asked_at: string | null;
  buyer_answer: BuyerAnswer | null;
  seller_answer: "sold" | "available" | null;
  seller: { name: string; phone: string | null };
}

export type BuyerAnswer = "bought" | "deciding" | "not_bought";

/** "Did you buy it?" once the viewing day has passed (CS3d). */
export function answerMySaleViewing(id: string, answer: BuyerAnswer) {
  return apiPost<MySaleViewing>(`/me/sale-viewings/${encodeURIComponent(id)}/answer`, { answer });
}

export interface MySaleViewingPage {
  data: MySaleViewing[];
  next_cursor: string | null;
  has_more: boolean;
}

export const SLOT_LABELS: Record<ViewingSlot, string> = {
  morning: "Morning (8am to 12pm)",
  afternoon: "Afternoon (12pm to 4pm)",
  evening: "Evening (4pm to 7pm)",
};

export function requestSaleViewing(listingId: string, body: { preferred_day: string; preferred_slot: ViewingSlot; message?: string | null }) {
  return apiPost<MySaleViewing>(`/sale-listings/${encodeURIComponent(listingId)}/viewings`, body);
}

export function listMySaleViewings(cursor?: string): Promise<MySaleViewingPage> {
  return apiGet<MySaleViewingPage>(`/me/sale-viewings${qs({ limit: 50, cursor })}`);
}

export function cancelMySaleViewing(id: string, reason?: string | null) {
  return apiPost<MySaleViewing>(`/me/sale-viewings/${encodeURIComponent(id)}/cancel`, { reason: reason ?? null });
}
