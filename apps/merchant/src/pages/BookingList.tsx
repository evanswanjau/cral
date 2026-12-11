import { useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Button, Chip, ChipRow, EmptyState, ErrorState, OfflineState, Skeleton, SlowBar, useOnline } from "@cral/ui/v2";
import { BOOKING_FILTER_ORDER, bookingFilterLabel } from "../components/portal/status.js";
import { BookingRows } from "../components/bookings/BookingRows.js";
import { useBookingPages, type BookingFilter } from "../lib/bookings-api.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { useOffering } from "../lib/use-offering.js";
import { useSlow } from "../lib/use-slow.js";
import "../components/bookings/bookings.css";

const FILTERS = new Set<string>(BOOKING_FILTER_ORDER);

/**
 * `/bookings` on v2 (Phase 7 M2): "Jobs" for a merchant who offers only
 * drivers. Filter chips with the API's whole-set counts, rows as links,
 * every page through the API's cursor. The old "Return today" and
 * requests banners went: Today carries the next handover and what's
 * waiting. Not from a canvas file: v2 tokens.
 */
export function BookingList(): JSX.Element {
  const { driverOnly, fleet } = useOffering();
  const word = driverOnly ? "Jobs" : "Bookings";
  usePageTitle(word);
  const online = useOnline();
  // Today links here with ?filter=requests|upcoming; only a known filter is taken.
  const [params] = useSearchParams();
  const asked = params.get("filter");
  const [filter, setFilter] = useState<BookingFilter>(asked && FILTERS.has(asked) ? (asked as BookingFilter) : "all");
  const q = useBookingPages(filter);
  const loading = q.isPending && q.fetchStatus === "fetching";
  const slow = useSlow(loading);

  // Keep the last whole-set counts while a new filter's first page loads, so the chips don't blank.
  const lastCounts = useRef(q.data?.pages[0]?.counts);
  if (q.data?.pages[0]) lastCounts.current = q.data.pages[0].counts;
  const counts = lastCounts.current;
  const rows = q.data?.pages.flatMap((p) => p.data) ?? [];

  let body: JSX.Element;
  if (!q.data) {
    if (q.isPending && q.fetchStatus !== "paused" && online) {
      body = (
        <div className="m-bk" aria-busy="true">
          {slow && <SlowBar />}
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} h={72} r={12} />
          ))}
        </div>
      );
    } else if (online && !q.isPending) {
      body = <ErrorState onRetry={() => void q.refetch()} />;
    } else {
      body = <OfflineState onRetry={() => void q.refetch()} />;
    }
  } else if (rows.length === 0) {
    body =
      filter === "all" ? (
        <EmptyState title={`No ${word.toLowerCase()} yet`}>
          Requests show up here once a hirer books one of your {driverOnly ? "drivers" : fleet.many}.
        </EmptyState>
      ) : (
        <EmptyState title={`Nothing in ${bookingFilterLabel(filter).toLowerCase()}`}>{word} show up here once they match this filter.</EmptyState>
      );
  } else {
    body = (
      <>
        <BookingRows rows={rows} />
        {q.hasNextPage && (
          <Button variant="secondary" className="m-bk__more" loading={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
            Show more
          </Button>
        )}
        <p className="m-bk__foot">Requests expire after 12 hours if you don't answer.</p>
      </>
    );
  }

  return (
    <div className="m-bk">
      <header>
        <h1 className="cr-title m-bk__h">{word}</h1>
        <p className="m-bk__lede">
          Hirers pay CRAL upfront. Your payout clears 24 hours after {driverOnly ? "each job is done" : `you get the ${fleet.one} back`}.
        </p>
      </header>
      {!online && q.data && (
        <p className="m-bk__offline" role="status">
          You're offline. This is what we last saw.
        </p>
      )}
      <ChipRow label={`Filter ${word.toLowerCase()}`}>
        {BOOKING_FILTER_ORDER.map((f) => (
          <Chip key={f} selected={filter === f} onClick={() => setFilter(f)}>
            {bookingFilterLabel(f)}
            {counts ? ` ${counts[f]}` : ""}
          </Chip>
        ))}
      </ChipRow>
      {body}
    </div>
  );
}
