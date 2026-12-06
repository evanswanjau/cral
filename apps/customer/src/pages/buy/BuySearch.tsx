import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { X } from "@phosphor-icons/react/dist/ssr/X";
import { ArrowsDownUp } from "@phosphor-icons/react/dist/ssr/ArrowsDownUp";
import { Car } from "@phosphor-icons/react/dist/ssr/Car";
import { CurrencyCircleDollar } from "@phosphor-icons/react/dist/ssr/CurrencyCircleDollar";
import { CalendarBlank } from "@phosphor-icons/react/dist/ssr/CalendarBlank";
import { MapPin } from "@phosphor-icons/react/dist/ssr/MapPin";
import { GearSix } from "@phosphor-icons/react/dist/ssr/GearSix";
import { Jeep } from "@phosphor-icons/react/dist/ssr/Jeep";
import { color, font } from "@cral/ui";
import { useSeo } from "../../lib/use-seo.js";
import {
  BODY_LABELS,
  PRICE_BANDS,
  getSaleFacets,
  searchSaleListings,
  type SaleBodyType,
  type SaleSearchParams,
  type SaleSort,
} from "../../lib/sales-api.js";
import { Dropdown } from "../../components/site/Dropdown.js";
import { Skeleton, VehicleCardSkeletonGrid } from "../../components/site/Skeleton.js";
import { EmptyFiltered, EmptyNone, ListError } from "../../components/hire/ListStates.js";
import { SaleCard } from "../../components/buy/SaleCard.js";
import { BuyAbout, SellYourCarButton } from "../../components/buy/buy-copy.js";

/**
 * `/buy` - cars for sale (Phase 6 CS3b, docs/plans/buy-and-sell-cars.md).
 * The `/hire` page's shape: heading with the live count, one filter bar
 * (make, price band, year, county, gearbox, body, sort), the set filters
 * as removable tags, the grid, "Show 24 more" on the cursor, and the few
 * lines for search engines below. Filters live in the URL so a filtered
 * list can be shared and the back button keeps it.
 *
 * Only live listings come back from the API. Nothing here says
 * "verified"; nothing offers to reserve a car.
 * Not from a canvas; built from tokens.ts.
 */

const PAGE = 24;
const YEARS = [2020, 2018, 2015, 2012, 2010, 2005];
const SORTS: Array<{ value: SaleSort; label: string }> = [
  { value: "newest", label: "Newest" },
  { value: "price_asc", label: "Price: low to high" },
  { value: "price_desc", label: "Price: high to low" },
];
const GEARBOX = [
  { value: "automatic", label: "Automatic" },
  { value: "manual", label: "Manual" },
];

type Key = "make" | "price" | "year" | "county" | "gearbox" | "body" | "sort";

function toQuery(p: URLSearchParams): SaleSearchParams {
  const band = PRICE_BANDS.find((b) => b.key === p.get("price"));
  const year = Number(p.get("year"));
  const sort = SORTS.find((s) => s.value === p.get("sort"))?.value;
  const gearbox = p.get("gearbox");
  const body = p.get("body");
  return {
    make: p.get("make") || undefined,
    county: p.get("county") || undefined,
    price_min: band?.min !== undefined ? band.min * 100 : undefined,
    price_max: band?.max !== undefined ? band.max * 100 : undefined,
    year_min: YEARS.includes(year) ? year : undefined,
    transmission: gearbox === "automatic" || gearbox === "manual" ? gearbox : undefined,
    body_type: body && body in BODY_LABELS ? (body as SaleBodyType) : undefined,
    sort,
    limit: PAGE,
  };
}

