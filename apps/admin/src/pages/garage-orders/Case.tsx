import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Plate, useOnline } from "@cral/ui/v2";
import { fetchGarageOrder, resolveGarageOrder } from "../../lib/garage-orders-api.js";
import {
  SETTLE_FAILED_WORDS,
  afterSettleFailure,
  garageHeading,
  garageJobRows,
  garageMoneyFoot,
  garageMoneyRows,
  garageProblem,
  garageQuotes,
  garageStatusView,
  garageStatusWords,
  garageTimeline,
  settledToast,
  type SettleOutcome,
} from "../../lib/garage-view.js";
import { INBOX_QUERY_KEY } from "../../lib/inbox-api.js";
import { OFFLINE_ACTION_WORDS, actionsLocked, failureOutcome } from "../../lib/review-view.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { ActionDock, CaseBack, CaseLoadState, StaleLine, StatusChip } from "../../components/console/review/CaseParts.js";
import { FactSection, QuoteSection, SettleSheet } from "../../components/console/review/OrderParts.js";
import { Toast } from "../../components/console/review/Progress.js";
import { useListFeedback } from "../../components/console/review/useListFeedback.js";

const GREEN = "var(--cr-verified)";
const AMBER = "var(--cr-pending)";

/**
 * One garage job (or quoted spare part) for Ops. A `problem` job is
 * settled here: release (completed, paid in the garage's next run) or
 * refund. Both sides read the note, so it is required.
 *
 * Phase 7 O3b: on v2 in the review cases' idiom, not from a canvas or
 * preview screen. v1's calls, query keys and body, and its
 * `Idempotency-Key` (`resolveGarageOrder` makes one per attempt, so the
 * lock while one is on its way is what stops a double click). The outcome
 * and the note moved into a sheet. A failure closes it, keeps both and
 * reads the job again before anything can be tried: a lost answer may
 * have settled it (a second try is a 409, not a replay), and then the
 * page shows that instead of an error. Money is the API's own figures,
 * labelled by status (`lib/garage-view.ts`).
 */
export function Case(): JSX.Element {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const online = useOnline();
  const key = ["admin", "garage-orders", id];
  const {
    data: o,
    error,
    isError,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: key,
    queryFn: () => fetchGarageOrder(id!),
    enabled: !!id,
  });

  usePageTitle(o ? `Garage job ${o.ref}` : "Garage job");

  const [settling, setSettling] = useState(false);
  const [outcome, setOutcome] = useState<SettleOutcome | null>(null);
  const [note, setNote] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const { toast, flash, headingRef, focusHeading } = useListFeedback(actionError);

  useEffect(() => {
    setSettling(false);
    setOutcome(null);
    setNote("");
    setActionError(null);
  }, [id]);

  // The list and the Inbox's problem count both change with a settle.
  const reReadAround = () => {
    void qc.invalidateQueries({ queryKey: ["admin", "garage-orders", "list"] });
    void qc.invalidateQueries({ queryKey: INBOX_QUERY_KEY });
  };
  // The sheet's opener is gone once a job is settled: focus goes to the heading.
  const settled = (words: string, dot: string) => {
    setSettling(false);
    setOutcome(null);
    setNote("");
    setActionError(null);
    flash(words, dot);
    focusHeading();
  };

  const settleMut = useMutation({
    mutationFn: (input: { outcome: SettleOutcome; note: string }) => resolveGarageOrder(id!, input),
    onMutate: () => setActionError(null),
    onSuccess: (updated) => {
      // The answer's own id, not the route's: the cache entry is the job the API returned.
      qc.setQueryData(["admin", "garage-orders", updated.id], updated);
      reReadAround();
      settled(settledToast(updated.status), GREEN);
    },
    onError: async (e) => {
      setSettling(false);
      setActionError(failureOutcome(e, SETTLE_FAILED_WORDS).words);
      reReadAround();
      // The sheet's opener is off while the job is read again: focus goes to the heading.
      focusHeading();
      // Awaited, so the page stays locked until then. A plain call, not a
      // query: React Query would wait offline for as long as it lasts,
      // where this one fails (or times out) and lets the page go.
      await qc.cancelQueries({ queryKey: key });
      const now = await fetchGarageOrder(id!).catch(() => null);
      if (now) qc.setQueryData(["admin", "garage-orders", now.id], now);
      else void qc.invalidateQueries({ queryKey: key });
      const after = afterSettleFailure(now ? now.status : null);
      if (after.settled) settled(after.words, AMBER);
    },
  });

  const pending = settleMut.isPending;
  const locked = actionsLocked({ online, pending });

  if (!o) {
    return (
      <CaseLoadState
        heading="Garage job"
        backTo="/garage-orders"
        backLabel="Back to garage jobs"
        missingTitle="That isn't on file"
        missing="No garage job or parts order has this link. It may have been mistyped."
        error={error}
        isError={isError}
        online={online}
        onRetry={() => void refetch()}
      />
    );
  }

  const open = o.status === "problem";
  const problem = garageProblem(o);

  return (
    <div className="ops-review">
      <CaseBack to="/garage-orders" label="Back to garage jobs" />
      <StaleLine online={online} refreshFailed={isError} fetching={isFetching} onRetry={() => void refetch()} />

      <header className="ops-review__card ops-case-head">
        <div className="ops-case-head__main">
          <div className="ops-case-head__tags">
            <StatusChip view={garageStatusView(o)} />
          </div>
          <h1 ref={headingRef} tabIndex={-1} className="cr-title ops-review__h">
            {garageHeading(o)}
          </h1>
          <Link to={`/merchants/${o.merchant_id}`} className="ops-review__link">
            Merchant file
          </Link>
        </div>
        <div className="ops-case-head__side">
          <div className="ops-case-head__ref">
            <span className="cr-overline">{o.kind === "part" ? "Order ref" : "Job ref"}</span>
            <Plate value={o.ref} kind={o.kind === "part" ? "Parts order" : "Garage job"} />
          </div>
        </div>
      </header>

      <div className="ops-case-cols">
        <div className="ops-case-cols__work">
          {problem && <FactSection id="problem" title={problem.title} rows={problem.rows} foot={problem.foot} />}
          <FactSection id="job" title="The job" rows={garageJobRows(o)} />
          {garageQuotes(o).map((q) => (
            <QuoteSection key={q.id} quote={q} status={o.status} />
          ))}
        </div>
        <div className="ops-case-cols__side">
          <FactSection id="money" title="Money" rows={garageMoneyRows(o)} foot={garageMoneyFoot(o.status)} />
          <FactSection id="timeline" title="Timeline" rows={garageTimeline(o)} />
        </div>
      </div>

      {!online && open && <p className="ops-review__offline">{OFFLINE_ACTION_WORDS}</p>}
      <ActionDock
        alert={actionError}
        status={<p className="ops-dock__words">{garageStatusWords(o)}</p>}
        actions={
          open ? (
            <Button variant="primary" disabled={locked} loading={pending} onClick={() => setSettling(true)}>
              Settle
            </Button>
          ) : undefined
        }
      />

      {settling && open && (
        <SettleSheet
          order={o}
          outcome={outcome}
          note={note}
          busy={pending}
          onOutcome={setOutcome}
          onNote={setNote}
          onConfirm={(input) => settleMut.mutate(input)}
          onClose={() => setSettling(false)}
        />
      )}

      <Toast toast={toast} />
    </div>
  );
}
