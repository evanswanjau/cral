import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Button, Chip, ChipRow, EmptyState, ErrorState, OfflineState, Skeleton, SlowBar, StatusBadge, formatKes, useOnline } from "@cral/ui/v2";
import { usePageTitle } from "../lib/use-page-title.js";
import { useSlow } from "../lib/use-slow.js";
import { bookingTitle, listMyBookings, type BookingSummary } from "../lib/bookings-api.js";
import { tripStatus } from "../lib/trip-status.js";
import "../components/account/account.css";

/**
 * `/bookings` - a renter's own bookings, on v2 in Phase 7 C6. Not from a
 * canvas file (the preview has no account screen): v2 chips, row cards
 * and state screens. Filter chips carry the API's own counts; rows page
 * on the API's cursor. Each row opens the trip page.
 */

const FILTERS: Array<{ key: string; label: string }> = [
  { key: "all", label: "All" },
  { key: "upcoming", label: "Upcoming" },
  { key: "on_hire", label: "On hire" },
  { key: "completed", label: "Completed" },
  { key: "cancelled", label: "Cancelled" },
];
const PAGE = 20;
const NAIROBI = "Africa/Nairobi";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: NAIROBI, day: "numeric", month: "short" });

function TripRow({ b }: { b: BookingSummary }): JSX.Element {
  const s = tripStatus(b.status);
  return (
    <li className="cral-row cral-row--link">
      <div className="cral-row__top">
        <div className="cral-row__main">
          <h2 className="cral-row__title">
            <Link to={`/bookings/${b.id}`}>{bookingTitle(b)}</Link>
          </h2>
          <p className="cral-row__meta">
            <span className="cral-row__ref">{b.ref}</span> · {day(b.pickup_at)} - {day(b.dropoff_at)}
          </p>
        </div>
        <StatusBadge tone={s.tone} label={s.label} />
      </div>
      <span className="cral-row__amount">{b.status === "quote_requested" ? "Price on its way" : formatKes(b.gross.amount)}</span>
    </li>
  );
}

export function Trips(): JSX.Element {
  usePageTitle("My bookings");
  const online = useOnline();
  const [filter, setFilter] = useState("all");
  const list = useInfiniteQuery({
    // "list": Booking.tsx and the account menu read other keys under ["bookings","mine"].
    queryKey: ["bookings", "mine", "list", filter],
    queryFn: ({ pageParam }) => listMyBookings(pageParam ? { filter, cursor: pageParam, limit: PAGE } : { filter, limit: PAGE }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.has_more ? (last.next_cursor ?? undefined) : undefined),
  });
  const rows = list.data?.pages.flatMap((p) => p.data) ?? [];
  const counts = list.data?.pages[0]?.counts;
  // Pending, not isLoading: offline, TanStack pauses the first request.
  const loading = list.isPending && list.fetchStatus === "fetching";
  const paused = list.isPending && list.fetchStatus === "paused";
  const slow = useSlow(loading);
  const retry = () => void list.refetch();

  let body: ReactNode;
  if (rows.length === 0 && (paused || (!online && list.isPending))) {
    body = <OfflineState onRetry={retry} />;
  } else if (list.isError && rows.length === 0) {
    body = online ? <ErrorState onRetry={retry} /> : <OfflineState onRetry={retry} />;
  } else if (loading) {
    body = (
      <div className="cral-acct__list" aria-busy="true">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} h={96} r={12} />
        ))}
      </div>
    );
  } else if (rows.length === 0) {
    body =
      filter === "all" ? (
        <EmptyState
          title="No bookings yet"
          action={
            <Link to="/" className="cr-btn cr-btn--primary cr-btn--md">
              <span className="cr-btn__face">
                <span className="cr-btn__label">Pick a service</span>
              </span>
            </Link>
          }
        >
          Your bookings show here once you send a request.
        </EmptyState>
      ) : (
        <EmptyState title="Nothing here">No bookings match this filter.</EmptyState>
      );
  } else {
    body = (
      <ul className="cral-acct__list">
        {rows.map((b) => (
          <TripRow key={b.id} b={b} />
        ))}
      </ul>
    );
  }

  return (
    <div className="cral-acct">
      <h1 className="cr-title cral-acct__h">My bookings</h1>
      <ChipRow label="Show">
        {FILTERS.map((f) => {
          const n = counts?.[f.key];
          return (
            <Chip key={f.key} selected={filter === f.key} onClick={() => setFilter(f.key)}>
              {n ? `${f.label} (${n})` : f.label}
            </Chip>
          );
        })}
      </ChipRow>
      {slow && <SlowBar />}
      {body}
      {list.isFetchNextPageError && !list.isFetchingNextPage && (
        <div className="cral-acct__more">
          {online ? <ErrorState onRetry={() => void list.fetchNextPage()} /> : <OfflineState onRetry={() => void list.fetchNextPage()} />}
        </div>
      )}
      {list.hasNextPage && !list.isFetchNextPageError && (
        <div className="cral-acct__more">
          <Button variant="secondary" loading={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
            Show more
          </Button>
        </div>
      )}
    </div>
  );
}
