import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { Button, EmptyState, ErrorState, Icon, OfflineState, Skeleton, SlowBar, useOnline } from "@cral/ui/v2";
import { useToast } from "../components/portal/Toast.js";
import { ExtraQuoteForm } from "../components/garage/ExtraQuoteForm.js";
import { ConfirmSheet } from "../components/garage/GarageSheets.js";
import { OrderMast, OrderMoneyCard, OrderQuoteCard, ProblemCard } from "../components/garage/OrderParts.js";
import { YourWorkOnThisCar } from "../components/garage/YourWorkOnThisCar.js";
import { ApiClientError } from "../lib/api.js";
import { useGarageOrder, useMarkReady, useSendExtra, useStartOrder, useWithdrawExtra } from "../lib/garage-orders-api.js";
import { orderActions, orderWords, withdrawExtraWords } from "../lib/garage-jobs-view.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { useSlow } from "../lib/use-slow.js";
import "../components/vehicles/vehicles.css";

/**
 * One garage job or parts order on v2 (Phase 7 M6c): start once paid,
 * quote extra work while in progress, mark the car ready (or a part
 * fitted or delivered), withdraw an open extra behind a sheet. Money is
 * the API's in shillings, gated by status (`lib/garage-jobs-view.ts`),
 * never a rate. Same calls, payloads and invalidations as before; none of
 * these moves takes an Idempotency-Key (garage.md: they move no money).
 * Not from a canvas file: v2 tokens.
 */
