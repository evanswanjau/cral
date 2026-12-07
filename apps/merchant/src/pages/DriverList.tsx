import { useRef } from "react";
import { Link } from "react-router-dom";
import { Button, EmptyState, ErrorState, OfflineState, Skeleton, SlowBar, useOnline } from "@cral/ui/v2";
import { DriverRows } from "../components/drivers/DriverRows.js";
import { useDriverPages } from "../lib/drivers-api.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { useSlow } from "../lib/use-slow.js";
import "../components/drivers/drivers.css";
import "../components/vehicles/vehicles.css";

function AddLink({ secondary = false }: { secondary?: boolean }): JSX.Element {
  return (
    <Link to="/drivers/new" className={`cr-btn cr-btn--${secondary ? "secondary" : "primary"} cr-btn--md`}>
      <span className="cr-btn__face">
        <span className="cr-btn__label">Add a driver</span>
      </span>
    </Link>
  );
}

/**
 * `/drivers` on v2 (Phase 7 M4): who needs something first, then every
 * driver through the cursor. Not from a canvas file: v2 tokens.
 */
export function DriverList(): JSX.Element {
  usePageTitle("Your drivers");
  const online = useOnline();
  const q = useDriverPages();
  const loading = !q.data && q.fetchStatus === "fetching";
  const slow = useSlow(loading);

  const lastCounts = useRef(q.data?.pages[0]?.counts);
  if (q.data?.pages[0]) lastCounts.current = q.data.pages[0].counts;
  const counts = lastCounts.current;
  const rows = q.data?.pages.flatMap((p) => p.data) ?? [];
  const sentBack = counts?.needs_action ?? 0;
  const onlyOne = sentBack === 1 ? rows.find((d) => d.status === "action" || d.status === "rejected") : undefined;

  let body: JSX.Element;
  if (!q.data) {
    if (loading && online) {
      body = (
        <>
          {slow && <SlowBar />}
          {Array.from({ length: 3 }).map((_, i) => (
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
    body = (
      <EmptyState title="No drivers yet" action={<AddLink />}>
        Add yourself or someone who drives for you. You need their licence, national ID and KRA PIN.
      </EmptyState>
    );
  } else {
    body = (
      <>
        <DriverRows rows={rows} />
        {q.isFetchNextPageError && (
          <p className="m-vh__error" role="alert">
            Couldn't load more drivers. Try again.
          </p>
        )}
        {q.hasNextPage && (
          <Button variant="secondary" className="m-vh__more" loading={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
            Show more
          </Button>
        )}
      </>
    );
  }

  return (
    <div className="m-dr" aria-busy={loading || undefined}>
      <header className="m-vh__head">
        <div>
          <h1 className="cr-title m-vh__h">Your drivers</h1>
          <p className="m-vh__muted">Drivers hirers can book with one of your cars, or to drive their own. Reviewers check each one before they can be booked.</p>
        </div>
        {/* One primary per view: the empty state carries its own when there is nothing yet. */}
        <AddLink secondary={counts?.all === 0} />
      </header>
      {!online && q.data && (
        <p className="m-vh__offline" role="status">
          You're offline. This is what we last saw.
        </p>
      )}
      {sentBack > 0 && (
        <div className="m-vh__alert" role="status">
          <span>
            {sentBack} {sentBack === 1 ? "driver needs" : "drivers need"} something from you
          </span>
          {onlyOne && (
            <Link to={`/drivers/${onlyOne.id}`} className="cr-btn cr-btn--secondary cr-btn--sm">
              <span className="cr-btn__face">
                <span className="cr-btn__label">Open {onlyOne.full_name}</span>
              </span>
            </Link>
          )}
        </div>
      )}
      {body}
    </div>
  );
}
