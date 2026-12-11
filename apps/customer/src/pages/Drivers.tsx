import { useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { ArrowsDownUp } from "@phosphor-icons/react/dist/ssr/ArrowsDownUp";
import { Button, Chip, ChipRow, EmptyState, ErrorState, Icon, OfflineState, Sheet, SlowBar, useOnline } from "@cral/ui/v2";
import { useSeo } from "../lib/use-seo.js";
import { useSlow } from "../lib/use-slow.js";
import { earliestPickupDay } from "../lib/hire-dates.js";
import { getDriverCounties, listDrivers, type DriverSearchParams, type DriverUnit, type PublicDriver } from "../lib/drivers-api.js";
import { driverWindow, isTimed, parseDriverParams, windowProblem, withSort, withUnit } from "../lib/driver-params.js";
import { Dropdown, type DropdownOption } from "../components/site/Dropdown.js";
import { DatePill } from "../components/site/DatePill.js";
import { CardSkeleton } from "../components/site/CardSkeleton.js";
import { Section, bodyText } from "../components/subsite/Section.js";
import { FaqList, type Faq } from "../components/subsite/FaqList.js";
import { EarnBand } from "../components/subsite/EarnBand.js";
import { COUNTY_CHIPS, countyChips, pickCounty, withCounty } from "../components/hire/hire-chips.js";
import { DriverList } from "../components/drivers/DriverList.js";
import { TimePill } from "../components/drivers/TimePill.js";
import { leadUnit } from "../components/drivers/driver-card-props.js";
import "../components/hire/hire.css";

/**
 * `/drivers` - the driver search (DR1), on v2 in Phase 7 C4 from the
 * approved preview's HireSearch (there is no driver screen in it): county
 * chips and rate chips over v2 one-photo cards, the date and time pills
 * and Sort kept as `/hire` kept its filter pills, then the results, "Show
 * 24 more". The reading parts (a paragraph, three questions, "Drive for a
 * living?") stay below the results.
 *
 * Every filter is in the querystring (`county`, `unit`, `from`, `to`,
 * `start`, `end`, `sort`) and every one is the server's: county and rate,
 * drivers booked over the window left out (the overlap `POST /bookings`
 * refuses as `driver_unavailable`), sort on the chosen rate, cursor pages.
 * The window is `driverWindow`'s, the one the driver's page books with.
 *
 * States as `/hire`: card skeletons, a slow bar after 3 s, offline, error
 * with Try again, empty said plainly with the next step, and a failed
 * later page keeps the cards shown.
 */

const RATE_CHIPS: Array<{ value: DriverUnit | ""; label: string }> = [
  { value: "", label: "Any rate" },
  { value: "day", label: "Per day" },
  { value: "hour", label: "Per hour" },
  { value: "trip", label: "Per trip" },
];
const SORT_OPTIONS: DropdownOption[] = [
  { value: "recommended", label: "Recommended" },
  { value: "price_asc", label: "Price, low to high" },
  { value: "price_desc", label: "Price, high to low" },
];
const FILTER_KEYS = ["county", "unit", "from", "to", "start", "end", "sort"] as const;

const FAQS: Faq[] = [
  {
    q: "Whose car does the driver drive?",
    a: "Yours. Tell them the make, colour and number plate when you send the request. Your own insurance needs to cover another driver.",
  },
  {
    q: "Do I pay anything to send a request?",
    a: "No. The owner the driver works for has twelve hours to say yes. You pay by M-Pesa only once they do, and the total does not change.",
  },
  {
    q: "What does CRAL check before a driver appears here?",
    a: "A person at CRAL reads the driver's licence and ID, and the driver works for an owner CRAL has approved. You see their name, county and rates; their documents stay private.",
  },
];

export function Drivers(): JSX.Element {
  useSeo({
    title: "Hire a driver in Kenya",
    description:
      "A checked driver for your own car, by the day, the hour or the trip. Pick a county and your dates to see who is free, and pay by M-Pesa once the owner accepts.",
    path: "/drivers",
  });
  const navigate = useNavigate();
  const online = useOnline();
  const [params, setParams] = useSearchParams();
  const [pickOpen, setPickOpen] = useState(false);
  const replace = (next: URLSearchParams) => setParams(next, { replace: true });
  const set = (patch: Record<string, string | undefined>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    replace(next);
  };

  const minDay = earliestPickupDay();
  const choice = parseDriverParams(params, minDay);
  const { unit, from, to, start, end } = choice;
  const timed = isTimed(unit);
  const county = params.get("county") ?? "";
  const rawSort = params.get("sort") ?? "";
  // A price sort orders on one rate, so it only counts once a rate is picked.
  const sort = unit && (rawSort === "price_asc" || rawSort === "price_desc") ? rawSort : "recommended";
  const hireWindow = driverWindow(choice);

  const query = useMemo<DriverSearchParams>(() => {
    const q: DriverSearchParams = { limit: 24 };
    if (county) q.county = county;
    if (unit) q.unit = unit;
    if (hireWindow) Object.assign(q, hireWindow);
    if (sort !== "recommended") q.sort = sort;
    return q;
  }, [county, unit, hireWindow?.pickup_at, hireWindow?.dropoff_at, sort]); // eslint-disable-line react-hooks/exhaustive-deps

  const counties = useQuery({ queryKey: ["catalog", "driver-counties"], queryFn: getDriverCounties, staleTime: 60_000 });
  const allCounties = (counties.data?.counties ?? []).map((c) => c.county);
  const chips = countyChips(allCounties, county);

  const list = useInfiniteQuery({
    queryKey: ["catalog", "drivers", query],
    queryFn: ({ pageParam }) => listDrivers(pageParam ? { ...query, cursor: pageParam } : query),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.has_more ? (last.next_cursor ?? undefined) : undefined),
  });
  // A driver with no rate at all has nothing to show as a price: no card.
  const results = (list.data?.pages.flatMap((p) => p.data) ?? []).filter((d) => leadUnit(d, unit) !== null);
  const total = list.data?.pages[0]?.total_count;
  const { isError, hasNextPage, isFetchingNextPage } = list;
  // Pending, not isLoading: offline, TanStack pauses the first request.
  const isLoading = list.isPending && list.fetchStatus === "fetching";
  const paused = list.isPending && list.fetchStatus === "paused";
  const slow = useSlow(isLoading);
  const retry = () => void list.refetch();
  const anyFilter = !!(county || unit || hireWindow);
  const anyKey = FILTER_KEYS.some((k) => params.get(k));

  // Only a half-picked window is worth a word: an empty one is "any time".
  const note = from || to || timed ? windowProblem(choice) : null;

  // The driver's page opens on the same rate and dates; Back returns here.
  const hrefFor = (d: PublicDriver): string => {
    const carry = new URLSearchParams();
    if (unit && d.rates[unit]) carry.set("unit", unit);
    if (from) carry.set("from", from);
    if (!timed && to) carry.set("to", to);
    if (timed) {
      carry.set("start", start);
      carry.set("end", end);
    }
    const s = carry.toString();
    return `/drivers/${d.id}${s ? `?${s}` : ""}`;
  };
  const open = (d: PublicDriver) => navigate(hrefFor(d), { state: { driverSearch: params.toString() } });

  const countLine = !total
    ? null
    : `${total} driver${total === 1 ? "" : "s"}${county ? ` in ${county}` : ""}${hireWindow ? (timed ? " free at that time" : " free on those dates") : ""}`;
  const clearAll = () => replace(new URLSearchParams());

  let body: ReactNode;
  if (results.length === 0 && (paused || (!online && list.isPending))) {
    body = <OfflineState onRetry={retry} />;
  } else if (isError && results.length === 0) {
    body = online ? <ErrorState onRetry={retry} /> : <OfflineState onRetry={retry} />;
  } else if (!list.isPending && results.length === 0) {
    body = anyFilter ? (
      <EmptyState
        title="No drivers match"
        action={
          <Button variant="secondary" onClick={clearAll}>
            Clear filters
          </Button>
        }
      >
        {hireWindow ? "Try other dates, another county or any rate." : "Try another county or any rate."}
      </EmptyState>
    ) : (
      <EmptyState
        title="No drivers yet"
        action={
          <Link to="/hire?type=cars" className="cr-btn cr-btn--secondary cr-btn--md">
            <span className="cr-btn__face">
              <span className="cr-btn__label">See cars with a driver</span>
            </span>
          </Link>
        }
      >
        Check back soon.
      </EmptyState>
    );
  } else {
    body = (
      <div className="cral-grid" aria-busy={isLoading || isFetchingNextPage || undefined}>
        <DriverList drivers={results} hrefFor={hrefFor} unit={unit} onOpen={open} />
        {(isLoading || isFetchingNextPage) && Array.from({ length: isLoading ? 6 : 3 }, (_, i) => <CardSkeleton key={`s${i}`} />)}
      </div>
    );
  }

  return (
    <div>
      <div className="cral-hire">
        <div className="cral-hire__head">
          <h1 className="cr-title cral-hire__h">Drivers for hire</h1>
          <p className="cral-hire__lede">A driver for your own car, by the day, the hour or the trip.</p>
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
          <ChipRow label="Rate">
            {RATE_CHIPS.map((r) => (
              <Chip key={r.value || "any"} selected={unit === r.value} onClick={() => replace(withUnit(params, r.value))}>
                {r.label}
              </Chip>
            ))}
          </ChipRow>
        </div>

        <div className="cral-hire__bar cral-hire-bar">
          <DatePill
            label={timed ? "Date" : "From"}
            value={from}
            min={minDay}
            onChange={(v) => set({ from: v || undefined, ...(v && to && to < v ? { to: undefined } : {}) })}
          />
          {timed ? (
            <>
              <TimePill label={unit === "trip" ? "Start" : "From"} value={start} onChange={(v) => set({ start: v })} />
              <TimePill label={unit === "trip" ? "Back by" : "Until"} value={end} onChange={(v) => set({ end: v })} />
            </>
          ) : (
            <DatePill label="Until" value={to} min={from || minDay} onChange={(v) => set({ to: v || undefined })} />
          )}
          <div className="cral-hire-sort">
            <Dropdown
              variant="pill"
              label="Sort"
              icon={<ArrowsDownUp size={16} aria-hidden="true" />}
              value={sort}
              neutralValue="recommended"
              placeholder="Recommended"
              options={SORT_OPTIONS}
              onChange={(v) => replace(withSort(params, v))}
            />
          </div>
        </div>

        <div className="cral-hire__count" aria-live="polite">
          {!isLoading && countLine && <span className="cral-hire__matches">{countLine}</span>}
          {note && <span className="cral-hire__note">{note}</span>}
          {anyKey && (
            <button type="button" onClick={clearAll} className="cral-text-btn cral-hire__clear">
              Clear all
            </button>
          )}
        </div>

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

      <div style={{ borderTop: "1px solid var(--cr-n200)", background: "var(--cr-n50, #F8F9FB)" }}>
        <Section overline="ABOUT HIRING A DRIVER" heading="Hire a driver in Kenya" style={{ paddingBottom: 0 }}>
          <p style={{ ...bodyText, maxWidth: 720 }}>
            Pick a county and your dates to see the drivers who are free, by the day, the hour or for one trip. You see the
            total before you send the request. Sending it is free; you pay by M-Pesa once the owner the driver works for says
            yes. To hire a car and a driver together, pick the car first and add a driver on its page.
          </p>
        </Section>
        <FaqList heading="Questions" items={FAQS} />
      </div>

      <EarnBand
        heading="Drive for a living?"
        body="Join CRAL with your licence and ID, or add the drivers you already employ. You set the rates, and you are paid after each booking."
        cta="Drive with CRAL"
        joinPath="/join/drivers"
      />
    </div>
  );
}
