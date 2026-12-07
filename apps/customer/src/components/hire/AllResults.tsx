import { useMemo } from "react";
import type { CatalogSearchParams } from "../../lib/catalog-api.js";
import { earliestPickupDay } from "../../lib/hire-dates.js";
import { listingBase } from "../../lib/vehicle-categories.js";
import { DatePill } from "../site/DatePill.js";
import { HireListingLayout } from "./HireListingLayout.js";
import { windowQuery } from "./hire-chips.js";
import { useHireParams } from "./hire-params.js";

/**
 * `/hire` with no type - "Vehicles on hire" (PR H4). Asks the catalog with
 * no `group`, which returns every live hire listing: cars, trucks and
 * machinery together, each card reading as its own type.
 *
 * Filters are the ones every type shares: county (a chip row in the
 * layout since C1) and dates. Dates narrow
 * to what is free on them, trucks included. No price ceiling and no price
 * sort here: a per-day car, a per-trip truck and a quote-first truck have
 * no one price to compare (`ALL_SORT_OPTIONS`); picking a type brings
 * them back.
 *
 * Not from a canvas; built from tokens.ts and
 * docs/plans/hire-search-first.md.
 */

const ALL_KEYS = ["county", "from", "to"] as const;

export function AllResults(): JSX.Element {
  const { get, set, clear, sort, type } = useHireParams();
  const county = get("county");
  const from = get("from");
  const to = get("to");
  const minDay = earliestPickupDay();

  const query = useMemo<CatalogSearchParams>(
    () => ({ sort, limit: 24, ...windowQuery(new URLSearchParams({ county, from, to })) }),
    [county, from, to, sort],
  );

  return (
    <HireListingLayout
      type={type}
      lede="Cars, trucks and machinery. Pick a type for more filters."
      emptyHint="Try another county or other dates."
      query={query}
      sort={sort}
      onSort={(v) => set({ sort: v || undefined })}
      tags={[]}
      onClearAll={() => clear(ALL_KEYS)}
      note={!!from !== !!to ? "Pick both dates to see what's free." : undefined}
      hrefFor={(v) => {
        const base = listingBase(v.category);
        // What each detail page reads: a truck's request form takes the
        // county as `from_county`; a car or a machine takes the dates.
        const carry = new URLSearchParams();
        if (base === "/trucks") {
          if (county) carry.set("from_county", county);
        } else if (from && to) {
          carry.set("from", from);
          carry.set("to", to);
        }
        const s = carry.toString();
        return `${base}/${v.id}${s ? `?${s}` : ""}`;
      }}
      bar={
        <>
          <DatePill
            label="From"
            value={from}
            min={minDay}
            onChange={(v) =>
              set({ from: v || undefined, ...(v && to && to < v ? { to: undefined } : {}) })
            }
          />
          <DatePill
            label="Until"
            value={to}
            min={from || minDay}
            onChange={(v) => set({ to: v || undefined })}
          />
        </>
      }
    />
  );
}
