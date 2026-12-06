import { apiGet } from "./api.js";

/** `openapi/admin-search.yaml` (Phase 7 R6). */
export type SearchKind = "booking" | "vehicle" | "sale" | "merchant" | "person";

export interface SearchHit {
  kind: SearchKind;
  id: string;
  ref: string | null;
  title: string;
  detail: string | null;
  status: string | null;
}

/** Stale answers are dropped by the caller (CommandPalette's sequence check). */
export function searchAdmin(q: string): Promise<{ data: SearchHit[] }> {
  return apiGet<{ data: SearchHit[] }>(`/admin/search?q=${encodeURIComponent(q)}`);
}

export const KIND_LABEL: Record<SearchKind, string> = {
  booking: "Booking",
  vehicle: "Listing",
  sale: "Car for sale",
  merchant: "Merchant",
  person: "Person",
};

/** Reviews keep a full page (spec 5.3); lookups open in the side panel. */
export const OPENS_FULL_PAGE: Record<SearchKind, boolean> = {
  booking: false,
  vehicle: true,
  sale: true,
  merchant: false,
  person: false,
};

export function hitPath(h: SearchHit): string {
  switch (h.kind) {
    case "booking":
      return `/bookings/${h.id}`;
    case "vehicle":
      return `/vehicles/${h.id}`;
    case "sale":
      return `/sales/${h.id}`;
    case "merchant":
      return `/merchants/${h.id}`;
    case "person":
      return `/renters/${h.id}`;
  }
}
