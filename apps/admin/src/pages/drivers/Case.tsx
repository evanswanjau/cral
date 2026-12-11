import { useEffect, useId, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Icon, useOnline } from "@cral/ui/v2";
import {
  decideDriver,
  decideDriverDocument,
  driverDocObjectUrl,
  driverPhotoObjectUrl,
  fetchDriverCase,
  type DriverCase,
  type DriverDocKind,
} from "../../lib/drivers-api.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { DRIVER_STATUS_VIEW } from "../../lib/queue-view.js";
import { OFFLINE_ACTION_WORDS, actionsLocked, canConfirm, failureOutcome } from "../../lib/review-view.js";
import {
  docDecisionOff,
  docLineTone,
  docLineWords,
  driverApproveBlockers,
  driverDecisionsOpen,
  driverRateWords,
  licenceWords,
} from "../../lib/review-cases.js";
import { ActionDock, CaseBack, CaseLoadState, DocLineRow, StaleLine, StatusChip } from "../../components/console/review/CaseParts.js";
import { Toast } from "../../components/console/review/Progress.js";
import { ApproveModal } from "../../components/console/review/modals.js";

type Action = "approve" | "request_changes" | "reject";

const GREEN = "var(--cr-verified)";
const AMBER = "var(--cr-pending)";
const SUBMITTED = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Nairobi" });

/**
 * One driver's case: three documents, then a decision (owner's call,
 * 2026-10-18 - docs/plans/drivers.md).
 *
 * Phase 7 O2c: on `@cral/ui/v2` in the vehicle case's idiom (O2a). Not
 * from a canvas or preview screen. Same calls and payloads as v1. Approve
 * now asks first in a confirm sheet (owner's call, O2 plan); Request
 * changes and Reject stay inline. Every action is off offline and while
 * any action is on its way; a failed one shows the API's words only for
 * an explained 4xx, then re-reads the case and the list.
 */