export function BuySearch(): JSX.Element {
  const [params, setParams] = useSearchParams();
  const query = toQuery(params);
  useSeo({
    title: "Cars for sale",
    description:
      "Used cars for sale in Kenya from private owners and dealers, each checked against its logbook by CRAL before it went live. Filter by make, price, year and county.",
    path: "/buy",
  });

  const set = (key: Key, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };
  const clearAll = () => setParams(params.get("sort") ? { sort: params.get("sort") as string } : {}, { replace: true });

  const facets = useQuery({ queryKey: ["sales", "facets"], queryFn: getSaleFacets, staleTime: 60_000 });
  const list = useInfiniteQuery({
    queryKey: ["sales", "search", query],
    queryFn: ({ pageParam }) => searchSaleListings(pageParam ? { ...query, cursor: pageParam } : query),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.has_more ? (last.next_cursor ?? undefined) : undefined),
  });
  const results = list.data?.pages.flatMap((p) => p.data) ?? [];
  // CS4: paid boosts, shown above the results on the first page.
  const boosted = list.data?.pages[0]?.boosted ?? [];
  const { isLoading, isError, hasNextPage, isFetchingNextPage } = list;

  const tags: Array<{ key: Key; label: string }> = [];
  if (query.make) tags.push({ key: "make", label: query.make });
  const band = PRICE_BANDS.find((b) => b.key === params.get("price"));
  if (band) tags.push({ key: "price", label: band.label });
  if (query.year_min) tags.push({ key: "year", label: `${query.year_min} or newer` });
  if (query.county) tags.push({ key: "county", label: query.county });
  if (query.transmission) tags.push({ key: "gearbox", label: query.transmission === "automatic" ? "Automatic" : "Manual" });
  if (query.body_type) tags.push({ key: "body", label: BODY_LABELS[query.body_type] });
  const anyFilter = tags.length > 0;

  return (
    <div>
      <div className="cral-hire" style={{ padding: "clamp(16px,2.6vw,28px) 16px clamp(40px,6vw,72px)" }}>
        <div style={{ maxWidth: 1240, margin: "0 auto", minWidth: 0 }}>
          <div style={{ margin: "4px 0 16px", display: "flex", gap: 16, alignItems: "flex-end", justifyContent: "space-between", flexWrap: "wrap" }}>
            <div style={{ minWidth: 0, flex: "1 1 320px" }}>
              <h1
                style={{
                  margin: "0 0 6px",
                  display: "flex",
                  alignItems: "baseline",
                  flexWrap: "wrap",
                  gap: "4px 12px",
                  font: `700 clamp(24px,2.8vw,32px)/1.1 ${font.display}`,
                  fontVariationSettings: "'wdth' 108",
                  letterSpacing: "-.025em",
                  color: color.ink,
                }}
              >
                Cars for sale
                {facets.data && (
                  <span style={{ font: `500 13px/1 ${font.mono}`, letterSpacing: ".04em", color: color.neutral[600] }}>
                    {facets.data.total} listed
                  </span>
                )}
              </h1>
              <p style={{ margin: 0, font: `400 14px/1.5 ${font.sans}`, color: color.neutral[600] }}>
                From owners and dealers. Each listing was checked against its logbook before it went live.
              </p>
            </div>
            <SellYourCarButton />
          </div>

          <div
            className="cral-filterbar cral-hire-bar"
            style={{
              background: "#FFFFFF",
              border: `1px solid ${color.neutral[200]}`,
              borderRadius: 16,
              padding: 8,
              marginBottom: anyFilter ? 10 : 16,
              boxShadow: "0 8px 22px rgba(11,15,26,.05)",
              display: "flex",
              alignItems: "center",
              gap: 8,
              flexWrap: "wrap",
            }}
          >
            <Dropdown
              variant="pill"
              label="Make"
              icon={<Car size={16} aria-hidden="true" />}
              value={query.make ?? ""}
              neutralValue=""
              placeholder="Any make"
              options={[{ value: "", label: "Any make" }, ...(facets.data?.makes ?? []).map((m) => ({ value: m.make, label: `${m.make} (${m.count})` }))]}
              onChange={(v) => set("make", v)}
            />
            <Dropdown
              variant="pill"
              label="Price"
              icon={<CurrencyCircleDollar size={16} aria-hidden="true" />}
              value={band?.key ?? ""}
              neutralValue=""
              placeholder="Any price"
              options={[{ value: "", label: "Any price" }, ...PRICE_BANDS.map((b) => ({ value: b.key, label: b.label }))]}
              onChange={(v) => set("price", v)}
            />
            <Dropdown
              variant="pill"
              label="Year"
              icon={<CalendarBlank size={16} aria-hidden="true" />}
              value={query.year_min ? String(query.year_min) : ""}
              neutralValue=""
              placeholder="Any year"
              options={[{ value: "", label: "Any year" }, ...YEARS.map((y) => ({ value: String(y), label: `${y} or newer` }))]}
              onChange={(v) => set("year", v)}
            />
            <Dropdown
              variant="pill"
              label="County"
              icon={<MapPin size={16} aria-hidden="true" />}
              value={query.county ?? ""}
              neutralValue=""
              placeholder="Any county"
              options={[{ value: "", label: "Any county" }, ...(facets.data?.counties ?? []).map((c) => ({ value: c.county, label: `${c.county} (${c.count})` }))]}
              onChange={(v) => set("county", v)}
            />
            <Dropdown
              variant="pill"
              label="Gearbox"
              icon={<GearSix size={16} aria-hidden="true" />}
              value={query.transmission ?? ""}
              neutralValue=""
              placeholder="Any gearbox"
              options={[{ value: "", label: "Any gearbox" }, ...GEARBOX]}
              onChange={(v) => set("gearbox", v)}
            />
            <Dropdown
              variant="pill"
              label="Body"
              icon={<Jeep size={16} aria-hidden="true" />}
              value={query.body_type ?? ""}
              neutralValue=""
              placeholder="Any body"
              options={[{ value: "", label: "Any body" }, ...Object.entries(BODY_LABELS).map(([value, label]) => ({ value, label }))]}
              onChange={(v) => set("body", v)}
            />
            <div className="cral-hire-sort">
              <Dropdown
                variant="pill"
                label="Sort"
                icon={<ArrowsDownUp size={16} aria-hidden="true" />}
                value={query.sort ?? "newest"}
                neutralValue="newest"
                placeholder="Newest"
                options={SORTS}
                onChange={(v) => set("sort", v === "newest" ? "" : v)}
              />
            </div>
          </div>

          {anyFilter && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 7, marginBottom: 16 }}>
              {tags.map((t) => (
                <button key={t.key} type="button" className="cral-tag" onClick={() => set(t.key, "")} aria-label={`Remove ${t.label}`}>
                  {t.label}
                  <X size={13} weight="bold" aria-hidden="true" />
                </button>
              ))}
              <button type="button" onClick={clearAll} className="cral-text-btn" style={{ color: color.cruzBlue }}>
                Clear all
              </button>
            </div>
          )}

          <div style={{ minHeight: 20, marginBottom: 12 }}>
            {isLoading ? (
              <Skeleton height={16} width={140} />
            ) : (
              anyFilter &&
              results.length > 0 && (
                <span style={{ font: `600 14px/1.4 ${font.sans}`, color: color.ink }}>
                  {results.length}
                  {hasNextPage ? "+" : ""} {results.length === 1 && !hasNextPage ? "match" : "matches"}
                </span>
              )
            )}
          </div>

          {isError && results.length === 0 && <ListError onRetry={() => void list.refetch()} />}

          {!isLoading &&
            !isError &&
            results.length === 0 &&
            (anyFilter ? (
              <EmptyFiltered title="No cars match." hint="Try another price band or county, or clear the filters." onClear={clearAll} />
            ) : (
              <EmptyNone noun="cars for sale" />
            ))}

          {boosted.length > 0 && (
            <div style={{ marginBottom: 22 }}>
              <div style={{ font: "500 10.5px/1.4 'IBM Plex Mono',monospace", letterSpacing: ".1em", color: "#5A6373", marginBottom: 10 }}>
                BOOSTED · PAID PLACEMENT
              </div>
              <div className="cral-hire-grid">
                {boosted.map((car, i) => (
                  <SaleCard key={`b-${car.id}`} car={car} index={i} />
                ))}
              </div>
            </div>
          )}

          {(results.length > 0 || isLoading) && (
            <div className="cral-hire-grid">
              {results.map((car, i) => (
                <SaleCard key={car.id} car={car} index={i} />
              ))}
              {isLoading && <VehicleCardSkeletonGrid count={8} />}
              {isFetchingNextPage && <VehicleCardSkeletonGrid count={4} />}
            </div>
          )}

          {list.isFetchNextPageError && !isFetchingNextPage && (
            <div style={{ paddingTop: 24 }}>
              <ListError onRetry={() => void list.fetchNextPage()} />
            </div>
          )}

          {hasNextPage && !isFetchingNextPage && !list.isFetchNextPageError && (
            <div style={{ display: "flex", justifyContent: "center", paddingTop: 24 }}>
              <button
                type="button"
                onClick={() => void list.fetchNextPage()}
                style={{
                  height: 44,
                  padding: "0 22px",
                  background: "#FFFFFF",
                  color: color.ink,
                  border: `1px solid ${color.neutral[200]}`,
                  borderRadius: 8,
                  font: `600 14px/1 ${font.sans}`,
                  cursor: "pointer",
                }}
              >
                Show {PAGE} more
              </button>
            </div>
          )}

          {!isLoading && !hasNextPage && results.length > 0 && (
            <p
              style={{
                margin: "26px 0 0",
                textAlign: "center",
                font: `500 12px/1.4 ${font.mono}`,
                letterSpacing: ".08em",
                color: color.neutral[400],
              }}
            >
              {anyFilter ? "THAT'S EVERY ONE MATCHING THESE FILTERS" : "THAT'S EVERY ONE LISTED"}
            </p>
          )}
        </div>
      </div>
      <BuyAbout />
    </div>
  );
}
