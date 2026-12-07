import { useEffect, useState, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { X } from "@phosphor-icons/react/dist/ssr/X";
import { ArrowsDownUp } from "@phosphor-icons/react/dist/ssr/ArrowsDownUp";
import {
  Button,
  Chip,
  ChipRow,
  EmptyState,
  ErrorState,
  Icon,
  ListingCard,
  OfflineState,
  Sheet,
  SlowBar,
  useOnline,
} from "@cral/ui/v2";
import {
  getCounties,
  getGroupCounties,
  getHireSummary,
  searchCatalog,
  type CatalogSearchParams,
  type CatalogVehicleSummary,
} from "../../lib/catalog-api.js";
import { Dropdown } from "../site/Dropdown.js";
import { SampleTag } from "../site/SampleTag.js";
import { CardSkeleton } from "../site/CardSkeleton.js";
import { ALL_SORT_OPTIONS, HIRE_TYPES, SORT_OPTIONS, hireTypeInfo, type ActiveTag, type HireType } from "./hire-params.js";
import { COUNTY_CHIPS, countyChips, pickCounty, typeChipHref, withCounty } from "./hire-chips.js";
import { listingCardProps } from "./listing-card-props.js";
import "./hire.css";

/**
 * The frame of the one hire search page (`/hire`), rebuilt in Phase 7 C1
 * from the approved R5 preview's `HireSearch.tsx`: county chips and type
 * chips over v2 one-photo cards. No map (spec 5.1: listings are
 * county-level). No town chips: the catalog has no town (C1 decision 1).
 * Nothing is skewed: hire listings have no paid placement (decision 7).
 *
 * Top to bottom: the type's title with its live count; the two chip rows,
 * which stick under the masthead; the type's own filters and Sort (kept
 * from H3/H4, not restyled yet: decision 10) and their removable tags; the
 * results; "Show 24 more" on the cursor.
 *
 * States: card skeletons while loading, with a slow-network bar after 3 s;
 * offline; error with Try again (filters kept); empty, said plainly with
 * the one next step. A later page failing keeps the cards shown.
 */
export function HireListingLayout({
  type,
  lede,
  bar,
  tags,
  onClearAll,
  query,
  sort,
  onSort,
  hrefFor,
  emptyHint,
  note,
  countyLabel = "County",
}: {
  type: HireType;
  lede: string;
  /** The type's own filter pills (dates, Filters, Load, Machine), in reading order. */
  bar: ReactNode;
  /** Every set filter the bar's pills don't already show. */
  tags: ActiveTag[];
  /** Clears every filter the page owns. */
  onClearAll: () => void;
  query: CatalogSearchParams;
  sort: NonNullable<CatalogSearchParams["sort"]>;
  onSort: (sort: string) => void;
  /** The listing's page, with what that page reads (dates, a truck's route). */
  hrefFor: (vehicle: CatalogVehicleSummary) => string;
  /** The empty-with-filters advice, per type. */
  emptyHint: string;
  /** A line under the count (a half-picked date window, a hint). */
  note?: ReactNode;
  /** "Load from" for trucks: their county is where the load starts. */
  countyLabel?: string;
}): JSX.Element {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const online = useOnline();
  const [pickOpen, setPickOpen] = useState(false);
  const { title, noun } = hireTypeInfo(type);
  const county = params.get("county") ?? "";

  // Any filter the renter set beyond the type's group, the sort and the page size.
  const filterKeys = Object.entries(query)
    .filter(([k, v]) => !["group", "sort", "limit"].includes(k) && v !== undefined && v !== "")
    .map(([k]) => k);
  const anyFilter = filterKeys.length > 0;
  // A filter past where (county) narrowed the list: the empty state says "no match", not "nothing listed".
  const narrowed = filterKeys.some((k) => k !== "county");

  const summary = useQuery({ queryKey: ["catalog", "hire-summary"], queryFn: getHireSummary, staleTime: 60_000 });
  const listed =
    summary.data &&
    (type === "all" ? summary.data.cars.count + summary.data.trucks.count + summary.data.machinery.count : summary.data[type]?.count);

  // Counties with a live listing of this type, busiest first.
  const countyList = useQuery({
    queryKey: type === "all" ? ["catalog", "counties"] : ["catalog", "counties", type],
    queryFn: () => (type === "all" ? getCounties() : getGroupCounties(type)),
    staleTime: 60_000,
  });
  const allCounties = (countyList.data?.counties ?? []).map((c) => c.county);
  const chips = countyChips(allCounties, county);

  const list = useInfiniteQuery({
    queryKey: ["catalog", "search", query],
    queryFn: ({ pageParam }) => searchCatalog(pageParam ? { ...query, cursor: pageParam } : query),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.has_more ? (last.next_cursor ?? undefined) : undefined),
  });
  const results = list.data?.pages.flatMap((p) => p.data) ?? [];
  const { isError, hasNextPage, isFetchingNextPage } = list;
  // Pending, not isLoading: offline, TanStack pauses the first request
  // (not loading, not failed), and that must not read as "nothing listed".
  const isLoading = list.isPending && list.fetchStatus === "fetching";
  const paused = list.isPending && list.fetchStatus === "paused";
  const slow = useSlow(isLoading);
  const retry = () => void list.refetch();

  const open = (v: CatalogVehicleSummary) => navigate(hrefFor(v), { state: { hireSearch: params.toString() } });
  const setCounty = (next: URLSearchParams) => setParams(next, { replace: true });
  const place = county || "Kenya";

  let body: ReactNode;
  if (results.length === 0 && (paused || (!online && list.isPending))) {
    body = <OfflineState onRetry={retry} />;
  } else if (isError && results.length === 0) {
    // The first page failed: nothing to show, so the state takes the grid's place.
    body = online ? <ErrorState onRetry={retry} /> : <OfflineState onRetry={retry} />;
  } else if (!list.isPending && results.length === 0) {
    body = narrowed ? (
      <EmptyState
        title={`No ${noun} match`}
        action={
          <Button variant="secondary" onClick={onClearAll}>
            Clear filters
          </Button>
        }
      >
        {emptyHint}
      </EmptyState>
    ) : (
      <EmptyState
        title={`No ${noun} listed in ${place} yet`}
        action={
          (type !== "all" || county) && (
            <>
              {type !== "all" && (
                <Button variant="secondary" onClick={() => navigate(typeChipHref(type, type, params))}>
                  Show all types
                </Button>
              )}
              {county && (
                <Button variant="ghost" onClick={() => setCounty(pickCounty(params, ""))}>
                  Search all counties
                </Button>
              )}
            </>
          )
        }
      >
        {type !== "all" || county ? "Try another county or type." : "Check back soon."}
      </EmptyState>
    );
  } else {
    body = (
      <div className="cral-grid" aria-busy={isLoading || isFetchingNextPage || undefined}>
        {results.map((v, i) => {
          const href = hrefFor(v);
          const { sample, ...card } = listingCardProps(v);
          return (
            <ListingCard
              key={v.id}
              href={href}
              {...card}
              priority={i < 2}
              badge={sample ? <SampleTag /> : undefined}
              onOpen={(e) => {
                // Leave a new-tab or new-window click to the browser.
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                e.preventDefault();
                open(v);
              }}
            />
          );
        })}
        {(isLoading || isFetchingNextPage) && Array.from({ length: isLoading ? 6 : 3 }, (_, i) => <CardSkeleton key={`s${i}`} />)}
      </div>
    );
  }

  return (
    <div className="cral-hire">
      <div className="cral-hire__head">
        <h1 className="cr-title cral-hire__h">
          {title}
          {listed !== undefined && <span className="cral-hire__listed">{listed} listed</span>}
        </h1>
        <p className="cral-hire__lede">{lede}</p>
      </div>

      <div className="cral-hire__chips">
        <ChipRow label={countyLabel}>
          {chips.map((c) => (
            <Chip key={c} icon="pin" selected={county === c} onClick={() => setCounty(withCounty(params, c))}>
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
        <ChipRow label="Type">
          {HIRE_TYPES.filter((t) => t.value !== "all").map((t) => (
            <Chip key={t.value} selected={type === t.value} onClick={() => navigate(typeChipHref(type, t.value as Exclude<HireType, "all">, params))}>
              {t.label}
            </Chip>
          ))}
        </ChipRow>
      </div>

      <div className="cral-hire__bar cral-hire-bar">
        {bar}
        <div className="cral-hire-sort">
          <Dropdown
            variant="pill"
            label="Sort"
            icon={<ArrowsDownUp size={16} aria-hidden="true" />}
            value={sort}
            neutralValue="recommended"
            placeholder="Recommended"
            options={type === "all" ? ALL_SORT_OPTIONS : SORT_OPTIONS}
            onChange={(v) => onSort(v === "recommended" ? "" : v)}
          />
        </div>
      </div>

      {tags.length > 0 && (
        <div className="cral-hire__tags">
          {tags.map((t) => (
            <button key={t.key} type="button" className="cral-tag" onClick={t.remove} aria-label={`Remove ${t.label}`}>
              {t.label}
              <X size={13} weight="bold" aria-hidden="true" />
            </button>
          ))}
          <button type="button" onClick={onClearAll} className="cral-text-btn cral-hire__clear">
            Clear all
          </button>
        </div>
      )}

      <div className="cral-hire__count" aria-live="polite">
        {!isLoading && anyFilter && results.length > 0 && (
          <span className="cral-hire__matches">
            {results.length}
            {hasNextPage ? "+" : ""} {results.length === 1 && !hasNextPage ? "match" : "matches"}
          </span>
        )}
        {note && <span className="cral-hire__note">{note}</span>}
      </div>

      {slow && <SlowBar />}
      {body}

      {/* A later page failed: the cards already shown stay, and Try again asks for that page only. */}
      {list.isFetchNextPageError && !isFetchingNextPage && (
        <div className="cral-hire__more">
          {online ? <ErrorState onRetry={() => void list.fetchNextPage()} /> : <OfflineState onRetry={() => void list.fetchNextPage()} />}
        </div>
      )}

      {hasNextPage && !isFetchingNextPage && !list.isFetchNextPageError && (
        <div className="cral-hire__more">
          <Button variant="secondary" onClick={() => void list.fetchNextPage()}>
            Show 24 more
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
                  setCounty(pickCounty(params, c));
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
  );
}

/** True once a load has run past 3 s (spec 7: a slow-network state). */
function useSlow(loading: boolean): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!loading) {
      setSlow(false);
      return;
    }
    const t = window.setTimeout(() => setSlow(true), 3000);
    return () => window.clearTimeout(t);
  }, [loading]);
  return slow;
}
