import { useRef, useState } from "react";
import { Button, Chip, ChipRow, EmptyState, ErrorState, OfflineState, Skeleton, SlowBar, useOnline } from "@cral/ui/v2";
import { OrderRows } from "../components/garage/OrderRows.js";
import { useGarageOrderPages, type OrderFilter } from "../lib/garage-orders-api.js";
import { orderPageCounts } from "../lib/garage-jobs-view.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { useSlow } from "../lib/use-slow.js";
import "../components/vehicles/vehicles.css";

const FILTERS: Array<{ key: OrderFilter; label: string }> = [
  { key: "active", label: "Active" },
  { key: "done", label: "Done" },
  { key: "all", label: "All" },
];

const EMPTY: Record<OrderFilter, { title: string; body: string }> = {
  active: { title: "Nothing active", body: "One appears here when a customer accepts one of your quotes." },
  done: { title: "Nothing done yet", body: "Confirmed, cancelled and refunded ones show here." },
  all: { title: "None yet", body: "One appears here when a customer accepts one of your quotes." },
};

/**
 * "Jobs and orders" on v2 (Phase 7 M6c): garage jobs and parts orders
 * from accepted quotes, filter chips with the API's whole-set to-start
 * count, every page through the cursor (the old list stopped at 100).
 * Not from a canvas file: v2 tokens.
 */
export function GarageOrderList(): JSX.Element {
  usePageTitle("Jobs and orders");
  const online = useOnline();
  const [filter, setFilter] = useState<OrderFilter>("active");
  const q = useGarageOrderPages(filter);
  const loading = !q.data && q.fetchStatus === "fetching";
  const slow = useSlow(loading);

  // Keep the last whole-set count while a new filter's first page loads, so the chip doesn't blank.
  const lastCounts = useRef(orderPageCounts(q.data?.pages));
  const fresh = orderPageCounts(q.data?.pages);
  if (fresh) lastCounts.current = fresh;
  const counts = lastCounts.current;
  const rows = q.data?.pages.flatMap((p) => p.data) ?? [];

  let body: JSX.Element;
  if (!q.data) {
    if (loading && online) {
      body = (
        <>
          {slow && <SlowBar />}
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} h={88} r={12} />
          ))}
        </>
      );
    } else if (online && !q.isPending) {
      body = <ErrorState onRetry={() => void q.refetch()} />;
    } else {
      body = <OfflineState onRetry={() => void q.refetch()} />;
    }
  } else if (rows.length === 0) {
    body = <EmptyState title={EMPTY[filter].title}>{EMPTY[filter].body}</EmptyState>;
  } else {
    body = (
      <>
        <OrderRows rows={rows} />
        {q.isFetchNextPageError && (
          <p className="m-vh__error" role="alert">
            Couldn't load more. Try again.
          </p>
        )}
        {q.hasNextPage && (
          <Button variant="secondary" className="m-vh__more" loading={q.isFetchingNextPage} disabled={!online} onClick={() => void q.fetchNextPage()}>
            Show more
          </Button>
        )}
      </>
    );
  }

  return (
    <div className="m-vh" aria-busy={loading || undefined}>
      <header className="m-vh__head">
        <div>
          <h1 className="cr-title m-vh__h">Jobs and orders</h1>
          <p className="m-vh__muted">
            Quotes customers accepted. Nothing is handed over or started until the customer has paid CRAL. What you keep is paid in a payout run after they confirm.
          </p>
        </div>
      </header>
      {!online && q.data && (
        <p className="m-vh__offline" role="status">
          You're offline. This is what we last saw.
        </p>
      )}
      <ChipRow label="Filter jobs and orders">
        {FILTERS.map((f) => (
          <Chip key={f.key} selected={filter === f.key} onClick={() => setFilter(f.key)}>
            {f.label}
            {f.key === "active" && counts?.to_start ? ` (${counts.to_start} paid, waiting on you)` : ""}
          </Chip>
        ))}
      </ChipRow>
      {body}
    </div>
  );
}