export function Case(): JSX.Element {
  const { driverId } = useParams<{ driverId: string }>();
  const qc = useQueryClient();
  const online = useOnline();
  const key = ["admin", "drivers", driverId];
  const { data: d, error, isError, isFetching, refetch } = useQuery({
    queryKey: key,
    queryFn: () => fetchDriverCase(driverId!),
    enabled: !!driverId,
  });
  usePageTitle(d ? d.full_name : "Driver");
  // The photo (DR2), keyed by its id so a replaced photo is fetched fresh.
  const photoId = d?.photo_id ?? null;
  const { data: photoSrc, isError: photoFailed } = useQuery({
    queryKey: ["admin", "driver-photo", photoId],
    queryFn: () => driverPhotoObjectUrl(driverId!),
    enabled: !!photoId,
    staleTime: Infinity,
  });

  const [form, setForm] = useState<null | "request_changes" | "reject">(null);
  const [note, setNote] = useState("");
  const [approving, setApproving] = useState(false);
  const [rejectingDoc, setRejectingDoc] = useState<DriverDocKind | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; dot: string } | null>(null);
  const noteId = useId();
  // Cancel on the inline note returns focus to the button that opened it,
  // once that button is back in the dock.
  const [focusBack, setFocusBack] = useState<null | "request_changes" | "reject">(null);
  useEffect(() => {
    if (!focusBack || form) return;
    document.getElementById(`${noteId}-${focusBack === "reject" ? "reject" : "changes"}`)?.focus();
    setFocusBack(null);
  }, [focusBack, form, noteId]);

  useEffect(() => {
    setForm(null);
    setNote("");
    setApproving(false);
    setRejectingDoc(null);
    setActionError(null);
  }, [driverId]);

  const flash = (text: string, dot = GREEN) => {
    setToast({ text, dot });
    window.setTimeout(() => setToast(null), 3600);
  };
  const reReadList = () => void qc.invalidateQueries({ queryKey: ["admin", "drivers", "list"] });
  const failed = (e: unknown) => {
    const out = failureOutcome(e, "That didn't go through. Try again.");
    // The approve sheet closes so the alert in the dock is seen; an inline
    // note stays open with its words.
    setApproving(false);
    setActionError(out.words);
    if (out.reRead) {
      void qc.invalidateQueries({ queryKey: key });
      reReadList();
    }
  };
  const onDone = (updated: DriverCase) => {
    qc.setQueryData(key, updated);
    reReadList();
  };

  const docMut = useMutation({
    mutationFn: (v: { kind: DriverDocKind; decision: "accept" | "reject"; note?: string }) =>
      decideDriverDocument(driverId!, v.kind, v.decision, v.note),
    onMutate: () => setActionError(null),
    onSuccess: (u, v) => {
      onDone(u);
      if (v.decision === "reject") {
        setRejectingDoc(null);
        flash("Rejection sent - the merchant has been told.", AMBER);
      } else flash("Document accepted.");
    },
    onError: failed,
  });
  const decideMut = useMutation({
    mutationFn: (v: { action: Action; note?: string }) => decideDriver(driverId!, v.action, v.note),
    onMutate: () => setActionError(null),
    onSuccess: (u, v) => {
      onDone(u);
      setForm(null);
      setNote("");
      setApproving(false);
      flash(
        v.action === "approve"
          ? `${u.full_name} is approved. The merchant has been told.`
          : v.action === "request_changes"
            ? "Changes sent - the merchant has been told."
            : `${u.full_name} rejected. The merchant has been told.`,
        v.action === "approve" ? GREEN : AMBER,
      );
    },
    onError: failed,
  });

  const pending = docMut.isPending || decideMut.isPending;
  const locked = actionsLocked({ online, pending });

  if (!d) {
    return (
      <CaseLoadState
        heading="Driver review"
        backTo="/drivers"
        backLabel="Back to drivers"
        missing="This driver isn't waiting for review, or the link is wrong."
        error={error}
        isError={isError}
        online={online}
        onRetry={() => void refetch()}
      />
    );
  }

  const blockers = driverApproveBlockers(d);
  const canApprove = blockers.length === 0;
  const open = driverDecisionsOpen(d.status);
  const accepted = d.documents.filter((x) => x.state === "ok").length;
  const merchantHref = `/merchants/${d.merchant.id}`;
  const docPending = (kind: DriverDocKind) => (docMut.isPending && docMut.variables?.kind === kind ? docMut.variables.decision : null);

  let notice: JSX.Element | undefined;
  let status: JSX.Element;
  let actions: JSX.Element | undefined;
  if (!open) {
    status = <p className="ops-dock__words">{d.full_name} is approved and can take bookings.</p>;
  } else if (form) {
    const ok = canConfirm({ pending: locked, online, note, noteRequired: true });
    status = <p className="ops-dock__words">{form === "reject" ? "Reject this driver" : "Ask the merchant for a change"}</p>;
    notice = (
      <div>
        <label className="ops-label" htmlFor={noteId}>
          What the merchant reads, quoted as written
        </label>
        <textarea
          id={noteId}
          autoFocus
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Say what needs to change, plainly."
          className="ops-textarea ops-textarea--short"
        />
      </div>
    );
    actions = (
      <>
        <Button
          variant="ghost"
          disabled={decideMut.isPending}
          onClick={() => {
            setFocusBack(form);
            setForm(null);
            setNote("");
          }}
        >
          Cancel
        </Button>
        <Button
          variant={form === "reject" ? "danger" : "primary"}
          disabled={!ok}
          loading={decideMut.isPending}
          onClick={() => decideMut.mutate({ action: form, note: note.trim() })}
        >
          {form === "reject" ? "Reject" : "Send"}
        </Button>
      </>
    );
  } else {
    status = (
      <>
        <p className="ops-dock__words">
          {accepted} of {d.documents.length} documents accepted
        </p>
        <p className="ops-panel__sub">{canApprove ? "Ready to approve." : `Approve needs: ${blockers.join(", ")}.`}</p>
      </>
    );
    actions = (
      <>
        <Button id={`${noteId}-reject`} variant="danger" disabled={locked} onClick={() => setForm("reject")}>
          Reject
        </Button>
        <Button id={`${noteId}-changes`} variant="secondary" disabled={locked} onClick={() => setForm("request_changes")}>
          Request changes
        </Button>
        <Button variant="primary" icon="check" disabled={!canApprove || locked} onClick={() => setApproving(true)}>
          Approve driver
        </Button>
      </>
    );
  }

  return (
    <div className="ops-review">
      <CaseBack to="/drivers" label="Back to drivers" />
      <StaleLine online={online} refreshFailed={isError} fetching={isFetching} onRetry={() => void refetch()} />

      <header className="ops-review__card ops-case-head">
        <div className="ops-case-head__main">
          <div className="ops-case-head__tags">
            <StatusChip view={DRIVER_STATUS_VIEW[d.status]} />
          </div>
          <h1 className="cr-title ops-review__h">{d.full_name}</h1>
          <p className="cr-muted ops-case-head__facts">
            {d.county}, {d.phone}, {driverRateWords(d.rates)}
          </p>
        </div>
        {d.submitted_at && (
          <div className="ops-case-head__side">
            <p className="cr-muted ops-case-head__date">
              Submitted <time dateTime={d.submitted_at}>{SUBMITTED.format(new Date(d.submitted_at))}</time>
            </p>
          </div>
        )}
      </header>

      {!d.merchant.approved && (
        <div className="ops-callout ops-tone--pending ops-review__gap">
          <p className="ops-callout__title">
            <Icon name="alert" size={16} /> The merchant's account isn't approved yet, so this driver can't go live.
          </p>
          <Link to={merchantHref} className="ops-review__link">
            Review the account
          </Link>
        </div>
      )}

      <div className="ops-case-cols">
        <div className="ops-case-cols__work">
          <section className="ops-panel" aria-labelledby="docs-h">
            <div className="ops-panel__head">
              <h2 id="docs-h" className="ops-panel__title">
                Documents
              </h2>
              <p className="ops-panel__sub">
                {accepted} of {d.documents.length} accepted
              </p>
            </div>
            <ul className="ops-doclines">
              {d.documents.map((doc) => (
                <DocLineRow
                  key={doc.kind}
                  label={doc.label}
                  words={docLineWords(doc)}
                  tone={docLineTone(doc.state)}
                  hasFile={!!doc.document_id}
                  onOpenScan={async () => {
                    if (!doc.document_id) return;
                    window.open(await driverDocObjectUrl(d.id, doc.document_id), "_blank");
                  }}
                  {...(doc.from_account
                    ? {}
                    : {
                        decide: {
                          state: doc.state,
                          off: docDecisionOff({ locked, state: doc.state }),
                          pending: docPending(doc.kind),
                          online,
                          rejecting: rejectingDoc === doc.kind,
                          reader: "merchant",
                          onAccept: () => docMut.mutate({ kind: doc.kind, decision: "accept" }),
                          onRejectOpen: () => setRejectingDoc(doc.kind),
                          onRejectCancel: () => setRejectingDoc(null),
                          onRejectSend: (n: string) => docMut.mutate({ kind: doc.kind, decision: "reject", note: n }),
                        },
                      })}
                />
              ))}
            </ul>
            <p className="ops-panel__foot">Check the name and number on each scan match the details on this page.</p>
          </section>

          {/* The photo (DR2): the merchant's own picture of the driver. Not a
              document, nothing to decide, and approval never waits on it. */}
          <section className="ops-panel" aria-labelledby="photo-h">
            <div className="ops-panel__head">
              <h2 id="photo-h" className="ops-panel__title">
                Photo
              </h2>
              <p className="ops-panel__sub">Shown to hirers. Nothing to decide.</p>
            </div>
            <div className="ops-panel__pad">
              {!photoId ? (
                <p className="ops-panel__sub">No photo added. The driver's card shows their first letter instead.</p>
              ) : photoSrc ? (
                <a href={photoSrc} target="_blank" rel="noreferrer" className="ops-photo ops-photo--portrait" title={`Photo of ${d.full_name}, open full size`}>
                  <img src={photoSrc} alt={`Photo of ${d.full_name}`} />
                </a>
              ) : (
                <span className="ops-photo ops-photo--portrait ops-photo--empty">{photoFailed ? "Couldn't load" : online ? "Loading" : "Offline"}</span>
              )}
            </div>
          </section>
        </div>

        <div className="ops-case-cols__side">
          <section className="ops-panel" aria-labelledby="details-h">
            <div className="ops-panel__head">
              <h2 id="details-h" className="ops-panel__title">
                Details
              </h2>
              <p className="ops-panel__sub">Check against the scans</p>
            </div>
            <dl className="ops-kv ops-panel__pad">
              <div>
                <dt>National ID</dt>
                <dd>{d.national_id}</dd>
              </div>
              <div>
                <dt>KRA PIN</dt>
                <dd>{d.kra_pin}</dd>
              </div>
              <div>
                <dt>Licence</dt>
                <dd>{d.licence_number}</dd>
              </div>
              <div>
                <dt>Licence expiry</dt>
                <dd className={d.licence_expired ? "is-red" : undefined}>{licenceWords(d.licence_expiry, d.licence_expired)}</dd>
              </div>
              <div>
                <dt>Merchant</dt>
                <dd>
                  <Link to={merchantHref} className="ops-review__link">
                    {d.merchant.name}
                  </Link>
                </dd>
              </div>
            </dl>
          </section>
        </div>
      </div>

      {!online && <p className="ops-review__offline">{OFFLINE_ACTION_WORDS}</p>}
      <ActionDock alert={actionError} notice={notice} status={status} actions={actions} />

      {approving && (
        <ApproveModal
          title={`Approve ${d.full_name}`}
          sub="The driver can take bookings, and the merchant is told."
          points={[
            `All ${d.documents.length} documents are accepted and the licence is in date (${d.licence_expiry}).`,
            `Offered for hire by ${d.merchant.name} in ${d.county}.`,
          ]}
          cta="Approve driver"
          busy={pending}
          onClose={() => setApproving(false)}
          onConfirm={() => decideMut.mutate({ action: "approve" })}
        />
      )}

      <Toast toast={toast} />
    </div>
  );
}
