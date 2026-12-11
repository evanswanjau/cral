import { useEffect, useId, useState } from "react";
import { useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Field, useOnline } from "@cral/ui/v2";
import {
  completeServiceRequest,
  declineServiceRequest,
  fetchServiceRequestCase,
  quoteServiceRequest,
  type ServiceRequestCase,
} from "../../lib/services-api.js";
import { INBOX_QUERY_KEY } from "../../lib/inbox-api.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { OFFLINE_ACTION_WORDS, actionsLocked, failureOutcome } from "../../lib/review-view.js";
import {
  SERVICE_COMPLETE_POINTS,
  SERVICE_QUOTE_FOOT,
  SERVICE_STATUS_VIEW,
  SERVICE_STATUS_WORDS,
  serviceActions,
  serviceHasQuote,
  serviceQuoteBody,
  serviceQuoteRows,
  serviceQuoteSheetPoints,
  serviceRequestRows,
  serviceTitle,
  type ServiceQuoteBody,
} from "../../lib/orders-view.js";
import { ActionDock, CaseBack, CaseLoadState, StaleLine, StatusChip } from "../../components/console/review/CaseParts.js";
import { FactSection } from "../../components/console/review/OrderParts.js";
import { ApproveModal, NoteModal } from "../../components/console/review/modals.js";
import { Toast } from "../../components/console/review/Progress.js";
import { useListFeedback } from "../../components/console/review/useListFeedback.js";

type Modal = null | "quote" | "decline" | "complete";

const GREEN = "var(--cr-verified)";
const AMBER = "var(--cr-pending)";

/**
 * One towing request (Ops). Quote it (a figure or "subject to discussion"),
 * decline it with a reason the renter reads, or mark an accepted one done.
 *
 * Phase 7 O3a2: on v2 in the review cases' idiom, not from a canvas or
 * preview screen. Same calls, bodies and query key as v1
 * (`["admin", "service-requests", id]`; the quote body from
 * `serviceQuoteBody`, byte for byte v1's), no `Idempotency-Key` (no money
 * moves; the route says why). New, client only: the quote, the decline and
 * the complete each ask first in a sheet; the quote sheet shows the cents
 * actually sent. Every action is off offline and while any one is on its
 * way. A failure closes the sheet, keeps what was typed, shows the API's
 * words only for an explained 4xx in the dock's one alert, and re-reads
 * the case, the list and the Inbox. Money is the API's own quote, never a
 * computed fare; towing has no payment rail, so nothing says paid.
 */
