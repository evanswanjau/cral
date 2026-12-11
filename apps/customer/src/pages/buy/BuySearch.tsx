import { useState, type MouseEvent, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { X } from "@phosphor-icons/react/dist/ssr/X";
import { ArrowsDownUp } from "@phosphor-icons/react/dist/ssr/ArrowsDownUp";
import { Car } from "@phosphor-icons/react/dist/ssr/Car";
import { CurrencyCircleDollar } from "@phosphor-icons/react/dist/ssr/CurrencyCircleDollar";
import { CalendarBlank } from "@phosphor-icons/react/dist/ssr/CalendarBlank";
import { GearSix } from "@phosphor-icons/react/dist/ssr/GearSix";
import { Jeep } from "@phosphor-icons/react/dist/ssr/Jeep";
import { Button, Chip, ChipRow, EmptyState, ErrorState, Icon, ListingCard, OfflineState, Sheet, SlowBar, useOnline } from "@cral/ui/v2";
import { useSeo } from "../../lib/use-seo.js";
import { useSlow } from "../../lib/use-slow.js";
import {
  BODY_LABELS,
  PRICE_BANDS,
  getSaleFacets,
  searchSaleListings,
  type SaleBodyType,
  type SaleListingSummary,
  type SaleSearchParams,
  type SaleSort,
} from "../../lib/sales-api.js";
import { Dropdown } from "../../components/site/Dropdown.js";
import { CardSkeleton } from "../../components/site/CardSkeleton.js";
import { SampleTag } from "../../components/site/SampleTag.js";
import { COUNTY_CHIPS, countyChips, pickCounty, withCounty } from "../../components/hire/hire-chips.js";
import { countiesByCount, saleCardProps } from "../../components/buy/sale-card-props.js";
import { BuyAbout, SellYourCarLink } from "../../components/buy/buy-copy.js";
import "../../components/hire/hire.css";
import "../../components/buy/buy.css";

/**
 * `/buy` - cars for sale (Phase 6 CS3b), on v2 in Phase 7 C5 from the
 * approved preview's frame: county chips over v2 one-photo cards, the
 * make, price, year, gearbox, body and Sort pills kept (as `/hire` kept
 * its pills), the set filters as removable tags, "Show 24 more", and the
 * few lines for search engines below. Filters live in the URL so a
 * filtered list can be shared and Back keeps it.
 *
 * Only live listings come back. Paid boosts sit above the results on the
 * first page under "Boosted · paid placement", and only a boosted car is
 * skewed. Nothing says "verified"; nothing offers to reserve a car.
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
    body_type: body && Object.hasOwn(BODY_LABELS, body) ? (body as SaleBodyType) : undefined,
    sort,
    limit: PAGE,
  };
}

/** v2 cards for cars for sale; a plain click opens in-app with the search kept for "Back to results". */
function SaleCards({
  cars,
  keyPrefix = "",
  eager = false,
  onOpen,
}: {
  cars: SaleListingSummary[];
  keyPrefix?: string;
  /** Only the grid on top loads its first two photos eagerly. */
  eager?: boolean;
  onOpen: (car: SaleListingSummary) => void;
}): JSX.Element {
  return (
    <>
      {cars.map((car, i) => {
        const { sample, ...card } = saleCardProps(car);
        return (
          <ListingCard
            key={`${keyPrefix}${car.id}`}
            href={`/buy/${car.id}`}
            {...card}
            priority={eager && i < 2}
            badge={sample ? <SampleTag /> : undefined}
            onOpen={(e: MouseEvent<HTMLAnchorElement>) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
              e.preventDefault();
              onOpen(car);
            }}
          />
        );
      })}
    </>
  );
}

