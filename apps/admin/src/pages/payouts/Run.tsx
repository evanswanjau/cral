import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Plate, useOnline } from "@cral/ui/v2";
import { getAdminMe } from "../../lib/auth-api.js";
import { INBOX_QUERY_KEY } from "../../lib/inbox-api.js";
import { fetchPayoutRun, payPayoutRun } from "../../lib/payouts-api.js";
import { markKey, payStep, pressPay } from "../../lib/payout-mark.js";
import { PAY_IDLE, payLocked, readNote, type PayEvent, type PayState } from "../../lib/payout-pay.js";
import {
  PAY_MUTATION,
  PAY_TIMEOUT_MS,
  endBy,
  WATCH_FOR_MS,
  isOpenRun,
  isRetry,
  pageLink,
  payAnswer,
  payLabel,
  payRefusal,
  payable,
  readRun,
  runKey,
  runRows,
  runStatusView,
  runWords,
  watchEvery,
  type PayBase,
} from "../../lib/payouts-view.js";
import { OFFLINE_ACTION_WORDS, actionsLocked } from "../../lib/review-view.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { ActionDock, CaseBack, CaseLoadState, StaleLine, StatusChip } from "../../components/console/review/CaseParts.js";
import { AttemptsSection, JobsSection, PaySheet } from "../../components/console/review/MoneyParts.js";
import { FactSection } from "../../components/console/review/OrderParts.js";
import { Toast } from "../../components/console/review/Progress.js";
import { useListFeedback } from "../../components/console/review/useListFeedback.js";

const GREEN = "var(--cr-verified)";
const AMBER = "var(--cr-pending)";

/** Keyed by id: an open sheet and its key never carry over to another run. */
export function Run(): JSX.Element {
  const { id } = useParams<{ id: string }>();
  return <RunPage key={id} id={id ?? ""} />;
}

/**
 * One payout run: what it pays for, where it goes, every attempt, and Pay.
 *
 * Phase 7 O4: on v2 in the order cases' idiom, not from a canvas or
 * preview screen. v1's calls, query keys, empty body and one
 * `Idempotency-Key` per open sheet. The sheet reads the run again as it
 * opens. What locks Pay, what asks for the statement tick and what the
 * alert says is `lib/payout-pay.ts`: after a failed press Pay stays off
 * until the run has been read again (and for a minute after one that
 * proved nothing), since paying twice is worse than a locked page. Its
 * state lives in the query client, and a press in doubt is marked in
 * localStorage before it goes out (`lib/payout-mark.ts`), so leaving the
 * page, a reload, a sign-out or a second tab doesn't lose it.
 */