export function GarageOrderDetail(): JSX.Element {
  const { orderId } = useParams();
  const flash = useToast();
  const online = useOnline();
  const qc = useQueryClient();
  const q = useGarageOrder(orderId);
  const o = q.data;
  const loading = !o && q.fetchStatus === "fetching";
  const slow = useSlow(loading);
  usePageTitle(o ? `${orderWords(o.kind).ref} ${o.ref}` : "Jobs and orders");

  const start = useStartOrder(orderId ?? "");
  const ready = useMarkReady(orderId ?? "");
  const sendExtra = useSendExtra(orderId ?? "");
  const withdraw = useWithdrawExtra(orderId ?? "");
  const [extraOpen, setExtraOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [extraRefusal, setExtraRefusal] = useState<unknown>(null);
  // Focus goes back to "Quote extra work" when the form closes without sending.
  const extraButton = useRef<HTMLDivElement>(null);
  const [refocus, setRefocus] = useState(false);
  useEffect(() => {
    if (!refocus) return;
    setRefocus(false);
    extraButton.current?.querySelector("button")?.focus();
  }, [refocus]);
  // Another order on the same route: nothing of the last one's carries over.
  const [shownId, setShownId] = useState(orderId);
  if (shownId !== orderId) {
    setShownId(orderId);
    setExtraOpen(false);
    setSheetOpen(false);
    setSheetError(null);
    setActionError(null);
    setExtraRefusal(null);
  }

  /** After a failed move: a lost response may have landed, so read the order again. */
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["garage-orders"] });
    void qc.invalidateQueries({ queryKey: ["garage-order", orderId] });
  };
  const words = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong. Try again.");

  const notFound = !orderId || (q.error instanceof ApiClientError && q.error.status === 404);
  const back = (
    <Link to="/garage/orders" className="m-vh__back">
      <Icon name="chevron-left" size={18} /> {o ? orderWords(o.kind).back : "All jobs and orders"}
    </Link>
  );

  if (!o || notFound) {
    let state: JSX.Element;
    if (notFound) {
      // The API's 404 `order_not_found`, kind-neutral.
      state = <EmptyState title="Not found">That isn't one of your jobs or orders.</EmptyState>;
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

  const a = orderActions(o);
  const busy = start.isPending || ready.isPending;
  const fail = (err: unknown) => {
    setActionError(words(err));
    refresh();
  };

  return (
    <div className="m-vh m-vh--detail">
      {back}
      {!online && (
        <p className="m-vh__offline" role="status">
          You're offline. This is what we last saw.
        </p>
      )}
      <OrderMast o={o}>
        {(a.start || a.ready || (a.quoteExtra && !extraOpen)) && (
          <div className="m-vh-mast__acts">
            {a.start && (
              <Button
                loading={start.isPending}
                disabled={!online || busy}
                onClick={() => {
                  setActionError(null);
                  start.mutate(undefined, { onSuccess: () => flash("Marked as started.", "#57D69E"), onError: fail });
                }}
              >
                Start the work
              </Button>
            )}
            {a.ready && (
              <Button
                loading={ready.isPending}
                disabled={!online || busy}
                onClick={() => {
                  setActionError(null);
                  ready.mutate(undefined, {
                    onSuccess: () =>
                      flash(o.kind === "part" ? "The customer has been asked to confirm it's the right part." : "The customer has been told the car is ready.", "#57D69E"),
                    onError: fail,
                  });
                }}
              >
                {a.ready}
              </Button>
            )}
            {a.quoteExtra && !extraOpen && (
              <div ref={extraButton} className="m-gq-inline">
                <Button
                  variant="secondary"
                  disabled={!online || busy}
                  onClick={() => {
                    setExtraRefusal(null);
                    setActionError(null);
                    setExtraOpen(true);
                  }}
                >
                  Quote extra work
                </Button>
              </div>
            )}
          </div>
        )}
        {a.readyBlocked && <p className="m-vh__muted">{a.readyBlocked}</p>}
        <div role="alert">{actionError && <p className="m-vh__error">{actionError}</p>}</div>
        {!online && (a.start || a.ready || a.quoteExtra || a.withdrawExtra) && <p className="m-vh__muted">You're offline. You can do this when you're back.</p>}
      </OrderMast>

      {extraOpen && a.quoteExtra && (
        <ExtraQuoteForm
          key={o.id}
          online={online}
          busy={sendExtra.isPending}
          refusal={extraRefusal}
          onCancel={() => {
            setExtraOpen(false);
            setRefocus(true);
          }}
          onSend={(input) => {
            setExtraRefusal(null);
            sendExtra.mutate(input, {
              onSuccess: () => {
                setExtraOpen(false);
                flash("Extra-work quote sent to the customer.", "#57D69E");
              },
              onError: (err) => {
                // Also on the page: a re-read can close the form (an extra landed).
                setExtraRefusal(err);
                setActionError(words(err));
                refresh();
              },
            });
          }}
        />
      )}

      {o.quotes.map((quote) => (
        <OrderQuoteCard
          key={quote.id}
          o={o}
          q={quote}
          online={online}
          onWithdraw={
            a.withdrawExtra?.id === quote.id
              ? () => {
                  setSheetError(null);
                  setSheetOpen(true);
                }
              : undefined
          }
        />
      ))}

      <OrderMoneyCard o={o} />
      {o.kind !== "part" && <YourWorkOnThisCar orderId={o.id} />}
      <ProblemCard o={o} />

      {sheetOpen && a.withdrawExtra && (
        <ConfirmSheet
          title="Withdraw the extra-work quote?"
          description={withdrawExtraWords(a.withdrawExtra)}
          confirm="Withdraw extra-work quote"
          pending={withdraw.isPending}
          error={sheetError}
          onClose={() => setSheetOpen(false)}
          onConfirm={() => {
            const id = a.withdrawExtra?.id;
            if (!id) return;
            withdraw.mutate(id, {
              onSuccess: () => {
                setSheetOpen(false);
                flash("Extra-work quote withdrawn.", "#8C97A8");
              },
              onError: (err) => {
                // Also on the page: the re-read can close the sheet (the extra is no longer open).
                setSheetError(words(err));
                setActionError(words(err));
                refresh();
              },
            });
          }}
        />
      )}
    </div>
  );
}
