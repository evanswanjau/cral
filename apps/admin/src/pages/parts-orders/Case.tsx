import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Plate, useOnline } from "@cral/ui/v2";
import { INBOX_QUERY_KEY } from "../../lib/inbox-api.js";
import { fetchStoreOrder, resolveStoreOrder } from "../../lib/parts-api.js";
import {
  SETTLE_CHECK_FAILED_WORDS,
  STORE_SETTLE_FAILED_WORDS,
  afterStoreSettleFailure,
  livePick,
  pickWords,
  sheetClosedWords,
  storeHeading,
  storeMoneyFoot,
  storeMoneyRows,
  storeOrderRows,
  storeProblem,
  storeSettledToast,
  storeStatusView,
  storeStatusWords,
  storeTimeline,
  togglePick,
} from "../../lib/parts-orders-view.js";
import { OFFLINE_ACTION_WORDS, actionsLocked, failureOutcome } from "../../lib/review-view.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { ActionDock, CaseBack, CaseLoadState, StaleLine, StatusChip } from "../../components/console/review/CaseParts.js";
import { FactSection, StoreItemsSection, StoreSettleSheet } from "../../components/console/review/OrderParts.js";
import { Toast } from "../../components/console/review/Progress.js";
import { useListFeedback } from "../../components/console/review/useListFeedback.js";

const GREEN = "var(--cr-verified)";
const AMBER = "var(--cr-pending)";

/**
 * One parts store order for Ops (Phase 5 PT8). On a problem Ops ticks the
 * parts to refund; unticked problem parts are released. Both sides read
 * the note.
 *
 * Phase 7 O3c: on v2 in the garage job's idiom (O3b), not from a canvas or
 * preview screen. v1's calls, query keys, body and one `Idempotency-Key`
 * per attempt (`resolveStoreOrder` makes it, so the lock while one is on
 * its way is what stops a double click). New: settling asks first in a
 * sheet, where the note now lives. v1's "Refund now" total is gone: it
 * was summed here, by a delivery-fee rule the API doesn't use. A failure
 * closes the sheet, keeps the ticks and the note and reads the order again
 * before anything can be tried. The sheet reads the order again as it
 * opens, so it never confirms a plan made from an old copy.
 */
