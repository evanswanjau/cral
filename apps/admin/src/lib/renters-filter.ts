/**
 * The Renters queue's filter, read from `?filter=` so a link (the Inbox's
 * Renters row, Phase 7 O1) can open it on Pending. Anything else reads as
 * "all". Pure, so the mapping is tested.
 */
export const RENTER_FILTERS = ["all", "pending", "verified", "rejected"] as const;
export type RenterFilter = (typeof RENTER_FILTERS)[number];

export function renterFilterFrom(search: string | URLSearchParams): RenterFilter {
  const params = typeof search === "string" ? new URLSearchParams(search) : search;
  const v = params.get("filter");
  return (RENTER_FILTERS as readonly string[]).includes(v ?? "") ? (v as RenterFilter) : "all";
}
