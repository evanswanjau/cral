import { Link } from "react-router-dom";
import { Button, EmptyState, ErrorState, OfflineState, Skeleton, SlowBar, useOnline } from "@cral/ui/v2";
import { PremisesRows } from "../components/premises/PremisesRows.js";
import { MIN_PHOTOS, useOutletPages } from "../lib/outlets-api.js";
import { pageCounts, premisesLede } from "../lib/premises-view.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { useSlow } from "../lib/use-slow.js";
import "../components/vehicles/vehicles.css";

function AddLink({ secondary = false }: { secondary?: boolean }): JSX.Element {
  return (
    <Link to="/premises/new" className={`cr-btn cr-btn--${secondary ? "secondary" : "primary"} cr-btn--md`}>
      <span className="cr-btn__face">
        <span className="cr-btn__label">Add premises</span>
      </span>
    </Link>
  );
}

/**
 * "Your premises" on v2 (Phase 7 M6a): what needs you first, then every
 * premises through the cursor. A visit shows only when CRAL recorded one.
 * Not from a canvas file: v2 tokens.
 */
export function PremisesList(): JSX.Element {
  usePageTitle("Your premises");
  const online = useOnline();
  const q = useOutletPages();
  const loading = !q.data && q.fetchStatus === "fetching";
  const slow = useSlow(loading);

  const counts = pageCounts(q.data?.pages);
  const rows = q.data?.pages.flatMap((p) => p.data) ?? [];
  const sentBack = counts?.needs_action ?? 0;
  const onlyOne = sentBack === 1 ? rows.find((o) => o.status === "action" || o.status === "rejected") : undefined;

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
      <EmptyState title="No premises yet" action={<AddLink />}>
        Add your garage or parts shop: its name, address, opening hours and at least {MIN_PHOTOS} photos. Have more than one branch? Add each one.
      </EmptyState>
    );
  } else {
    body = (
      <>
        <PremisesRows rows={rows} />
        {q.isFetchNextPageError && (
          <p className="m-vh__error" role="alert">
            Couldn't load more premises. Try again.
          </p>
        )}
        {q.hasNextPage && (
          <Button variant="secondary" className="m-vh__more" loading={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
            Show more
          </Button>
        )}
        {counts && (
          <p className="m-vh__muted">
            {counts.all} premises - {counts.live} live
          </p>
        )}
      </>
    );
  }

  return (
    <div className="m-vh" aria-busy={loading || undefined}>
      <header className="m-vh__head">
        <div>
          <h1 className="cr-title m-vh__h">Your premises</h1>
          {/* Neutral until every page is in: a later page may hold the other kind. */}
          <p className="m-vh__muted">{premisesLede(q.hasNextPage ? [] : rows.map((o) => o.kind))}</p>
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
            {sentBack} {sentBack === 1 ? "premises needs" : "premises need"} something from you
          </span>
          {onlyOne && (
            <Link to={`/premises/${onlyOne.id}`} className="cr-btn cr-btn--secondary cr-btn--sm">
              <span className="cr-btn__face">
                <span className="cr-btn__label">Open {onlyOne.name}</span>
              </span>
            </Link>
          )}
        </div>
      )}
      {body}
    </div>
  );
}
