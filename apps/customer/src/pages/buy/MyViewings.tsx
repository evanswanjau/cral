import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Button, EmptyState, ErrorState, OfflineState, Skeleton, SlowBar, useOnline } from "@cral/ui/v2";
import { usePageTitle } from "../../lib/use-page-title.js";
import { useSlow } from "../../lib/use-slow.js";
import { listMySaleViewings, type MySaleViewing } from "../../lib/sales-api.js";
import { ViewingCard, needsAnswer } from "../../components/account/ViewingCard.js";
import "../../components/account/account.css";

/**
 * `/viewings`: the buyer's requests to view cars for sale (Phase 6 CS3c,
 * `car-sales.md` "Viewings"), on v2 in Phase 7 C6. Signed in only, from
 * the account menu, the buying steps and every viewing email. Open ones
 * (and passed ones still asking "Did you buy it?") first, then earlier
 * ones. Pages on the API's cursor. Not from a canvas file.
 */
export function MyViewings(): JSX.Element {
  usePageTitle("My viewings");
  const online = useOnline();
  const list = useInfiniteQuery({
    queryKey: ["my-sale-viewings"],
    queryFn: ({ pageParam }) => listMySaleViewings(pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.has_more ? (last.next_cursor ?? undefined) : undefined),
  });
  const rows = list.data?.pages.flatMap((p) => p.data) ?? [];
  const isOpen = (v: MySaleViewing) => v.status === "requested" || v.status === "confirmed" || needsAnswer(v);
  const open = rows.filter(isOpen);
  const past = rows.filter((v) => !isOpen(v));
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
        <Skeleton h={140} r={12} />
        <Skeleton h={140} r={12} />
      </div>
    );
  } else if (rows.length === 0) {
    body = (
      <EmptyState
        title="No viewings yet"
        action={
          <Link to="/buy" className="cr-btn cr-btn--secondary cr-btn--md">
            <span className="cr-btn__face">
              <span className="cr-btn__label">See cars for sale</span>
            </span>
          </Link>
        }
      >
        Cars you ask to see show here.
      </EmptyState>
    );
  } else {
    body = (
      <>
        {open.length > 0 && (
          <ul className="cral-acct__list">
            {open.map((v) => (
              <ViewingCard key={v.id} v={v} />
            ))}
          </ul>
        )}
        {past.length > 0 && (
          <section className="cral-acct__section" aria-labelledby="viewings-earlier">
            <h2 id="viewings-earlier" className="cral-acct__sub">
              Earlier
            </h2>
            <ul className="cral-acct__list">
              {past.map((v) => (
                <ViewingCard key={v.id} v={v} headingLevel="h3" />
              ))}
            </ul>
          </section>
        )}
      </>
    );
  }

  return (
    <div className="cral-acct">
      <div>
        <h1 className="cr-title cral-acct__h">My viewings</h1>
        <p className="cral-acct__lede">Cars you've asked to see. The seller's number shows here once they confirm a time.</p>
      </div>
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
