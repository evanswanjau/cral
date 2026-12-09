import { useState } from "react";
import { Button, EmptyState, ErrorState, OfflineState, Skeleton, SlowBar, useOnline } from "@cral/ui/v2";
import { useToast } from "../components/portal/Toast.js";
import { PayoutRows, PayoutTiles } from "../components/payouts/PayoutRows.js";
import { downloadStatement, usePayoutPages } from "../lib/payouts-api.js";
import { PAYOUTS_EMPTY, PAYOUTS_LEDE, footerWords, monthWords, nairobiMonth, pageSummary } from "../lib/payout-view.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { useSlow } from "../lib/use-slow.js";
import "../components/vehicles/vehicles.css";
import "../components/payouts/payouts.css";

const GREEN = "#57D69E";
const RED = "#D81E32";

/**
 * Payouts on v2 (Phase 7 M8, docs/decisions/bookings-payouts.md
 * "Payouts"): the three tiles and the all-time footer from page one's
 * `summary`, every run through the cursor (v1 read the first 25), and
 * this Nairobi month's statement. Display only: API figures through
 * `formatKes`, nothing summed here, never a rate or a deposit. Not from
 * a canvas file: v2 tokens.
 */
export function PayoutList(): JSX.Element {
  usePageTitle("Payouts");
  const online = useOnline();
  const toast = useToast();
  const q = usePayoutPages();
  const loading = !q.data && q.fetchStatus === "fetching";
  const slow = useSlow(loading);
  const [downloading, setDownloading] = useState(false);

  const summary = pageSummary(q.data?.pages);
  const runs = q.data?.pages.flatMap((p) => p.data) ?? [];

  async function onStatement(): Promise<void> {
    const month = nairobiMonth();
    setDownloading(true);
    try {
      const { empty } = await downloadStatement(month);
      toast(empty ? `No payouts in ${monthWords(month)}. The statement is downloaded.` : `Statement for ${monthWords(month)} downloaded.`, GREEN);
    } catch {
      toast("That statement couldn't be prepared. Try again in a moment.", RED);
    } finally {
      setDownloading(false);
    }
  }

  let body: JSX.Element;
  if (!q.data) {
    if (loading && online) {
      body = (
        <>
          {slow && <SlowBar />}
          <Skeleton h={96} r={16} />
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} h={72} r={12} />
          ))}
        </>
      );
    } else if (online && !q.isPending) {
      body = <ErrorState onRetry={() => void q.refetch()} />;
    } else {
      body = <OfflineState onRetry={() => void q.refetch()} />;
    }
  } else {
    body = (
      <>
        {summary && <PayoutTiles tiles={summary.tiles} />}
        <h2 className="m-vh-card__title">Payout history</h2>
        {runs.length === 0 ? (
          <EmptyState title={PAYOUTS_EMPTY.title}>{PAYOUTS_EMPTY.body}</EmptyState>
        ) : (
          <>
            <PayoutRows runs={runs} />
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
            {summary && <p className="m-vh__muted">{footerWords(summary)}</p>}
          </>
        )}
      </>
    );
  }

  return (
    <div className="m-vh" aria-busy={loading || undefined}>
      <header className="m-vh__head">
        <div>
          <h1 className="cr-title m-vh__h">Payouts</h1>
          <p className="m-vh__muted">{PAYOUTS_LEDE}</p>
        </div>
        <Button variant="secondary" loading={downloading} disabled={!online} onClick={() => void onStatement()}>
          This month's statement
        </Button>
      </header>
      {!online && q.data && (
        <p className="m-vh__offline" role="status">
          You're offline. This is what we last saw.
        </p>
      )}
      {body}
    </div>
  );
}
