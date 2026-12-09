import { useRef, useState } from "react";
import { Button, Chip, ChipRow, EmptyState, ErrorState, OfflineState, Skeleton, SlowBar, useOnline } from "@cral/ui/v2";
import { RequestRows } from "../components/garage/RequestRows.js";
import { useGarageRequestPages, type GarageFilter } from "../lib/garage-api.js";
import { pageCounts } from "../lib/garage-view.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { useSlow } from "../lib/use-slow.js";
import "../components/vehicles/vehicles.css";

const FILTERS: Array<{ key: GarageFilter; label: string }> = [
  { key: "to_quote", label: "To quote" },
  { key: "quoted", label: "Quoted" },
  { key: "closed", label: "Closed" },
  { key: "all", label: "All" },
];

/** Where requests come from: live premises in the customer's county, matched to what they offer (`pickOutlets`). Kind-neutral. */
const WHERE = "Requests from customers in your county can come to your live premises. Each one matches what the premises offer.";

const EMPTY: Record<GarageFilter, { title: string; body: string }> = {
  to_quote: { title: "Nothing to price", body: WHERE },
  quoted: { title: "No quotes out", body: "Quotes you've sent show here while the customer decides. Each is valid 48 hours." },
  closed: { title: "Nothing closed yet", body: "Requests that were accepted, closed by the customer or that you said no to show here." },
  all: { title: "No requests yet", body: WHERE },
};

/**
 * "Quote requests" on v2 (Phase 7 M6b): garage and parts requests to this
 * merchant's premises, filter chips with the API's whole-set count, every
 * page through the cursor (the old list stopped at 100). Not from a
 * canvas file: v2 tokens.
 */
export function GarageRequestList(): JSX.Element {
  usePageTitle("Quote requests");
  const online = useOnline();
  const [filter, setFilter] = useState<GarageFilter>("to_quote");
  const q = useGarageRequestPages(filter);
  const loading = !q.data && q.fetchStatus === "fetching";
  const slow = useSlow(loading);

  // Keep the last whole-set count while a new filter's first page loads, so the chip doesn't blank.
  const lastCounts = useRef(pageCounts(q.data?.pages));
  const fresh = pageCounts(q.data?.pages);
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
        <RequestRows rows={rows} />
        {q.isFetchNextPageError && (
          <p className="m-vh__error" role="alert">
            Couldn't load more requests. Try again.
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
          <h1 className="cr-title m-vh__h">Quote requests</h1>
          <p className="m-vh__muted">Customers ask for a price for work on their car or for a part. Quotes are valid 48 hours from sending.</p>
        </div>
      </header>
      {!online && q.data && (
        <p className="m-vh__offline" role="status">
          You're offline. This is what we last saw.
        </p>
      )}
      <ChipRow label="Filter quote requests">
        {FILTERS.map((f) => (
          <Chip key={f.key} selected={filter === f.key} onClick={() => setFilter(f.key)}>
            {f.label}
            {f.key === "to_quote" && counts ? ` ${counts.to_quote}` : ""}
          </Chip>
        ))}
      </ChipRow>
      {body}
    </div>
  );
}
