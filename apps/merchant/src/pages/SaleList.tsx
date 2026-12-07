import { useRef } from "react";
import { Link } from "react-router-dom";
import { Button, EmptyState, ErrorState, OfflineState, Skeleton, SlowBar, useOnline } from "@cral/ui/v2";
import { SaleRows } from "../components/sales/SaleRows.js";
import { OverdueLine } from "../components/sales/OverdueLine.js";
import { hasOverdueFee, listingFeeWords } from "../lib/sale-view.js";
import { MIN_SALE_PHOTOS, useSaleFees, useSalePages } from "../lib/sales-api.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { useSlow } from "../lib/use-slow.js";
import "../components/vehicles/vehicles.css";

function ButtonLink({ to, children, variant }: { to: string; children: string; variant: "primary" | "secondary" }): JSX.Element {
  return (
    <Link to={to} className={`cr-btn cr-btn--${variant} cr-btn--md`}>
      <span className="cr-btn__face">
        <span className="cr-btn__label">{children}</span>
      </span>
    </Link>
  );
}

/**
 * "Cars for sale" on v2 (Phase 7 M5a): what needs you first, then every
 * listing through the cursor. Listing fee from the API, never assumed
 * free. Not from a canvas file: v2 tokens.
 */
export function SaleList(): JSX.Element {
  usePageTitle("Cars for sale");
  const online = useOnline();
  const q = useSalePages();
  const fees = useSaleFees();
  const loading = !q.data && q.fetchStatus === "fetching";
  const slow = useSlow(loading);

  const lastCounts = useRef(q.data?.pages[0]?.counts);
  if (q.data?.pages[0]) lastCounts.current = q.data.pages[0].counts;
  const counts = lastCounts.current;
  const rows = q.data?.pages.flatMap((p) => p.data) ?? [];
  const sentBack = counts?.needs_action ?? 0;
  const waiting = counts?.viewings_waiting ?? 0;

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
      <EmptyState title="No cars listed yet" action={<ButtonLink to="/sales/new" variant="primary">List a car</ButtonLink>}>
        Add the car's details, at least {MIN_SALE_PHOTOS} photos and the logbook, then send it to CRAL.
      </EmptyState>
    );
  } else {
    body = (
      <>
        <SaleRows rows={rows} />
        {q.isFetchNextPageError && (
          <p className="m-vh__error" role="alert">
            Couldn't load more cars. Try again.
          </p>
        )}
        {q.hasNextPage && (
          <Button variant="secondary" className="m-vh__more" loading={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
            Show more
          </Button>
        )}
        {counts && (
          <p className="m-vh__muted">
            {counts.all} listed - {counts.live} for sale
          </p>
        )}
        <p className="m-vh__muted">Never pay or take a deposit to hold a car before a viewing.</p>
      </>
    );
  }

  return (
    <div className="m-vh" aria-busy={loading || undefined}>
      <header className="m-vh__head">
        <div>
          <h1 className="cr-title m-vh__h">Cars for sale</h1>
          <p className="m-vh__muted">
            Cars you're selling. CRAL checks each listing and its logbook before it goes up. You and the buyer agree the price and pay each other directly.
            {fees.data ? ` ${listingFeeWords(fees.data.listing_fee)}` : ""}
          </p>
        </div>
        <div className="m-vh-mast__acts">
          <ButtonLink to="/sales/fees" variant="secondary">
            Fees
          </ButtonLink>
          {/* One primary per view: the empty state carries its own when there is nothing yet. */}
          <ButtonLink to="/sales/new" variant={counts?.all === 0 ? "secondary" : "primary"}>
            List a car
          </ButtonLink>
        </div>
      </header>
      {!online && q.data && (
        <p className="m-vh__offline" role="status">
          You're offline. This is what we last saw.
        </p>
      )}
      {hasOverdueFee(fees.data?.data) && <OverdueLine />}
      {(sentBack > 0 || waiting > 0) && (
        <div className="m-vh__alert" role="status">
          <span>
            {[
              sentBack > 0 ? `${sentBack} ${sentBack === 1 ? "listing needs" : "listings need"} something from you` : null,
              waiting > 0 ? `${waiting} viewing ${waiting === 1 ? "request" : "requests"} waiting` : null,
            ]
              .filter(Boolean)
              .join(" - ")}
          </span>
        </div>
      )}
      {body}
    </div>
  );
}