export function Case(): JSX.Element {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const online = useOnline();
  const key = ["admin", "service-requests", id];
  const {
    data: c,
    error,
    isError,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: key,
    queryFn: () => fetchServiceRequestCase(id!),
    enabled: !!id,
  });

  usePageTitle(c ? serviceTitle(c) : "Service request");

  const [distanceKm, setDistanceKm] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [modal, setModal] = useState<Modal>(null);
  // The body checked when the quote sheet opened: exactly what is sent.
  const [quoteBody, setQuoteBody] = useState<ServiceQuoteBody | null>(null);
  // The decline reason, kept here so a failure that closes the sheet loses nothing.
  const [declineDraft, setDeclineDraft] = useState<string | undefined>(undefined);
  const [actionError, setActionError] = useState<string | null>(null);
  const { toast, flash, headingRef, focusHeading } = useListFeedback(actionError);
  const noteId = useId();

  useEffect(() => {
    setModal(null);
    setActionError(null);
    setQuoteBody(null);
    setDeclineDraft(undefined);
    setDistanceKm("");
    setAmount("");
    setNote("");
  }, [id]);

  // The list and the Inbox's services count both change with any decision.
  const reReadAround = () => {
    void qc.invalidateQueries({ queryKey: ["admin", "service-requests", "list"] });
    void qc.invalidateQueries({ queryKey: INBOX_QUERY_KEY });
  };
  const failed = (e: unknown) => {
    const out = failureOutcome(e, "That didn't go through. Try again.");
    // Close any sheet, so the alert in the dock is seen; typed words stay.
    setModal(null);
    setActionError(out.words);
    if (out.reRead) {
      void qc.invalidateQueries({ queryKey: key });
      reReadAround();
    }
  };
  const done = (updated: ServiceRequestCase) => {
    // The answer's own id, not the route's: the cache entry is the case the API returned.
    qc.setQueryData(["admin", "service-requests", updated.id], updated);
    reReadAround();
    setModal(null);
    // The sheet's opener may be gone (a closed request has no actions): focus goes to the heading.
    focusHeading();
  };

  const quoteMut = useMutation({
    mutationFn: (body: ServiceQuoteBody) => quoteServiceRequest(id!, body),
    onMutate: () => setActionError(null),
    onSuccess: (updated) => {
      done(updated);
      setQuoteBody(null);
      setDistanceKm("");
      setAmount("");
      setNote("");
      // The API swallows a failed email, so the toast says only what is certain.
      flash("Quote sent.", GREEN);
    },
    onError: failed,
  });

  const declineMut = useMutation({
    mutationFn: (reason: string) => declineServiceRequest(id!, reason),
    onMutate: () => setActionError(null),
    onSuccess: (updated) => {
      done(updated);
      setDeclineDraft(undefined);
      flash("Request declined.", AMBER);
    },
    onError: failed,
  });

  const completeMut = useMutation({
    mutationFn: () => completeServiceRequest(id!),
    onMutate: () => setActionError(null),
    onSuccess: (updated) => {
      done(updated);
      flash("Marked complete.", GREEN);
    },
    onError: failed,
  });

  const pending = quoteMut.isPending || declineMut.isPending || completeMut.isPending;
  const locked = actionsLocked({ online, pending });

  if (!c) {
    return (
      <CaseLoadState
        heading="Service request"
        backTo="/services"
        backLabel="Back to services"
        missingTitle="That isn't on file"
        missing="No towing request has this link. It may have been mistyped."
        error={error}
        isError={isError}
        online={online}
        onRetry={() => void refetch()}
      />
    );
  }

  const acts = serviceActions(c.status);
  const requested = c.status === "requested";
  // v1's input check runs before the sheet opens; its message goes to the one alert.
  const openQuote = () => {
    const out = serviceQuoteBody({ distanceKm, amount, note });
    if (!out.ok) {
      setActionError(out.words);
      return;
    }
    setActionError(null);
    setQuoteBody(out.body);
    setModal("quote");
  };

  const actions =
    acts.decline || acts.complete ? (
      <>
        {acts.decline && (
          <Button variant="danger" disabled={locked} onClick={() => setModal("decline")}>
            Decline
          </Button>
        )}
        {acts.complete && (
          <Button variant="primary" icon="check" disabled={locked} onClick={() => setModal("complete")}>
            Mark complete
          </Button>
        )}
      </>
    ) : undefined;

  return (
    <div className="ops-review">
      <CaseBack to="/services" label="Back to services" />
      <StaleLine online={online} refreshFailed={isError} fetching={isFetching} onRetry={() => void refetch()} />

      <header className="ops-review__card ops-case-head">
        <div className="ops-case-head__main">
          <div className="ops-case-head__tags">
            <StatusChip view={SERVICE_STATUS_VIEW[c.status]} />
          </div>
          <h1 ref={headingRef} tabIndex={-1} className="cr-title ops-review__h">
            {serviceTitle(c)}
          </h1>
          <p className="cr-muted ops-case-head__facts">{SERVICE_STATUS_WORDS[c.status]}</p>
        </div>
      </header>

      <div className="ops-case-cols">
        <div className="ops-case-cols__work">
          <FactSection id="request" title="The request" rows={serviceRequestRows(c)} />

          {acts.quote && (
            <section className="ops-panel" aria-labelledby="quote-form-h">
              <div className="ops-panel__head">
                <h2 id="quote-form-h" className="ops-panel__title">
                  {requested ? "Send a quote" : "Revise the quote"}
                </h2>
              </div>
              <div className="ops-panel__pad">
                <div className="ops-quote__fields">
                  <Field
                    label="Distance (km)"
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="e.g. 40"
                    value={distanceKm}
                    disabled={pending}
                    onChange={(e) => setDistanceKm(e.target.value)}
                  />
                  <Field
                    label="Amount (KES)"
                    hint={'Leave blank for "subject to discussion".'}
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="e.g. 5000"
                    value={amount}
                    disabled={pending}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                </div>
                <div>
                  <label className="ops-label" htmlFor={noteId}>
                    Note to the renter (optional)
                  </label>
                  <textarea
                    id={noteId}
                    className="ops-textarea ops-textarea--short"
                    value={note}
                    maxLength={1000}
                    disabled={pending}
                    onChange={(e) => setNote(e.target.value)}
                  />
                </div>
                <div className="ops-quote__acts">
                  <Button variant="primary" disabled={locked} onClick={openQuote}>
                    {requested ? "Send quote" : "Update quote"}
                  </Button>
                </div>
              </div>
            </section>
          )}
        </div>

        {serviceHasQuote(c) && (
          <div className="ops-case-cols__side">
            <FactSection id="quote" title="Quote" rows={serviceQuoteRows(c)} foot={SERVICE_QUOTE_FOOT} />
          </div>
        )}
      </div>

      {!online && <p className="ops-review__offline">{OFFLINE_ACTION_WORDS}</p>}
      <ActionDock alert={actionError} status={<p className="ops-dock__words">{SERVICE_STATUS_WORDS[c.status]}</p>} actions={actions} />

      {modal === "quote" && quoteBody && acts.quote && (
        <ApproveModal
          title={requested ? "Send this quote" : "Update the quote"}
          sub={quoteBody.amount_cents !== null ? "Check the figure: it is what the renter is sent." : undefined}
          points={serviceQuoteSheetPoints(quoteBody)}
          cta={requested ? "Send quote" : "Update quote"}
          busy={pending}
          onClose={() => setModal(null)}
          onConfirm={() => quoteMut.mutate(quoteBody)}
        />
      )}
      {modal === "decline" && acts.decline && (
        <NoteModal
          title={`Decline: ${serviceTitle(c)}`}
          sub="The request closes for good. The renter is emailed your reason, word for word."
          label="Why - the renter reads this word for word"
          cta="Send decline"
          maxLength={1000}
          busy={pending}
          initialNote={declineDraft}
          onNoteChange={setDeclineDraft}
          onConfirm={(reason) => declineMut.mutate(reason)}
          onClose={() => setModal(null)}
        />
      )}
      {modal === "complete" && acts.complete && (
        <ApproveModal
          title="Mark this tow complete"
          sub="Only once the tow is done. The request closes."
          points={SERVICE_COMPLETE_POINTS}
          cta="Mark complete"
          busy={pending}
          onClose={() => setModal(null)}
          onConfirm={() => completeMut.mutate()}
        />
      )}

      <Toast toast={toast} />
    </div>
  );
}
