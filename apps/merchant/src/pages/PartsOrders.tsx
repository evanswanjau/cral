import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { Button, Chip, ChipRow, EmptyState, ErrorState, Icon, OfflineState, Skeleton, SlowBar, useOnline } from "@cral/ui/v2";
import { useToast } from "../components/portal/Toast.js";
import { OrderRows } from "../components/parts-orders/OrderRows.js";
import { CustomerCard, OrderLines, OrderMast, OrderMoneyCard, ProblemCard, RefundPicks } from "../components/parts-orders/OrderParts.js";
import { DisputeSheet, RefundSheet } from "../components/parts-orders/OrderSheets.js";
import { ApiClientError } from "../lib/api.js";
import { useShopOrder, useShopOrderAction, useShopOrderPages, type ShopOrderFilter } from "../lib/parts-products-api.js";
import {
  ORDER_EMPTY,
  ORDER_FILTERS,
  REFUND_UNSURE,
  apiWords,
  movedWords,
  orderActions,
  orderPageCounts,
  refundAttempt,
  refundOutcome,
  type RefundAttempt,
} from "../lib/parts-orders-view.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { useSlow } from "../lib/use-slow.js";
import "../components/vehicles/vehicles.css";

const GREEN = "#57D69E";
const GREY = "#8C97A8";

/**
 * "Parts orders" on v2 (Phase 7 M7b, docs/decisions/parts.md PT7, PT8):
 * what customers bought from this shop through the store, filter chips
 * with the API's whole-set count, every page through the cursor (v1
 * stopped at 50). Money by status only (`lib/parts-orders-view.ts`).
 * Not from a canvas file: v2 tokens.
 */
export function PartsOrderList(): JSX.Element {
  usePageTitle("Parts orders");
  const online = useOnline();
  const [filter, setFilter] = useState<ShopOrderFilter>("active");
  const q = useShopOrderPages(filter);
  const loading = !q.data && q.fetchStatus === "fetching";
  const slow = useSlow(loading);

  // Keep the last whole-set count while a new filter's first page loads, so the chip doesn't blank.
  const lastCounts = useRef(orderPageCounts(q.data?.pages));
  const fresh = orderPageCounts(q.data?.pages);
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
    body = <EmptyState title={ORDER_EMPTY[filter].title}>{ORDER_EMPTY[filter].body}</EmptyState>;
  } else {
    body = (
      <>
        <OrderRows rows={rows} />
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
      </>
    );
  }

  return (
    <div className="m-vh" aria-busy={loading || undefined}>
      <header className="m-vh__head">
        <div>
          <h1 className="cr-title m-vh__h">Parts orders</h1>
          <p className="m-vh__muted">Parts customers bought from your shop. They have paid CRAL before an order shows here.</p>
        </div>
      </header>
      {!online && q.data && (
        <p className="m-vh__offline" role="status">
          You're offline. This is what we last saw.
        </p>
      )}
      <ChipRow label="Filter parts orders">
        {ORDER_FILTERS.map((f) => (
          <Chip key={f.key} selected={filter === f.key} onClick={() => setFilter(f.key)}>
            {f.label}
            {f.key === "to_send" && counts?.to_send ? ` (${counts.to_send})` : ""}
          </Chip>
        ))}
      </ChipRow>
      {body}
    </div>
  );
}

/**
 * One store order on v2 (Phase 7 M7b): mark it sent or ready, then handed
 * over; on a problem, refund the parts behind a confirm sheet or tell CRAL
 * why not. Same calls and payloads as v1, except the refund's
 * Idempotency-Key: one per attempt, bound to the picked items, reused on
 * a retry (`refundAttempt`). After a failed move the order is re-read.
 * Not from a canvas file: v2 tokens.
 */
