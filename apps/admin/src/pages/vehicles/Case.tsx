import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  EmptyState,
  ErrorState,
  Icon,
  OfflineState,
  Plate,
  Skeleton,
  StatusBadge,
  formatKes,
  useOnline,
} from "@cral/ui/v2";
import {
  assignCase,
  decideDocument,
  decideListing,
  documentObjectUrl,
  fetchCase,
  setChecklistItem,
  type CheckResult,
  type DocDecision,
  type ReviewCase,
} from "../../lib/vehicles-api.js";
import { ApiClientError } from "../../lib/api.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import {
  OFFLINE_ACTION_WORDS,
  actionsLocked,
  caseBadge,
  caseOpen,
  docStateWords,
  failureOutcome,
  photoLine,
  staleLine,
  vehicleDock,
  waitingLine,
} from "../../lib/review-view.js";
import { entityWord, REASON_TEMPLATES } from "../../components/console/status.js";
import { ActivityPanel } from "../../components/console/review/Activity.js";
import { ReviewSection } from "../../components/console/review/ReviewSection.js";
import { DecisionDock, NextStep, ProgressStrip, Toast } from "../../components/console/review/Progress.js";
import { ApproveModal, ReasonModal, ScanViewer, UploadRequestModal } from "../../components/console/review/modals.js";
import { scrollToSection, sectionOpen, type SectionModel } from "../../components/console/review/model.js";

type Modal =
  | { kind: "approve" }
  | { kind: "changes" }
  | { kind: "reject" }
  | { kind: "upload"; key: string }
  | { kind: "scan"; key: string }
  | null;

type ListingAction = "approve" | "request_changes" | "reject";

const GREEN = "var(--cr-verified)";
const AMBER = "var(--cr-pending)";
const BLUE = "var(--cr-review)";
const GREY = "var(--cr-n500)";

const SUBMITTED = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Nairobi" });
const SINCE = new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric", timeZone: "Africa/Nairobi" });

/**
 * The vehicle review case, checklist-first (owner's call, 2026-09-25):
 * work every document's checklist - each one accepts itself when every
 * line passes - and only then do Approve / Request changes / Reject
 * appear, in the dock at the foot of the screen. The business is a
 * separate gate; the dock sends the reviewer to the merchant file when it
 * isn't verified yet, and the file sends them back.
 *
 * Phase 7 O2a: on `@cral/ui/v2` and the v2 review kit. Not from a canvas
 * or preview screen (approach B; the preview has no review screen, and
 * the review UI already departs from `Cruz Admin Vehicles.dc.html`). Same
 * calls and payloads as v1. Every action is off offline and while any
 * action is on its way; a failed one shows the API's words only for an
 * explained 4xx, then re-reads the case and the queue.
 */