export function Case(): JSX.Element {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const online = useOnline();
  const key = ["admin", "parts-order", id];
  const {
    data: o,
    error,
    isError,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: key,
    queryFn: () => fetchStoreOrder(id!),
    enabled: !!id,
  });

  usePageTitle(o ? `Parts order ${o.ref}` : "Parts order");

  const [settling, setSettling] = useState(false);
  // The read behind the sheet: Confirm is off until it lands. The count drops an answer that lands after the sheet closed.
  const [checking, setChecking] = useState(false);
  const check = useRef(0);
  const [pick, setPick] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const { toast, flash, headingRef, focusHeading } = useListFeedback(actionError);

  useEffect(() => {
    check.current += 1;
    setChecking(false);
    setSettling(false);
    setPick([]);
    setNote("");
    setActionError(null);
  }, [id]);

  // The list and the Inbox's problem count both change with a settle.
  const reReadAround = () => {
    void qc.invalidateQueries({ queryKey: ["admin", "parts-orders"] });
    void qc.invalidateQueries({ queryKey: INBOX_QUERY_KEY });
  };
  // The sheet's opener is gone once an order is settled: focus goes to the heading.
  const settled = (words: string, dot: string) => {
    check.current += 1;
    setChecking(false);
    setSettling(false);
    setPick([]);
    setNote("");
    setActionError(null);
    flash(words, dot);
    focusHeading();
  };

  const settleMut = useMutation({
    mutationFn: (input: { refundItemIds: string[]; note: string }) => resolveStoreOrder(id!, input.refundItemIds, input.note),
    onMutate: () => setActionError(null),
    onSuccess: (updated) => {
      // The answer's own id, not the route's: the cache entry is the order the API returned.
      qc.setQueryData(["admin", "parts-order", updated.id], updated);
      reReadAround();
      settled(storeSettledToast(updated.status), GREEN);
    },
    onError: async (e) => {
      setSettling(false);
      setActionError(failureOutcome(e, STORE_SETTLE_FAILED_WORDS).words);
      reReadAround();
      // The sheet's opener is off while the order is read again: focus goes to the heading.
      focusHeading();
      // Awaited, so the page stays locked until then. A plain call, not a
      // query: React Query would wait offline for as long as it lasts,
      // where this one fails (or times out) and lets the page go.
      await qc.cancelQueries({ queryKey: key });
      const now = await fetchStoreOrder(id!).catch(() => null);
      if (now) qc.setQueryData(["admin", "parts-order", now.id], now);
      else void qc.invalidateQueries({ queryKey: key });
      const after = afterStoreSettleFailure(now ? now.status : null);
      if (after.settled) settled(after.words, AMBER);
    },
  });

  const pending = settleMut.isPending;
  const locked = actionsLocked({ online, pending });

  const closeSheet = () => {
    check.current += 1;
    setChecking(false);
    setSettling(false);
  };
  const openSheet = async () => {
    const mine = ++check.current;
    setActionError(null);
    setChecking(true);
    setSettling(true);
    // A plain call, as after a failure: it fails or times out, never waits on a paused query.
    await qc.cancelQueries({ queryKey: key });
    const now = await fetchStoreOrder(id!).catch(() => null);
    if (check.current !== mine) return;
    if (now) {
      qc.setQueryData(["admin", "parts-order", now.id], now);
      setChecking(false);
    } else {
      closeSheet();
      setActionError(SETTLE_CHECK_FAILED_WORDS);
    }
  };

  // Any read (the sheet's own, or a refetch under it) can find the order already settled.
  const closedWords = sheetClosedWords({ open: settling, pending, status: o?.status ?? null });
  useEffect(() => {
    if (!closedWords) return;
    reReadAround();
    settled(closedWords, AMBER);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the decision changing closes the sheet
  }, [closedWords]);

  if (!o) {
    return (
      <CaseLoadState
        heading="Parts order"
        backTo="/parts-orders"
        backLabel="Back to parts orders"
        missingTitle="That isn't on file"
        missing="No parts order has this link. It may have been mistyped."
        error={error}
        isError={isError}
        online={online}
        onRetry={() => void refetch()}
      />
    );
  }

  const open = o.status === "problem";
  const problem = storeProblem(o);
  // From the order as last read: a part the shop refunded meanwhile drops out.
  const picked = livePick(o.items, pick);

  return (
    <div className="ops-review">
      <CaseBack to="/parts-orders" label="Back to parts orders" />
      <StaleLine online={online} refreshFailed={isError} fetching={isFetching} onRetry={() => void refetch()} />

      <header className="ops-review__card ops-case-head">
        <div className="ops-case-head__main">
          <div className="ops-case-head__tags">
            <StatusChip view={storeStatusView(o)} />
          </div>
          <h1 ref={headingRef} tabIndex={-1} className="cr-title ops-review__h">
            {storeHeading(o)}
          </h1>
          {o.shop && (
            <Link to={`/merchants/${o.shop.merchant_id}`} className="ops-review__link">
              Merchant file
            </Link>
          )}
        </div>
        <div className="ops-case-head__side">
          <div className="ops-case-head__ref">
            <span className="cr-overline">Order ref</span>
            <Plate value={o.ref} kind="Parts order" />
          </div>
        </div>
      </header>

      <div className="ops-case-cols">
        <div className="ops-case-cols__work">
          {problem && <FactSection id="problem" title={problem.title} rows={problem.rows} foot={problem.foot} />}
          <StoreItemsSection items={o.items} picking={open} picked={picked} busy={pending} onToggle={(itemId) => setPick(togglePick(picked, itemId))} />
          <FactSection id="order" title="The order" rows={storeOrderRows(o)} />
        </div>
        <div className="ops-case-cols__side">
          <FactSection id="money" title="Money" rows={storeMoneyRows(o)} foot={storeMoneyFoot(o)} />
          <FactSection id="timeline" title="Timeline" rows={storeTimeline(o)} />
        </div>
      </div>

      {!online && open && <p className="ops-review__offline">{OFFLINE_ACTION_WORDS}</p>}
      <ActionDock
        alert={actionError}
        status={
          <>
            <p className="ops-dock__words">{storeStatusWords(o)}</p>
            {open && (
              <p className="ops-dock__words" aria-live="polite">
                {pickWords(picked.length)}
              </p>
            )}
          </>
        }
        actions={
          open ? (
            <Button variant="primary" disabled={locked} loading={pending} onClick={() => void openSheet()}>
              Settle
            </Button>
          ) : undefined
        }
      />

      {settling && open && (
        <StoreSettleSheet
          order={o}
          picked={picked}
          note={note}
          busy={pending}
          checking={checking}
          onNote={setNote}
          onConfirm={(input) => settleMut.mutate(input)}
          onClose={closeSheet}
        />
      )}

      <Toast toast={toast} />
    </div>
  );
}