export function BuySearch(): JSX.Element {
  const navigate = useNavigate();
  const online = useOnline();
  const [params, setParams] = useSearchParams();
  const [pickOpen, setPickOpen] = useState(false);
  const query = toQuery(params);
  useSeo({
    title: "Cars for sale",
    description:
      "Used cars for sale in Kenya from private owners and dealers, each checked against its logbook by CRAL before it went live. Filter by make, price, year and county.",
    path: "/buy",
  });

  const replace = (next: URLSearchParams) => setParams(next, { replace: true });
  const set = (key: Key, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    replace(next);
  };
  // Clearing filters keeps the sort.
  const clearAll = () => replace(new URLSearchParams(params.get("sort") ? { sort: params.get("sort") as string } : {}));

  const facets = useQuery({ queryKey: ["sales", "facets"], queryFn: getSaleFacets, staleTime: 60_000 });
  const allCounties = countiesByCount(facets.data?.counties ?? []);
  const county = query.county ?? "";
  const chips = countyChips(allCounties, county);

  const list = useInfiniteQuery({
    queryKey: ["sales", "search", query],
    queryFn: ({ pageParam }) => searchSaleListings(pageParam ? { ...query, cursor: pageParam } : query),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.has_more ? (last.next_cursor ?? undefined) : undefined),
  });
  const results = list.data?.pages.flatMap((p) => p.data) ?? [];
  // CS4: paid boosts above the results on the first page; anything not boosted is dropped.
  const boosted = (list.data?.pages[0]?.boosted ?? []).filter((c) => c.boosted && !c.is_sample);
  const { isError, hasNextPage, isFetchingNextPage } = list;
  // Pending, not isLoading: offline, TanStack pauses the first request.
  const isLoading = list.isPending && list.fetchStatus === "fetching";
  const paused = list.isPending && list.fetchStatus === "paused";
  const slow = useSlow(isLoading);
  const retry = () => void list.refetch();
  const open = (car: SaleListingSummary) => navigate(`/buy/${car.id}`, { state: { buySearch: params.toString() } });

  // County is a chip, so not also a tag.
  const tags: Array<{ key: Key; label: string }> = [];
  if (query.make) tags.push({ key: "make", label: query.make });
  const band = PRICE_BANDS.find((b) => b.key === params.get("price"));
  if (band) tags.push({ key: "price", label: band.label });
  if (query.year_min) tags.push({ key: "year", label: `${query.year_min} or newer` });
  if (query.transmission) tags.push({ key: "gearbox", label: query.transmission === "automatic" ? "Automatic" : "Manual" });
  if (query.body_type) tags.push({ key: "body", label: BODY_LABELS[query.body_type] });
  const anyFilter = tags.length > 0 || !!county;

  let body: ReactNode;
  if (results.length === 0 && (paused || (!online && list.isPending))) {
    body = <OfflineState onRetry={retry} />;
  } else if (isError && results.length === 0) {
    body = online ? <ErrorState onRetry={retry} /> : <OfflineState onRetry={retry} />;
  } else if (!list.isPending && results.length === 0) {
    body = anyFilter ? (
      <EmptyState
        title="No cars match"
        action={
          <Button variant="secondary" onClick={clearAll}>
            Clear filters
          </Button>
        }
      >
        Try another price or county.
      </EmptyState>
    ) : (
      <EmptyState title="No cars for sale yet">Check back soon.</EmptyState>
    );
  } else {
    body = (
      <div className="cral-grid" aria-busy={isLoading || isFetchingNextPage || undefined}>
        <SaleCards cars={results} eager={boosted.length === 0} onOpen={open} />
        {(isLoading || isFetchingNextPage) && Array.from({ length: isLoading ? 6 : 3 }, (_, i) => <CardSkeleton key={`s${i}`} />)}
      </div>
    );
  }

  return (
    <div>
      <div className="cral-hire">
        <div className="cral-hire__head cral-buy-head">
          <div>
            <h1 className="cr-title cral-hire__h">
              Cars for sale
              {facets.data && <span className="cral-hire__listed">{facets.data.total} listed</span>}
            </h1>
            <p className="cral-hire__lede">From owners and dealers. Listings are checked against the logbook before they go live.</p>
          </div>
          <SellYourCarLink />
        </div>

        <div className="cral-hire__chips">
          <ChipRow label="County">
            {chips.map((c) => (
              <Chip key={c} icon="pin" selected={county === c} onClick={() => replace(withCounty(params, c))}>
                {c}
              </Chip>
            ))}
            {allCounties.length > COUNTY_CHIPS && (
              <button type="button" className="cr-chip" aria-haspopup="dialog" onClick={() => setPickOpen(true)}>
                <Icon name="list" size={16} />
                All counties
              </button>
            )}
          </ChipRow>
        </div>

        <div className="cral-hire__bar cral-hire-bar">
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

        {tags.length > 0 && (
          <div className="cral-hire__tags">
            {tags.map((t) => (
              <button key={t.key} type="button" className="cral-tag" onClick={() => set(t.key, "")} aria-label={`Remove ${t.label}`}>
                {t.label}
                <X size={13} weight="bold" aria-hidden="true" />
              </button>
            ))}
          </div>
        )}

        <div className="cral-hire__count" aria-live="polite">
          {!isLoading && anyFilter && results.length > 0 && (
            <span className="cral-hire__matches">
              {results.length}
              {hasNextPage ? "+" : ""} {results.length === 1 && !hasNextPage ? "match" : "matches"}
            </span>
          )}
          {anyFilter && (
            <button type="button" onClick={clearAll} className="cral-text-btn cral-hire__clear">
              Clear all
            </button>
          )}
        </div>

        {boosted.length > 0 && (
          <section className="cral-buy-boosted" aria-labelledby="buy-boosted">
            <h2 id="buy-boosted" className="cral-buy-boosted__label">
              Boosted · paid placement
            </h2>
            <div className="cral-grid">
              <SaleCards cars={boosted} keyPrefix="b-" eager onOpen={open} />
            </div>
          </section>
        )}

        {slow && <SlowBar />}
        {body}

        {list.isFetchNextPageError && !isFetchingNextPage && (
          <div className="cral-hire__more">
            {online ? <ErrorState onRetry={() => void list.fetchNextPage()} /> : <OfflineState onRetry={() => void list.fetchNextPage()} />}
          </div>
        )}
        {hasNextPage && !isFetchingNextPage && !list.isFetchNextPageError && (
          <div className="cral-hire__more">
            <Button variant="secondary" onClick={() => void list.fetchNextPage()}>
              Show {PAGE} more
            </Button>
          </div>
        )}
        {!isLoading && !hasNextPage && results.length > 0 && (
          <p className="cral-hire__end">{anyFilter ? "That's every one matching." : "That's every one listed."}</p>
        )}

        <Sheet open={pickOpen} onClose={() => setPickOpen(false)} title="Choose a county">
          <ul className="cral-picklist">
            {allCounties.map((c) => (
              <li key={c}>
                <button
                  type="button"
                  aria-pressed={county === c}
                  onClick={() => {
                    replace(pickCounty(params, c));
                    setPickOpen(false);
                  }}
                >
                  {c}
                </button>
              </li>
            ))}
          </ul>
        </Sheet>
      </div>
      <BuyAbout />
    </div>
  );
}
