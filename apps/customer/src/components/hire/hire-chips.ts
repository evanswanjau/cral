import type { CatalogSearchParams } from "../../lib/catalog-api.js";
import { typeChangeHref, type HireType } from "./hire-params.js";

/**
 * The `/hire` chip rows (Phase 7 C1, the approved preview's
 * `HireSearch.tsx`): county chips and type chips, each one a change to
 * the querystring the results already read. No town chips: the catalog
 * knows a listing's county only (decision 1 in
 * docs/superpowers/plans/2026-12-07-c1-home-search.md).
 */

/** How many county chips show before "All counties". */
export const COUNTY_CHIPS = 6;

/**
 * The busiest counties first, as the API orders them; a picked county
 * that isn't among them goes in front, so the selection is always on
 * screen.
 */
export function countyChips(counties: string[], selected: string, n = COUNTY_CHIPS): string[] {
  const top = counties.slice(0, n);
  return selected && !top.includes(selected) ? [selected, ...top] : top;
}

/** A copy with `county` set, or removed when tapped again (or empty). Every other key stays. */
export function withCounty(params: URLSearchParams, county: string): URLSearchParams {
  const next = new URLSearchParams(params);
  if (!county || params.get("county") === county) next.delete("county");
  else next.set("county", county);
  return next;
}

/** The "All counties" pick list: sets the county, never toggles it off. */
export function pickCounty(params: URLSearchParams, county: string): URLSearchParams {
  const next = new URLSearchParams(params);
  if (county) next.set("county", county);
  else next.delete("county");
  return next;
}

/** A type chip: a new list keeping where and when. Tapping the picked type goes back to All. */
export function typeChipHref(current: HireType, tapped: Exclude<HireType, "all">, params: URLSearchParams): string {
  return typeChangeHref(tapped === current ? "all" : tapped, params);
}

/** County and dates in the catalog's own keys; a date only as a pair (a lone one is a 422). */
export function windowQuery(params: URLSearchParams): Pick<CatalogSearchParams, "county" | "from" | "to"> {
  const q: Pick<CatalogSearchParams, "county" | "from" | "to"> = {};
  const county = params.get("county");
  const from = params.get("from");
  const to = params.get("to");
  if (county) q.county = county;
  if (from && to) {
    q.from = from;
    q.to = to;
  }
  return q;
}