function RunPage({ id }: { id: string }): JSX.Element {
  const qc = useQueryClient();
  const online = useOnline();
  const key = runKey(id);
  const payKey = ["admin", "payout-pay", id];

  // On from the first look, so a run on its way doesn't open on Check again.
  const [watching, setWatching] = useState(true);
  const [watchRound, setWatchRound] = useState(0);
  const {
    data: run,
    error,
    isError,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: key,
    queryFn: () => fetchPayoutRun(id),
    enabled: !!id,
    // While a payment is on its way, keep the screen current for a while.
    refetchInterval: (q) => watchEvery(q.state.data?.status, watching),
  });
  const { data: me } = useQuery({ queryKey: ["admin", "me"], queryFn: getAdminMe, retry: false });
  // Never fetched: the query client only holds it, so it outlives the page (and goes on sign-out).
  const { data: pay = PAY_IDLE } = useQuery<PayState>({ queryKey: payKey, queryFn: () => PAY_IDLE, enabled: false, staleTime: Infinity, gcTime: Infinity });
  const payNow = () => qc.getQueryData<PayState>(payKey) ?? PAY_IDLE;
  const dispatch = (e: PayEvent) => {
    const next = payStep(id, payNow(), e);
    qc.setQueryData<PayState>(payKey, next);
    // As the query client holds it: it keeps unchanged parts, so `sending` can be told apart by identity.
    return payNow();
  };

  usePageTitle(run ? `Payout ${run.ref}` : "Payout run");

  const [rechecking, setRechecking] = useState(false);
  const { toast, flash, headingRef, focusHeading } = useListFeedback(pay.alert);

  useEffect(() => {
    dispatch({ type: "arrive" });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- on arrival only
  }, []);
  // Another tab may press Pay on this run.
  useEffect(() => {
    const sync = () => void dispatch({ type: "sync" });
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === markKey(id)) sync();
    };
    window.addEventListener("focus", sync);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("focus", sync);
      window.removeEventListener("storage", onStorage);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the page is keyed by id
  }, []);
  // A read under the open sheet can find the run already moved on.
  useEffect(() => {
    const had = payNow().sheet;
    if (!run || !had) return;
    if (!dispatch({ type: "seen", run }).sheet) focusHeading();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- each new read of the run, once
  }, [run]);

  const sending = run?.status === "processing";
  useEffect(() => {
    setWatching(true);
    if (!sending) return;
    const t = window.setTimeout(() => setWatching(false), WATCH_FOR_MS);
    return () => window.clearTimeout(t);
  }, [sending, watchRound]);

  const reReadAround = () => {
    void qc.invalidateQueries({ queryKey: ["admin", "payout-runs", "list"] });
    void qc.invalidateQueries({ queryKey: INBOX_QUERY_KEY });
  };
  /** A plain read, not a query: React Query would wait offline for as long as it lasts. */
  const readNow = async () => {
    await qc.cancelQueries({ queryKey: key });
    const now = await readRun(id, fetchPayoutRun);
    if (now) qc.setQueryData(key, now);
    return now;
  };
  const recheck = async () => {
    setRechecking(true);
    const askedAt = Date.now();
    const now = await readNow();
    reReadAround();
    dispatch({ type: "read", run: now, askedAt });
    const note = readNote(now);
    if (note) flash(note, AMBER);
    setRechecking(false);
  };

  const payMut = useMutation({
    ...PAY_MUTATION,
    mutationFn: async (input: { key: string; base: PayBase }) => {
      const updated = await endBy(payPayoutRun(id, input.key), PAY_TIMEOUT_MS);
      // An empty or foreign answer proves nothing.
      if (updated?.id !== id) throw new Error("no usable answer");
      return updated;
    },
    onSuccess: async (updated, input) => {
      qc.setQueryData(key, updated);
      reReadAround();
      const { lock } = dispatch({ type: "answered", base: input.base, run: updated, at: Date.now() });
      if (lock) {
        // An answer that proves nothing is read again like a failure.
        focusHeading();
        return recheck();
      }
      void qc.invalidateQueries({ queryKey: key });
      const answer = payAnswer(updated.status);
      if (answer.note) flash(answer.words, updated.status === "paid" ? GREEN : AMBER);
      focusHeading();
    },
    onError: async (e, input) => {
      dispatch({ type: "failed", base: input.base, refusal: payRefusal(e), at: Date.now() });
      focusHeading();
      await recheck();
    },
  });

  const { sheet } = pay;
  const pending = pay.sending !== null;
  const locked = actionsLocked({ online, pending }) || rechecking || payLocked(pay);

  const openSheet = async () => {
    // One key per open sheet, v1's shape: a double click replays instead of paying twice.
    const sheetKey = `adm-${crypto.randomUUID()}`;
    if (dispatch({ type: "open", key: sheetKey }).sheet?.key !== sheetKey) return;
    const now = await readNow();
    if (!dispatch({ type: "opened", key: sheetKey, run: now }).sheet) focusHeading();
  };
  const send = () => {
    pressPay(payNow, dispatch, (press) => payMut.mutate({ key: press.key, base: press.base }));
    // Another tab's press closed the sheet.
    if (!payNow().sheet) focusHeading();
  };
  const checkAgain = async () => {
    setWatchRound((n) => n + 1);
    if (!pay.alert && !pay.lock) return void refetch();
    await recheck();
    focusHeading();
  };

  if (!run) {
    return (
      <CaseLoadState
        heading="Payout run"
        backTo="/payouts"
        backLabel="Back to payouts"
        missingTitle="That isn't on file"
        missing="No payout run has this link. It may have been mistyped."
        errorNoun="that payout"
        error={error}
        isError={isError}
        online={online}
        onRetry={() => void refetch()}
      />
    );
  }

  const open = isOpenRun(run.status);
  const merchantFile = pageLink(me, "/merchants", run.merchant.id);
  const canPay = payable(run);
  const canCheckAgain = pay.alert !== null || pay.lock !== null || (sending && !watching);

  return (
    <div className="ops-review">
      <CaseBack to="/payouts" label="Back to payouts" />
      <StaleLine online={online} refreshFailed={isError} fetching={isFetching} onRetry={() => void refetch()} />

      <header className="ops-review__card ops-case-head">
        <div className="ops-case-head__main">
          <div className="ops-case-head__tags">
            <StatusChip view={runStatusView(run.status)} />
          </div>
          <h1 ref={headingRef} tabIndex={-1} className="cr-title ops-review__h">
            {run.merchant.name}
          </h1>
          {merchantFile && (
            <Link to={merchantFile} className="ops-review__link">
              Merchant file
            </Link>
          )}
        </div>
        <div className="ops-case-head__side">
          <div className="ops-case-head__ref">
            <span className="cr-overline">Payout ref</span>
            <Plate value={run.ref} kind="Payout" />
          </div>
        </div>
      </header>

      <div className="ops-case-cols">
        <div className="ops-case-cols__work">
          {run.attempts.length > 0 && <AttemptsSection attempts={run.attempts} />}
          <JobsSection lines={run.lines} linkFor={(l) => pageLink(me, "/bookings", l.booking_id)} />
        </div>
        <div className="ops-case-cols__side">
          <FactSection id="payout" title="The payout" rows={runRows(run)} />
        </div>
      </div>

      {!online && open && <p className="ops-review__offline">{OFFLINE_ACTION_WORDS}</p>}
      <ActionDock
        alert={pay.alert}
        status={
          <p className="ops-dock__words" aria-live="polite">
            {runWords(run)}
          </p>
        }
        actions={
          canCheckAgain || canPay ? (
            <>
              {canCheckAgain && (
                <Button variant="secondary" icon="refresh" disabled={!online || pending || isFetching || rechecking} loading={rechecking} onClick={() => void checkAgain()}>
                  Check again
                </Button>
              )}
              {canPay && (
                <Button variant="primary" disabled={locked} loading={pending} onClick={() => void openSheet()}>
                  {payLabel(run)}
                </Button>
              )}
            </>
          ) : undefined
        }
      />

      {sheet && (
        <PaySheet
          run={run}
          retry={sheet.retry || isRetry(run)}
          unclear={pay.unclear !== null || pay.sending?.unclear != null}
          ticked={sheet.ticked}
          busy={pending}
          checking={!sheet.base}
          onTick={(on) => dispatch({ type: "tick", on })}
          onConfirm={send}
          onClose={() => dispatch({ type: "close" })}
        />
      )}

      <Toast toast={toast} />
    </div>
  );
}