export function PartsOrderDetail(): JSX.Element {
  const { orderId } = useParams();
  const flash = useToast();
  const online = useOnline();
  const qc = useQueryClient();
  const q = useShopOrder(orderId);
  const o = q.data;
  const loading = !o && q.fetchStatus === "fetching";
  const slow = useSlow(loading);
  usePageTitle(o ? `Order ${o.ref}` : "Parts order");

  const a = useShopOrderAction(orderId ?? "");
  const [picked, setPicked] = useState<string[]>([]);
  const [sheet, setSheet] = useState<null | "refund" | "dispute">(null);
  const [attempt, setAttempt] = useState<RefundAttempt | null>(null);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  // What is open now, for a re-read that lands after the sheet closed or reopened.
  const sheetRef = useRef(sheet);
  sheetRef.current = sheet;
  const attemptRef = useRef(attempt);
  attemptRef.current = attempt;
  // Another order on the same route: nothing of the last one's carries over.
  const [shownId, setShownId] = useState(orderId);
  if (shownId !== orderId) {
    setShownId(orderId);
    setPicked([]);
    setSheet(null);
    setAttempt(null);
    setSheetError(null);
    setActionError(null);
  }

  /** After a failed move: a lost response may have landed, so read the order again. */
  const reread = async () => {
    void qc.invalidateQueries({ queryKey: ["parts-orders"] });
    const r = await q.refetch();
    return r.data;
  };

  const notFound = !orderId || (q.error instanceof ApiClientError && q.error.status === 404);
  const back = (
    <Link to="/parts-orders" className="m-vh__back">
      <Icon name="chevron-left" size={18} /> All parts orders
    </Link>
  );

  if (!o || notFound) {
    let state: JSX.Element;
    if (notFound) {
      // The API's own words for 404 `order_not_found`.
      state = <EmptyState title="Order not found">That order isn't on your account.</EmptyState>;
    } else if (loading && online) {
      state = (
        <>
          {slow && <SlowBar />}
          <Skeleton h={28} w={160} />
          <Skeleton h={40} w={260} />
          <Skeleton h={200} r={16} />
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

  const acts = orderActions(o);
  // Only picks that are still open problem items count (a re-read may have settled some).
  const picks = picked.filter((id) => acts.refundable.some((i) => i.id === id));
  const busy = a.sent.isPending || a.handedOver.isPending;
  const fail = (err: unknown) => {
    setActionError(apiWords(err));
    void reread();
  };

  const closeSheet = () => {
    setSheet(null);
    setSheetError(null);
  };

  const refundDone = () => {
    closeSheet();
    setPicked([]);
    flash("Refund on its way to the customer.", GREEN);
  };

  function confirmRefund() {
    if (!attempt) return;
    const tried = attempt;
    setSheetError(null);
    a.refundItems.mutate(
      { itemIds: tried.ids, key: tried.key },
      {
        onSuccess: refundDone,
        onError: (err) => {
          setSheetError(apiWords(err, REFUND_UNSURE));
          // A lost response may have landed: read again, and close as done if it did (or the order moved on),
          // but only if this sheet and this attempt are still the ones open.
          void reread().then((next) => {
            if (!next || sheetRef.current !== "refund" || attemptRef.current !== tried) return;
            const outcome = refundOutcome(next, tried.ids);
            if (outcome === "done") refundDone();
            else if (outcome === "moved") {
              closeSheet();
              setPicked([]);
              flash("This order has moved on. This is where it stands now.", GREY);
            }
          });
        },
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
      <OrderMast o={o}>
        {(acts.sent || acts.handedOver) && (
          <div className="m-vh-mast__acts">
            {acts.sent && (
              <Button
                loading={a.sent.isPending}
                disabled={!online || busy}
                onClick={() => {
                  setActionError(null);
                  a.sent.mutate(undefined, { onSuccess: () => flash(movedWords("sent", o), GREEN), onError: fail });
                }}
              >
                {acts.sent}
              </Button>
            )}
            {acts.handedOver && (
              <Button
                // While paid, "Mark it sent" is the next step; handing over straight away stays available.
                variant={o.status === "paid" ? "secondary" : "primary"}
                loading={a.handedOver.isPending}
                disabled={!online || busy}
                onClick={() => {
                  setActionError(null);
                  a.handedOver.mutate(undefined, { onSuccess: () => flash(movedWords("handedOver", o), GREEN), onError: fail });
                }}
              >
                {acts.handedOver}
              </Button>
            )}
          </div>
        )}
        <div role="alert">{actionError && <p className="m-vh__error">{actionError}</p>}</div>
        {!online && (acts.sent || acts.handedOver) && <p className="m-vh__muted">You're offline. You can do this when you're back.</p>}
      </OrderMast>

      <ProblemCard o={o}>
        {(acts.refundable.length > 0 || acts.dispute) && (
          <RefundPicks
            items={acts.refundable}
            picked={picks}
            online={online}
            dispute={acts.dispute}
            onPick={(id, on) => setPicked((now) => (on ? [...now.filter((x) => x !== id), id] : now.filter((x) => x !== id)))}
            onRefund={() => {
              // A new key each time the sheet opens, bound to these picks; they can't change inside it.
              setAttempt(refundAttempt(picks, null));
              setSheetError(null);
              setActionError(null);
              setSheet("refund");
            }}
            onDispute={() => {
              setSheetError(null);
              setActionError(null);
              setSheet("dispute");
            }}
          />
        )}
      </ProblemCard>

      <OrderLines o={o} />
      <OrderMoneyCard o={o} />
      <CustomerCard o={o} />

      {sheet === "refund" && attempt && (
        <RefundSheet o={o} ids={attempt.ids} pending={a.refundItems.isPending} error={sheetError} onConfirm={confirmRefund} onClose={closeSheet} />
      )}
      {sheet === "dispute" && (
        <DisputeSheet
          pending={a.dispute.isPending}
          error={sheetError}
          onClose={closeSheet}
          onSend={(note) => {
            setSheetError(null);
            a.dispute.mutate(note, {
              onSuccess: () => {
                closeSheet();
                flash("Sent to CRAL.", GREEN);
              },
              onError: (err) => {
                setSheetError(apiWords(err));
                void reread().then((next) => {
                  if (sheetRef.current !== "dispute") return;
                  // Already with CRAL, or settled meanwhile: nothing left to send.
                  if (next && (next.seller_disputed || next.status !== "problem")) closeSheet();
                });
              },
            });
          }}
        />
      )}
    </div>
  );
}
