import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { Button, EmptyState, ErrorState, Icon, OfflineState, Skeleton, SlowBar, useOnline } from "@cral/ui/v2";
import { useToast } from "../components/portal/Toast.js";
import { ConfirmSheet } from "../components/garage/GarageSheets.js";
import { QuoteForm } from "../components/garage/QuoteForm.js";
import { RequestMast, RequestOutcome, SentQuote } from "../components/garage/RequestParts.js";
import { ApiClientError } from "../lib/api.js";
import { useDeclineRequest, useGarageRequest, useWithdrawQuote } from "../lib/garage-api.js";
import { declineWords, kindWords, refusalWords, requestActions } from "../lib/garage-view.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { useSlow } from "../lib/use-slow.js";
import "../components/vehicles/vehicles.css";

/**
 * One quote request on v2 (Phase 7 M6b): what was asked, the quote out
 * (the API's lines, total and take-home in shillings, never a rate), the
 * quote form, withdraw and "we can't" behind a sheet. A parts request
 * (PT1) is the same page in a dealer's words. Same calls and payloads as
 * before. Not from a canvas file: v2 tokens.
 */
export function GarageRequestDetail(): JSX.Element {
  const { requestId } = useParams();
  const flash = useToast();
  const online = useOnline();
  const qc = useQueryClient();
  const q = useGarageRequest(requestId);
  const r = q.data;
  const loading = !r && q.fetchStatus === "fetching";
  const slow = useSlow(loading);
  usePageTitle(r?.car ? `${r.car.make} ${r.car.model} request` : "Quote request");

  const withdraw = useWithdrawQuote(requestId ?? "");
  const decline = useDeclineRequest(requestId ?? "");
  const [editing, setEditing] = useState(false);
  const [sheet, setSheet] = useState<null | "withdraw" | "decline">(null);
  const [sheetError, setSheetError] = useState<string | null>(null);
  // Another request on the same route: nothing of the last one's carries over.
  const [shownId, setShownId] = useState(requestId);
  if (shownId !== requestId) {
    setShownId(requestId);
    setEditing(false);
    setSheet(null);
    setSheetError(null);
  }

  /** After a failed move: a lost response may have landed, so read the request again. */
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["garage-requests"] });
    void qc.invalidateQueries({ queryKey: ["garage-request", requestId] });
  };

  const back = (
    <Link to="/garage/requests" className="m-vh__back">
      <Icon name="chevron-left" size={18} /> All quote requests
    </Link>
  );

  const notFound = !requestId || (q.error instanceof ApiClientError && q.error.status === 404);
  if (!r || notFound) {
    let state: JSX.Element;
    if (notFound) {
      // The API's 404 `request_not_found`, in words for a garage or a parts shop.
      state = <EmptyState title="Request not found">That request wasn't sent to your premises.</EmptyState>;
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

  const kw = kindWords(r.kind);
  const a = requestActions(r);
  const showForm = a.open && (editing || a.formFirst);
  const openSheet = (s: "withdraw" | "decline") => {
    setSheetError(null);
    setSheet(s);
  };
  const sheetFail = (err: unknown) => {
    setSheetError(refusalWords(err, r.kind, "Something went wrong. Try again."));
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
      <RequestMast r={r} />
      <RequestOutcome r={r} />
      {!(showForm && editing) && <SentQuote r={r} online={online} onChange={() => setEditing(true)} onWithdraw={() => openSheet("withdraw")} />}
      {showForm && (
        <QuoteForm
          key={`${r.id}:${r.my_quote?.sent_at ?? "new"}`}
          r={r}
          online={online}
          onSent={(message) => {
            setEditing(false);
            flash(message, "#57D69E");
          }}
          onCancel={editing ? () => setEditing(false) : undefined}
          onFailed={refresh}
        />
      )}
      {a.decline && (
        <div>
          <Button variant="ghost" size="sm" className="m-vh-mast__delete" disabled={!online} onClick={() => openSheet("decline")}>
            {kw.cant}
          </Button>
        </div>
      )}

      {sheet === "withdraw" && (
        <ConfirmSheet
          title="Withdraw your quote?"
          description="The customer can't accept it any more. You can send a new one while the request is open."
          confirm="Withdraw quote"
          pending={withdraw.isPending}
          error={sheetError}
          onClose={() => setSheet(null)}
          onConfirm={() =>
            withdraw.mutate(undefined, {
              onSuccess: () => {
                setSheet(null);
                setEditing(false);
                flash("Quote withdrawn.", "#8C97A8");
              },
              onError: sheetFail,
            })
          }
        />
      )}
      {sheet === "decline" && (
        <ConfirmSheet
          title="Say no to this request?"
          description={declineWords(r)}
          confirm={kw.cant}
          danger
          pending={decline.isPending}
          error={sheetError}
          onClose={() => setSheet(null)}
          onConfirm={() =>
            decline.mutate(undefined, {
              onSuccess: () => {
                setSheet(null);
                setEditing(false);
                flash(kw.declinedToast, "#8C97A8");
              },
              onError: sheetFail,
            })
          }
        />
      )}
    </div>
  );
}