export function Case(): JSX.Element {
  const { vehicleId } = useParams<{ vehicleId: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const online = useOnline();
  const [modal, setModal] = useState<Modal>(null);
  const [toast, setToast] = useState<{ text: string; dot: string } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [justDecided, setJustDecided] = useState<ListingAction | null>(null);
  const [redeciding, setRedeciding] = useState(false);

  useEffect(() => {
    setJustDecided(null);
    setRedeciding(false);
    setModal(null);
    setActionError(null);
  }, [vehicleId]);

  const caseKey = ["admin", "vehicles", "case", vehicleId];
  const { data: c, error, isError, isFetching, refetch } = useQuery({
    queryKey: caseKey,
    queryFn: () => fetchCase(vehicleId!),
    enabled: !!vehicleId,
  });
  usePageTitle(c ? c.registration : "Vehicle review");

  const flash = (text: string, dot = GREEN) => {
    setToast({ text, dot });
    window.setTimeout(() => setToast(null), 3600);
  };
  const failed = (e: unknown, fallback = "That didn't work. Try again.") => {
    const out = failureOutcome(e, fallback);
    // Close any sheet or the scan viewer, so the alert in the dock is seen.
    setModal(null);
    setActionError(out.words);
    if (out.reRead) {
      void qc.invalidateQueries({ queryKey: caseKey });
      void qc.invalidateQueries({ queryKey: ["admin", "vehicles", "queue"] });
    }
  };
  const onCase = (next: ReviewCase) => {
    qc.setQueryData(caseKey, next);
    void qc.invalidateQueries({ queryKey: ["admin", "vehicles", "queue"] });
  };

  const assign = useMutation({
    mutationFn: () => assignCase(vehicleId!),
    onMutate: () => setActionError(null),
    onSuccess: (next) => {
      onCase(next);
      flash(`${next.registration} is in your queue.`, BLUE);
    },
    onError: (e) => failed(e, "That didn't assign. Try again."),
  });
  const docDecision = useMutation({
    mutationFn: (v: { kind: string; decision: DocDecision; note?: string }) =>
      decideDocument(vehicleId!, v.kind, v.decision, v.note),
    onMutate: () => setActionError(null),
    onSuccess: (next, v) => {
      onCase(next);
      setModal(null);
      if (v.decision === "accept") flash("Document accepted.");
      else if (v.decision === "reject") flash("New upload requested - the merchant has been told.", AMBER);
      else if (v.decision === "reset") flash("Decision undone. Work the checklist again.", GREY);
    },
    onError: (e) => failed(e),
  });
  const checklistMut = useMutation({
    mutationFn: (v: { itemId: string; result: CheckResult; note?: string }) =>
      setChecklistItem(vehicleId!, v.itemId, v.result, v.note),
    onMutate: () => setActionError(null),
    onSuccess: onCase,
    onError: (e) => failed(e, "That didn't save. Try again."),
  });
  const listingDecision = useMutation({
    mutationFn: (v: { action: ListingAction; note?: string }) => decideListing(vehicleId!, v.action, v.note),
    onMutate: () => setActionError(null),
    onSuccess: (next, v) => {
      onCase(next);
      setModal(null);
      setRedeciding(false);
      setJustDecided(v.action);
      const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
    },
    onError: (e) => failed(e),
  });

  const pending = assign.isPending || docDecision.isPending || listingDecision.isPending || checklistMut.isPending;
  // Everything locks on anything in flight, checklist answers included
  // (O2c review): two answers in flight could land out of order, and the
  // later response would overwrite the newer case. `savingItemId` still
  // marks the row being saved.
  const locked = actionsLocked({ online, pending });
  const answersLocked = locked;
  const back = (
    <Link to="/vehicles" className="ops-review__back">
      <Icon name="chevron-left" size={18} />
      Back to vehicle review
    </Link>
  );

  if (!c) {
    const notFound = error instanceof ApiClientError && error.status === 404;
    let body: JSX.Element;
    if (notFound) {
      body = (
        <div className="ops-review__card">
          <EmptyState title="That isn't in the queue" action={
              <Link to="/vehicles" className="ops-review__link">
                Back to vehicle review
              </Link>
            }>
            This vehicle isn't waiting for review, or the link is wrong.
          </EmptyState>
        </div>
      );
    } else if (!online) body = <OfflineState onRetry={() => void refetch()} />;
    else if (isError) body = <ErrorState title="Couldn't load that case" onRetry={() => void refetch()} />;
    else
      body = (
        <div className="ops-review__skel" role="status" aria-busy="true" aria-label="Loading the case">
          <Skeleton h={140} r={12} />
          <Skeleton h={220} r={12} />
          <Skeleton h={220} r={12} />
        </div>
      );
    return (
      <div className="ops-review">
        {back}
        <h1 className="cr-visually-hidden">Vehicle review</h1>
        {body}
      </div>
    );
  }

  const sections: SectionModel[] = [
    ...c.documents.map((d) => ({
      key: d.kind,
      label: d.label,
      doc: {
        state: d.state,
        document_id: d.document_id,
        review_note: d.review_note,
        original_name: d.original_name,
        expires_at: d.expires_at,
        uploaded_by_agent: d.uploaded_by_agent ?? null,
      },
      checklist: d.checklist,
    })),
    {
      key: "photos",
      label: "Photos",
      hint: photoLine(c.photos.length, "vehicle"),
      doc: null,
      checklist: c.photos_checklist,
    },
  ];
  const sectionByKey = (key: string) => sections.find((s) => s.key === key)!;
  const savingItemId = checklistMut.isPending ? (checklistMut.variables?.itemId ?? null) : null;
  const setCheck = (itemId: string, result: CheckResult, note?: string) =>
    checklistMut.mutate({ itemId, result, ...(note ? { note } : {}) });

  /** When a section finishes: say what happened and move to the next open one. */
  const onSectionComplete = (key: string) => {
    const s = sectionByKey(key);
    const idx = sections.findIndex((x) => x.key === key);
    const next = [...sections.slice(idx + 1), ...sections.slice(0, idx)].find(sectionOpen);
    flash(
      s.checklist.flagged
        ? `${s.label}: ${s.checklist.flagged} flagged - it'll go in the request-changes note.`
        : s.doc
          ? `${s.label} accepted - checklist complete.`
          : `${s.label} checked.`,
      s.checklist.flagged ? AMBER : GREEN,
    );
    if (next) window.setTimeout(() => scrollToSection(next.key), 250);
  };

  const badge = caseBadge(c);
  // A company has a "business"; an individual renting out their own car has an "account".
  const entity = entityWord(c.merchant.owner_type);
  const Entity = entity === "business" ? "Business" : "Account";
  const age = waitingLine(c.waiting_hours, c.sla_days);
  const decided = (c.status === "live" || c.status === "rejected" || c.status === "action") && !redeciding;
  const merchantFileHref = `/merchants/${c.merchant.id}?from=${c.id}`;
  const b = c.approve_blockers;
  const stale = staleLine({ online, refreshFailed: isError });
  const rate = c.daily_rate ? formatKes(c.daily_rate.amount) : "Not set";

  // --- the dock -------------------------------------------------------
  const dock = vehicleDock(c);
  // When approve isn't on offer, sending changes is the main way forward.
  const changesBtn = (
    <Button
      variant={dock === "flagged" || dock === "documents" ? "primary" : "secondary"}
      disabled={locked}
      onClick={() => setModal({ kind: "changes" })}
    >
      Request changes
    </Button>
  );
  const rejectBtn = (
    <Button variant="danger" disabled={locked} onClick={() => setModal({ kind: "reject" })}>
      Reject
    </Button>
  );
  let notice: JSX.Element | undefined;
  let actions: JSX.Element;
  if (dock === "approve") {
    actions = (
      <>
        {rejectBtn}
        {changesBtn}
        <Button variant="primary" icon="check" disabled={locked} onClick={() => setModal({ kind: "approve" })}>
          Approve and publish
        </Button>
      </>
    );
  } else if (dock === "flagged") {
    notice = (
      <p>
        <strong>
          {b.flagged} flagged check{b.flagged === 1 ? "" : "s"}.
        </strong>{" "}
        A flagged listing can't go live - send the merchant what to fix. The note is already written from your flags.
      </p>
    );
    actions = (
      <>
        {rejectBtn}
        {changesBtn}
      </>
    );
  } else if (dock === "merchant") {
    notice = (
      <p>
        <strong>The car checks out, but {c.merchant.name} isn't verified yet.</strong> A car can only go live once the
        merchant's {entity} is approved - review it, and you'll be brought back here to publish.
      </p>
    );
    actions = (
      <>
        {rejectBtn}
        {changesBtn}
        <Button variant="primary" trailingIcon="arrow-right" onClick={() => navigate(merchantFileHref)}>
          Review the {entity}
        </Button>
      </>
    );
  } else {
    notice = (
      <p>
        <strong>
          {b.documents} document{b.documents === 1 ? " isn't" : "s aren't"} accepted.
        </strong>{" "}
        A document that's missing, sent back or about to expire has to be replaced before this can go live.
      </p>
    );
    actions = (
      <>
        {rejectBtn}
        {changesBtn}
      </>
    );
  }

  const outcome = decided ? (
    <div>
      <p className="ops-dock__words">
        {c.status === "live"
          ? `${c.registration} is live.`
          : c.status === "rejected"
            ? `${c.registration} was rejected.`
            : `Changes sent - waiting on ${c.merchant.name}.`}
      </p>
      <p className="ops-panel__sub">
        {c.status === "action" ? "The case comes back to the queue when they resubmit." : "The merchant has been told."}
      </p>
    </div>
  ) : undefined;
  const outcomeActions = (
    <>
      <Button variant="secondary" disabled={locked} onClick={() => setRedeciding(true)}>
        Change decision
      </Button>
      {c.next_case && (
        <Button variant="primary" trailingIcon="arrow-right" onClick={() => navigate(`/vehicles/${c.next_case!.id}`)}>
          Next case: {c.next_case.registration}
        </Button>
      )}
    </>
  );

  const scanSection = modal?.kind === "scan" ? sectionByKey(modal.key) : null;
  const docSections = sections.filter((s) => s.doc);
  const scanNext = scanSection ? docSections[docSections.findIndex((s) => s.key === scanSection.key) + 1] : undefined;

  const facts = (
    c.type === "truck" || c.type === "machinery" ? [c.type, c.year] : [c.type, c.year, c.transmission, `${c.seats} seats`]
  ).concat([c.county ?? "No county", ...(c.pickup_address ? [c.pickup_address] : [])]);

  const declared: [string, string][] = [
    [c.registration_kind === "serial" ? "Serial number (no plate)" : "Registration", c.registration],
    ["Make and model", c.title],
    ["Type", c.type],
    ...(c.type === "truck"
      ? ([
          ["Truck type", humaniseSlug(c.truck_type) || "-"],
          ["Carries up to", c.payload_kg ? `${c.payload_kg / 1000} t` : "-"],
        ] as [string, string][])
      : []),
    ...(c.type === "machinery" ? ([["Machine type", humaniseSlug(c.machine_type) || "-"]] as [string, string][]) : []),
    ["Year", c.year],
    // Seats mean nothing on a truck or a machine (H1 asks them for cars and vans only).
    ...(c.type === "truck" || c.type === "machinery" ? [] : ([["Seats", String(c.seats)]] as [string, string][])),
    ["Transmission", c.transmission],
    ["Fuel", c.fuel],
    ["Colour", c.colour ?? "-"],
    ["Driver", c.chauffeured ? "Included" : "Self-drive"],
    ["Based in", c.county ?? "-"],
  ];

  return (
    <div className="ops-review">
      {back}

      {stale && (
        <p className="ops-review__stale">
          <span>{stale}</span>
          {online && (
            <Button variant="secondary" size="md" icon="refresh" onClick={() => void refetch()} disabled={isFetching}>
              Try again
            </Button>
          )}
        </p>
      )}

      {justDecided && (
        <NextStep
          tone={justDecided === "approve" ? "green" : "amber"}
          title={
            justDecided === "approve"
              ? `${c.registration} is live. The merchant has been told.`
              : justDecided === "request_changes"
                ? `Changes sent to ${c.merchant.name}.`
                : `${c.registration} rejected and closed.`
          }
          body={
            c.merchant_next_case
              ? `${c.merchant.name} has another car waiting: ${c.merchant_next_case.registration}.`
              : c.next_case
                ? "On to the next one in the queue."
                : "The queue is clear."
          }
          actions={
            <>
              {c.merchant_next_case && (
                <Button variant="secondary" onClick={() => navigate(`/vehicles/${c.merchant_next_case!.id}`)}>
                  Review {c.merchant_next_case.registration}
                </Button>
              )}
              {c.next_case ? (
                <Button variant="primary" trailingIcon="arrow-right" onClick={() => navigate(`/vehicles/${c.next_case!.id}`)}>
                  Next in queue: {c.next_case.registration}
                </Button>
              ) : (
                <Button variant="primary" onClick={() => navigate("/vehicles")}>
                  Back to the queue
                </Button>
              )}
            </>
          }
        />
      )}

      <header className="ops-review__card ops-case-head">
        <div className="ops-case-head__main">
          <div className="ops-case-head__tags">
            <span className="ops-reg">{c.registration}</span>
            <StatusBadge tone={badge.tone} label={badge.label} />
            {/* Waiting time only means something while the case is open. */}
            {caseOpen(c.status) && <span className={`ops-age ops-age--${age.state}`}>{age.words}</span>}
          </div>
          <h1 className="cr-title ops-review__h">{c.title}</h1>
          <p className="cr-muted ops-case-head__facts">{facts.join(", ")}</p>
        </div>
        <div className="ops-case-head__side">
          <div className="ops-case-head__ref">
            <span className="cr-overline">Listing ref</span>
            {c.listing_ref ? <Plate value={c.listing_ref} kind="Listing" /> : <span className="cr-muted">Given on approval</span>}
          </div>
          <p className="cr-muted ops-case-head__date">
            Submitted <time dateTime={c.submitted_at}>{SUBMITTED.format(new Date(c.submitted_at))}</time>
          </p>
          {c.assigned_to_me ? (
            <span className="ops-case-head__mine">
              <Icon name="check" size={16} /> Assigned to you
            </span>
          ) : (
            <Button variant="secondary" size="sm" disabled={locked} loading={assign.isPending} onClick={() => assign.mutate()}>
              Assign to me
            </Button>
          )}
        </div>
        <ProgressStrip sections={sections} />
      </header>

      <div className="ops-case-cols">
        <div className="ops-case-cols__work">
          {sections.map((s) =>
            s.doc ? (
              <ReviewSection
                key={s.key}
                section={s}
                savingItemId={savingItemId}
                docBusy={docDecision.isPending}
                locked={locked}
                answersLocked={answersLocked}
                onSetCheck={setCheck}
                onOpenScan={() => setModal({ kind: "scan", key: s.key })}
                onRequestUpload={() => setModal({ kind: "upload", key: s.key })}
                onUndo={() => docDecision.mutate({ kind: s.key, decision: "reset" })}
                onAccept={() => docDecision.mutate({ kind: s.key, decision: "accept" })}
                onComplete={() => onSectionComplete(s.key)}
              />
            ) : (
              <ReviewSection
                key={s.key}
                section={s}
                savingItemId={savingItemId}
                locked={locked}
                answersLocked={answersLocked}
                onSetCheck={setCheck}
                onComplete={() => onSectionComplete(s.key)}
              >
                <div className="ops-photos">
                  {c.photos.length === 0 && <p className="ops-panel__sub">No photos on file.</p>}
                  {c.photos.map((p) => (
                    <PhotoTile key={p.document_id} vehicleId={c.id} documentId={p.document_id} label={p.original_name} />
                  ))}
                </div>
              </ReviewSection>
            ),
          )}

          <section className="ops-panel" aria-labelledby="declared-h">
            <div className="ops-panel__head">
              <h2 id="declared-h" className="ops-panel__title">
                Declared details
              </h2>
              <p className="ops-panel__sub">Check against the logbook scan</p>
            </div>
            <dl className="ops-facts">
              {declared.map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>

        <div className="ops-case-cols__side">
          <section className="ops-panel" aria-labelledby="merchant-h">
            <div className="ops-panel__head">
              <h2 id="merchant-h" className="ops-panel__title">
                The merchant
              </h2>
              <Link to={merchantFileHref} className="ops-review__link">
                Open file
              </Link>
            </div>
            <div className="ops-panel__pad">
              <div className="ops-who">
                <span className="ops-avatar" aria-hidden="true">
                  {c.merchant.initials}
                </span>
                <div>
                  <p className="ops-who__name">{c.merchant.name}</p>
                  <p className="ops-panel__sub">{c.merchant.contact_phone ?? "No phone on file"}</p>
                </div>
              </div>
              {/* From `merchant_approved` only - never a badge nothing backs. */}
              <div className={c.merchant_approved ? "ops-callout ops-tone--verified" : "ops-callout ops-tone--pending"}>
                <p className="ops-callout__title">
                  <Icon name={c.merchant_approved ? "check" : "alert"} size={16} />
                  {c.merchant_approved ? `${Entity} verified` : `${Entity} not verified yet`}
                </p>
                {c.account_documents.length > 0 && (
                  <dl className="ops-kv ops-kv--tight">
                    {c.account_documents.map((d) => (
                      <div key={d.kind}>
                        <dt>{d.label}</dt>
                        <dd>{docStateWords(d.state, d.verified_with_account)}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </div>
              <dl className="ops-kv">
                <div>
                  <dt>Merchant since</dt>
                  <dd>{SINCE.format(new Date(c.merchant.member_since))}</dd>
                </div>
                <div>
                  <dt>Live vehicles</dt>
                  <dd>{c.merchant.live_vehicles}</dd>
                </div>
                <div>
                  <dt>Past rejections</dt>
                  <dd className={c.merchant.prior_rejections ? "is-amber" : undefined}>{c.merchant.prior_rejections}</dd>
                </div>
              </dl>
            </div>
            {c.reviewer_note && <p className="ops-panel__note">Note on file: {c.reviewer_note}</p>}
          </section>

          <section className="ops-panel" aria-labelledby="listing-h">
            <div className="ops-panel__head">
              <h2 id="listing-h" className="ops-panel__title">
                What the listing will say
              </h2>
            </div>
            <dl className="ops-kv ops-panel__pad">
              <div>
                <dt>Daily rate</dt>
                <dd className="cr-money">{rate}</dd>
              </div>
              <div>
                <dt>Minimum hire</dt>
                <dd>
                  {c.minimum_hire_days} {c.minimum_hire_days === 1 ? "day" : "days"}
                </dd>
              </div>
              <div>
                <dt>Driver</dt>
                <dd>{c.chauffeured ? "Included" : "Self-drive"}</dd>
              </div>
            </dl>
            <p className="ops-panel__foot">Rates are the merchant's to set. Flag only what breaks the rules.</p>
          </section>

          <ActivityPanel events={c.events} />
        </div>
      </div>

      {!online && <p className="ops-review__offline">{OFFLINE_ACTION_WORDS}</p>}
      <DecisionDock
        sections={sections}
        canDecide={c.can_decide}
        notice={decided ? undefined : notice}
        actions={decided ? outcomeActions : actions}
        outcome={outcome}
        alert={
          actionError ? (
            <p>
              <Icon name="alert" size={16} /> {actionError}
            </p>
          ) : null
        }
      />

      {modal?.kind === "approve" && (
        <ApproveModal
          title={`Publish ${c.registration}`}
          sub="The listing goes live in search and the merchant is told by SMS."
          points={[
            `Every check on every document passed, and the merchant's ${entity} is verified.`,
            c.daily_rate
              ? `Goes live at ${rate} a day in ${c.county ?? "search"}.`
              : `Goes live in ${c.county ?? "search"}.`,
          ]}
          cta="Publish listing"
          withNote
          busy={pending}
          onClose={() => setModal(null)}
          onConfirm={(note) => listingDecision.mutate({ action: "approve", ...(note ? { note } : {}) })}
        />
      )}
      {(modal?.kind === "changes" || modal?.kind === "reject") && (
        <ReasonModal
          mode={modal.kind}
          subject={c.registration}
          suggestedNote={modal.kind === "reject" ? c.checklist.suggested_note.reject : c.checklist.suggested_note.changes}
          templates={modal.kind === "reject" ? REASON_TEMPLATES.reject : REASON_TEMPLATES.changes}
          hint={
            modal.kind === "reject"
              ? "Sent by SMS and email, and kept on the merchant file. Use rejection for ownership and fraud - not for a bad scan."
              : "Sent by SMS and email. The case moves to Changes sent and comes back to you when they resubmit."
          }
          busy={pending}
          onClose={() => setModal(null)}
          onConfirm={(note) => listingDecision.mutate({ action: modal.kind === "reject" ? "reject" : "request_changes", note })}
        />
      )}
      {modal?.kind === "upload" && (
        <UploadRequestModal
          docLabel={sectionByKey(modal.key).label}
          flaggedNote={sectionByKey(modal.key)
            .checklist.items.filter((i) => i.result === "flag")
            .map((i) => i.note ?? i.label)
            .join(" ")}
          busy={pending}
          onClose={() => setModal(null)}
          onConfirm={(note) => docDecision.mutate({ kind: modal.key, decision: "reject", note })}
        />
      )}
      {scanSection && (
        <ScanViewer
          section={scanSection}
          loadUrl={() =>
            scanSection.doc?.document_id
              ? documentObjectUrl(c.id, scanSection.doc.document_id)
              : Promise.reject(new Error("no document"))
          }
          savingItemId={savingItemId}
          locked={locked}
          answersLocked={answersLocked}
          onSetCheck={setCheck}
          onAccept={() => docDecision.mutate({ kind: scanSection.key, decision: "accept" })}
          onNext={scanNext ? () => setModal({ kind: "scan", key: scanNext.key }) : undefined}
          nextLabel={scanNext ? scanNext.label : undefined}
          onClose={() => setModal(null)}
        />
      )}

      <Toast toast={toast} />
    </div>
  );
}

function PhotoTile({ vehicleId, documentId, label }: { vehicleId: string; documentId: string; label: string }): JSX.Element {
  const online = useOnline();
  const [url, setUrl] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    let live = true;
    let made: string | null = null;
    documentObjectUrl(vehicleId, documentId)
      .then((u) => {
        made = u;
        if (live) setUrl(u);
        else URL.revokeObjectURL(u);
      })
      .catch(() => live && setGone(true));
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [vehicleId, documentId]);
  if (!url) {
    return <span className="ops-photo ops-photo--empty">{gone ? "Couldn't load" : online ? "Loading" : "Offline"}</span>;
  }
  return (
    <a href={url} target="_blank" rel="noreferrer" className="ops-photo" title={`${label}, open full size`}>
      <img src={url} alt={label} />
    </a>
  );
}

/**
 * "prime_mover" -> "Prime mover". The console shows the truck type the way
 * it shows `c.type` (the raw category), so there's no third copy of the
 * truck-type label list to keep in step with the API and the two portals.
 */
function humaniseSlug(slug: string | null): string {
  if (!slug) return "";
  const words = slug.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}
