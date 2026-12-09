import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Button, EmptyState, ErrorState, Icon, OfflineState, Skeleton, SlowBar, useOnline } from "@cral/ui/v2";
import { useToast } from "../components/portal/Toast.js";
import { PayoutFootnote, PayoutLines, PayoutMast, PayoutQueries } from "../components/payouts/PayoutParts.js";
import { QuerySheet } from "../components/payouts/QuerySheet.js";
import { ApiClientError } from "../lib/api.js";
import { downloadPayoutReceipt, useCreatePayoutQuery, usePayout, usePayoutQueries } from "../lib/payouts-api.js";
import { queryAttempt, queryErrorWords, type QueryAttempt } from "../lib/payout-view.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { useSlow } from "../lib/use-slow.js";
import "../components/vehicles/vehicles.css";
import "../components/payouts/payouts.css";

const GREEN = "#57D69E";
const RED = "#D81E32";

/**
 * One payout run on v2 (Phase 7 M8): what it paid, where it went, the
 * lines behind it, the receipt, and "Query this payout". Same calls and
 * payloads as v1, except the query's Idempotency-Key: one per trimmed
 * message (`queryAttempt`), kept with the words across the sheet closing
 * until a send succeeds or the run changes, so a retry after a lost
 * response is replayed, not filed twice (v1 minted one per tap). Display only: API
 * figures through `formatKes`. Not from a canvas file: v2 tokens.
 */
export function PayoutDetail(): JSX.Element {
  const { payoutRunId } = useParams<{ payoutRunId: string }>();
  const toast = useToast();
  const online = useOnline();
  const q = usePayout(payoutRunId);
  const run = q.data;
  const queries = usePayoutQueries(payoutRunId);
  const loading = !run && q.fetchStatus === "fetching";
  const slow = useSlow(loading);
  usePageTitle(run ? `Payout ${run.ref}` : "Payout");
  const raise = useCreatePayoutQuery(payoutRunId ?? "");

  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  // The query's words and key: kept across the sheet closing, cleared on success or another run.
  const [draft, setDraft] = useState("");
  const attempt = useRef<QueryAttempt | null>(null);
  // Another run on the same route: nothing of the last one's carries over.
  const [shownId, setShownId] = useState(payoutRunId);
  if (shownId !== payoutRunId) {
    setShownId(payoutRunId);
    setSheetOpen(false);
    setSheetError(null);
    setDraft("");
    attempt.current = null;
  }
  // The last run's send state (pending, error) doesn't carry over either. After render: reset notifies the observer.
  const resetRaise = raise.reset;
  useEffect(() => {
    resetRaise();
  }, [payoutRunId, resetRaise]);

  const notFound = !payoutRunId || (q.error instanceof ApiClientError && q.error.status === 404);
  const back = (
    <Link to="/payouts" className="m-vh__back">
      <Icon name="chevron-left" size={18} /> All payouts
    </Link>
  );

  if (!run || notFound) {
    let state: JSX.Element;
    if (notFound) {
      // The API's own words for 404 `payout_run_not_found`.
      state = <EmptyState title="Payout not found">That payout doesn't exist on your account.</EmptyState>;
    } else if (loading && online) {
      state = (
        <>
          {slow && <SlowBar />}
          <Skeleton h={28} w={160} />
          <Skeleton h={40} w={220} />
          <Skeleton h={220} r={16} />
        </>
      );
    } else if (online && !q.isPending) {
      state = <ErrorState onRetry={() => void q.refetch()} />;
    } else {
      state = <OfflineState onRetry={() => void q.refetch()} />;
    }
    return (
      <div className="m-vh" aria-busy={loading || undefined}>
        {back}
        {state}
      </div>
    );
  }

  const current = run;

  async function onReceipt(): Promise<void> {
    setDownloading(true);
    try {
      await downloadPayoutReceipt(current.id, current.ref);
      toast(`Receipt for ${current.ref} downloaded.`, GREEN);
    } catch {
      toast("That receipt couldn't be prepared. Try again in a moment.", RED);
    } finally {
      setDownloading(false);
    }
  }

  function openSheet(): void {
    setSheetError(null);
    setSheetOpen(true);
  }

  function closeSheet(): void {
    setSheetOpen(false);
    setSheetError(null);
  }

  function send(message: string): void {
    const tried = queryAttempt(message, attempt.current);
    attempt.current = tried;
    setSheetError(null);
    raise.mutate(
      { message: tried.message, key: tried.key },
      {
        onSuccess: () => {
          closeSheet();
          setDraft("");
          attempt.current = null;
          toast("Sent to CRAL support.", GREEN);
        },
        onError: (err) => setSheetError(queryErrorWords(err)),
      },
    );
  }

  return (
    <div className="m-vh m-vh--detail">
      {back}
      {!online && (
        <p className="m-vh__offline" role="status">
          You're offline. This is what we last saw.
        </p>
      )}
      <PayoutMast run={run}>
        <div className="m-vh-mast__acts">
          <Button variant="secondary" loading={downloading} disabled={!online} onClick={() => void onReceipt()}>
            Download receipt
          </Button>
          <Button variant="secondary" disabled={!online} onClick={openSheet}>
            Query this payout
          </Button>
        </div>
      </PayoutMast>
      <PayoutLines run={run} />
      <PayoutFootnote run={run} />
      <PayoutQueries
        queries={queries.data?.data}
        loading={!queries.data && queries.fetchStatus === "fetching"}
        failed={!queries.data && queries.isError}
        onRetry={() => void queries.refetch()}
      />
      {sheetOpen && <QuerySheet payoutRef={run.ref} message={draft} onMessage={setDraft} pending={raise.isPending} error={sheetError} onSend={send} onClose={closeSheet} />}
    </div>
  );
}
