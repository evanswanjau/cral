import { useEffect, useState } from "react";
import { useNavigate, useOutletContext, useParams, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Icon, useOnline } from "@cral/ui/v2";
import { getAdminMe, type AdminMe } from "../lib/auth-api.js";
import {
  approveMerchant,
  businessDocObjectUrl,
  decideBusinessDocument,
  fetchMerchantFile,
  reopenMerchantReview,
  requestMerchantChanges,
  setMerchantChecklistItem,
  type MerchantFile as MerchantFileT,
} from "../lib/merchants-api.js";
import {
  ACTION_TIMEOUT_MS,
  CHANGED_WORDS,
  CHANGES_HINT,
  FILE_MUTATION,
  approveSheet,
  backLink,
  docChanged,
  docMark,
  driverRow,
  fileDock,
  fileKey,
  fileSections,
  fleetItem,
  markAnswered,
  messageHref,
  recover,
  reopenSheet,
  sectionDone,
  sheetOpen,
  verifiedWords,
  waitingVehicles,
  type DocMark,
  type FileSheet,
} from "../lib/merchant-file-view.js";
import { endBy, pageLink, readRun as readOne } from "../lib/payouts-view.js";
import { nairobiDate } from "../lib/review-cases.js";
import { OFFLINE_ACTION_WORDS, actionsLocked } from "../lib/review-view.js";
import { usePageTitle } from "../lib/use-page-title.js";
import type { CheckResult, DocDecision } from "../lib/vehicles-api.js";
import { entityWord } from "../components/console/status.js";
import { ActivityPanel } from "../components/console/review/Activity.js";
import { CaseBack, CaseLoadState, StaleLine } from "../components/console/review/CaseParts.js";
import { DeclaredPanel, FileHeader, FleetSection } from "../components/console/review/MerchantFileParts.js";
import { DecisionDock, NextStep, Toast } from "../components/console/review/Progress.js";
import { ReviewSection } from "../components/console/review/ReviewSection.js";
import { ApproveModal, ReasonModal, ScanViewer, UploadRequestModal } from "../components/console/review/modals.js";
import { scrollToSection, sectionAnchor, sectionOpen } from "../components/console/review/model.js";
import { useListFeedback } from "../components/console/review/useListFeedback.js";

type Modal = { kind: FileSheet } | { kind: "upload" | "scan"; key: string; mark: DocMark | null } | null;

const GREEN = "var(--cr-verified)";
const AMBER = "var(--cr-pending)";
const GREY = "var(--cr-n500)";

/** Keyed by id: an open sheet, a typed note or an alert never carries over to another merchant. */
export function MerchantFile(): JSX.Element {
  const { merchantId } = useParams<{ merchantId: string }>();
  return <FilePage key={merchantId} id={merchantId ?? ""} />;
}

/**
 * The merchant file - the account gate, laid out like the vehicle case
 * (owner's call, 2026-09-25): each account document with its checklist
 * underneath, the account-wide checks as their own section, the declared
 * details beside the scans, and the decisions in the dock once every check
 * is answered. Request changes, but no reject: that's account suspension,
 * its own slice. Arriving from a vehicle case (`?from=<vehicleId>`) keeps
 * the way back.
 *
 * Phase 7 O5b: on v2 in the vehicle case's idiom, not from a canvas or
 * preview screen. v1's calls, bodies, keys and invalidations. New, client
 * only: Reopen review asks first. A failed press closes its sheet, keeps
 * the note and locks the page until one plain read of the file ends: up to
 * 45 s for the press, then 35 s for the read (a React Query fetch would
 * wait offline for as long as it lasts).
 */
function FilePage({ id }: { id: string }): JSX.Element {
  const [params] = useSearchParams();
  const from = params.get("from");
  const navigate = useNavigate();
  const qc = useQueryClient();
  const online = useOnline();
  const key = fileKey(id);
  const [modal, setModal] = useState<Modal>(null);
  /** Edited notes not sent yet: "changes", or a document's kind. */
  const [drafts, setDrafts] = useState<Record<string, string | undefined>>({});
  const [actionError, setActionError] = useState<string | null>(null);
  const [justApproved, setJustApproved] = useState(false);
  const setDraft = (name: string, note: string | undefined) => setDrafts((d) => ({ ...d, [name]: note }));
  const { toast, flash, headingRef, focusHeading } = useListFeedback(actionError);

  const {
    data: m,
    error,
    isError,
    isFetching,
    refetch,
  } = useQuery({ queryKey: key, queryFn: () => fetchMerchantFile(id), enabled: !!id });
  // Should this read fail with nothing cached, the shell's own copy still says who this is.
  const shellMe = useOutletContext<AdminMe | null>();
  const { data: me = shellMe ?? undefined } = useQuery({ queryKey: ["admin", "me"], queryFn: getAdminMe, retry: false });
  usePageTitle(m ? m.name : "Merchant");

  const onFile = async (next: MerchantFileT) => {
    // A read begun before the answer would land on top of it. Awaited: cancelling puts the old copy back first.
    await qc.cancelQueries({ queryKey: key });
    qc.setQueryData(key, next);
    void qc.invalidateQueries({ queryKey: ["admin", "merchants", "list"] });
    // A vehicle case reads the account's approval - keep it fresh.
    void qc.invalidateQueries({ queryKey: ["admin", "vehicles", "case"] });
  };
  /** Awaited by each `onError`, so the page stays locked until it ends. */
  const failed = (e: unknown, unsent?: { name: string; note: string }) =>
    recover(e, {
      keepNote: unsent && (() => setDraft(unsent.name, unsent.note)),
      closeSheet: () => {
        if (!modal) return;
        setModal(null);
        focusHeading();
      },
      setError: setActionError,
      read: async () => {
        await qc.cancelQueries({ queryKey: key });
        return readOne(id, fetchMerchantFile);
      },
      onFile,
      onUnread: () => void qc.invalidateQueries({ queryKey: key }),
    });
  const done = async (next: MerchantFileT, draft?: string) => {
    await onFile(next);
    setModal(null);
    if (draft) setDraft(draft, undefined);
  };
  /** The dialog that opened from a section is gone: focus its first live control, without moving the page. */
  const focusSection = (k: string) => {
    window.setTimeout(() => {
      // No heading: this file is no longer on screen.
      if (!headingRef.current) return;
      document.getElementById(sectionAnchor(k))?.querySelector<HTMLElement>("button:not([disabled])")?.focus({ preventScroll: true });
    }, 0);
  };
  const toTop = () => {
    // They may have left for another page meanwhile.
    if (!headingRef.current) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
    window.setTimeout(() => headingRef.current?.focus({ preventScroll: true }), 0);
  };
  const act = {
    ...FILE_MUTATION,
    onMutate: () => {
      setActionError(null);
      // An old read can't land over the answer. The file on screen stays: a press needs one.
      return qc.cancelQueries({ queryKey: key });
    },
  };

  const docMut = useMutation({
    ...act,
    mutationFn: (v: { kind: string; decision: DocDecision; note?: string }) =>
      endBy(decideBusinessDocument(id, v.kind, v.decision, v.note), ACTION_TIMEOUT_MS),
    onSuccess: async (next, v) => {
      await done(next, v.kind);
      if (v.decision === "accept") flash("Document accepted.", GREEN);
      else if (v.decision === "reject") flash("New upload requested. They see it in the app.", AMBER);
      else flash("Decision undone. Work the checklist again.", GREY);
      focusSection(v.kind);
    },
    onError: async (e, v) => {
      await failed(e, v.note ? { name: v.kind, note: v.note } : undefined);
      focusSection(v.kind);
    },
  });
  const checkMut = useMutation({
    ...act,
    mutationFn: (v: { itemId: string; result: CheckResult; note?: string }) =>
      endBy(setMerchantChecklistItem(id, v.itemId, v.result, v.note), ACTION_TIMEOUT_MS),
    onSuccess: async (next) => {
      await onFile(next);
      const now = fileSections(next);
      setModal((was) => (was && "key" in was ? { ...was, mark: markAnswered(was.mark, now.find((s) => s.key === was.key)) } : was));
    },
    onError: (e) => failed(e),
  });
  const approveMut = useMutation({
    ...act,
    mutationFn: () => endBy(approveMerchant(id), ACTION_TIMEOUT_MS),
    onSuccess: async (next) => {
      await done(next);
      setJustApproved(true);
      toTop();
    },
    onError: (e) => failed(e),
  });
  const changesMut = useMutation({
    ...act,
    mutationFn: (note: string) => endBy(requestMerchantChanges(id, note), ACTION_TIMEOUT_MS),
    onSuccess: async (next) => {
      await done(next, "changes");
      flash(`Sent to ${next.name}. The file reads Changes sent until you approve.`, AMBER);
      toTop();
    },
    onError: (e, note) => failed(e, { name: "changes", note }),
  });
  const reopenMut = useMutation({
    ...act,
    mutationFn: () => endBy(reopenMerchantReview(id), ACTION_TIMEOUT_MS),
    onSuccess: async (next) => {
      await done(next);
      setJustApproved(false);
      flash(`${next.name}'s approval is reopened.`, AMBER);
      focusHeading();
    },
    onError: (e) => failed(e),
  });

  const pending = docMut.isPending || checkMut.isPending || approveMut.isPending || changesMut.isPending || reopenMut.isPending;
  // Everything locks on anything in flight, answers included: two saves
  // could land out of order and the later response would overwrite the newer file.
  const locked = actionsLocked({ online, pending });

  const sections = m ? fileSections(m) : [];
  const sectionByKey = (k: string) => sections.find((s) => s.key === k);
  const openDoc = (kind: "upload" | "scan", k: string) => setModal({ kind, key: k, mark: docMark(sectionByKey(k)) });
  /** Cancel drops that sheet's edits, so it opens next time on the note written from the flags. */
  const close = () => {
    if (modal) setDraft("key" in modal ? modal.key : modal.kind, undefined);
    setModal(null);
  };
  // A read under an open sheet can find the file decided, or the document replaced or decided.
  const outdated = !!m && !!modal && !pending && ("key" in modal ? docChanged(modal.mark, sectionByKey(modal.key)) : !sheetOpen(modal.kind, m));
  useEffect(() => {
    if (!outdated) return;
    close();
    flash(CHANGED_WORDS, AMBER);
    focusHeading();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the file changing under a sheet closes it
  }, [outdated]);

  const vehicleHref = (vehicleId: string) => pageLink(me, "/vehicles", vehicleId);
  const fromCar = m?.fleet.find((v) => v.id === from);
  const back = backLink(vehicleHref(from ?? ""), fromCar?.registration);

  if (!m) {
    return (
      <CaseLoadState
        heading="Merchant file"
        backTo={back.to}
        backLabel={back.label}
        missingTitle="That isn't on file"
        missing="No merchant has this link. It may have been mistyped."
        errorNoun="that merchant"
        error={error}
        isError={isError}
        online={online}
        onRetry={() => void refetch()}
      />
    );
  }

  const entity = entityWord(m.owner_type);
  const savingItemId = checkMut.isPending ? (checkMut.variables?.itemId ?? null) : null;
  const setCheck = (itemId: string, result: CheckResult, note?: string) =>
    checkMut.mutate({ itemId, result, ...(note ? { note } : {}) });
  const onSectionComplete = (k: string) => {
    const idx = sections.findIndex((x) => x.key === k);
    const next = [...sections.slice(idx + 1), ...sections.slice(0, idx)].find(sectionOpen);
    const said = sectionDone(sections[idx]!);
    flash(said.words, said.flagged ? AMBER : GREEN);
    if (next) window.setTimeout(() => scrollToSection(next.key), 250);
  };

  // --- links to the other gate ----------------------------------------
  const fromHref = fromCar ? vehicleHref(fromCar.id) : null;
  const next = m.review_next;
  const nextHref = next ? vehicleHref(next.id) : null;
  const reviewNext = next && nextHref && (
    <Button variant="primary" trailingIcon="arrow-right" onClick={() => navigate(nextHref)}>
      Review {next.registration}
    </Button>
  );

  // --- the dock -------------------------------------------------------
  const dock = fileDock(m);
  const b = m.approve_blockers;
  const notice =
    dock === "flagged" ? (
      <p>
        <strong>
          {b.flagged} flagged check{b.flagged === 1 ? "" : "s"}.
        </strong>{" "}
        The {entity} can't be verified as it stands - send {m.name} what to fix. The note is already written from your flags.
      </p>
    ) : dock === "documents" ? (
      <p>
        <strong>
          {b.documents} document{b.documents === 1 ? " isn't" : "s aren't"} accepted.
        </strong>{" "}
        A document that's missing, sent back or about to expire has to be replaced first.
      </p>
    ) : undefined;
  const actions =
    dock === "approved" ? (
      <>
        <Button variant="secondary" disabled={locked} onClick={() => setModal({ kind: "reopen" })}>
          Reopen review
        </Button>
        {reviewNext}
      </>
    ) : (
      <>
        <Button variant={dock === "approve" ? "secondary" : "primary"} disabled={locked} onClick={() => setModal({ kind: "changes" })}>
          Request changes
        </Button>
        {dock === "approve" && (
          <Button variant="primary" icon="check" disabled={locked} onClick={() => setModal({ kind: "approve" })}>
            Approve {entity}
          </Button>
        )}
      </>
    );

  const uploadSection = modal?.kind === "upload" ? sectionByKey(modal.key) : undefined;
  const scanSection = modal?.kind === "scan" ? sectionByKey(modal.key) : undefined;
  const scans = sections.filter((s) => s.doc);
  const scanNext = scanSection ? scans[scans.indexOf(scanSection) + 1] : undefined;
  const draft = (name: string) => ({
    initialNote: drafts[name],
    onNoteChange: (note: string) => setDraft(name, note),
  });

  return (
    <div className="ops-review">
      <CaseBack to={back.to} label={back.label} />
      <StaleLine online={online} refreshFailed={isError} fetching={isFetching} onRetry={() => void refetch()} />

      {/* The other gate: where the reviewer came from, or where to go next. */}
      {m.approved && (justApproved || fromHref) ? (
        <NextStep
          tone="green"
          title={`${m.name} is verified.`}
          body={fromCar && fromHref ? `Head back to ${fromCar.registration} to decide on it.` : waitingVehicles(m)}
          actions={
            fromCar && fromHref ? (
              <Button variant="primary" trailingIcon="arrow-right" onClick={() => navigate(fromHref)}>
                Back to {fromCar.registration}
              </Button>
            ) : (
              reviewNext || (
                <Button variant="secondary" onClick={() => navigate("/merchants")}>
                  All merchants
                </Button>
              )
            )
          }
        />
      ) : fromCar && fromHref ? (
        <NextStep
          tone="blue"
          title={`${fromCar.registration} is waiting on this ${entity}.`}
          body={`Work the checklist below and approve the ${entity}, then head back to publish the vehicle.`}
          actions={
            <Button variant="secondary" onClick={() => navigate(fromHref)}>
              Back to {fromCar.registration}
            </Button>
          }
        />
      ) : null}
      {m.review_state === "changes_requested" && m.review_note && (
        <NextStep
          tone="amber"
          title={`Changes sent${m.changes_requested_at ? ` on ${nairobiDate(m.changes_requested_at)}` : ""}, waiting on ${m.name}.`}
          body={<p className="ops-prewrap">{m.review_note}</p>}
          actions={null}
        />
      )}

      <FileHeader m={m} sections={sections} message={messageHref(me, m)} headingRef={headingRef} />

      <div className="ops-case-cols">
        <div className="ops-case-cols__work">
          {sections.map((s) => (
            <ReviewSection
              key={s.key}
              section={s}
              savingItemId={savingItemId}
              locked={locked}
              onSetCheck={setCheck}
              onComplete={() => onSectionComplete(s.key)}
              {...(s.doc
                ? {
                    docBusy: docMut.isPending,
                    onOpenScan: () => openDoc("scan", s.key),
                    onRequestUpload: () => openDoc("upload", s.key),
                    onUndo: () => docMut.mutate({ kind: s.key, decision: "reset" }),
                    onAccept: () => docMut.mutate({ kind: s.key, decision: "accept" }),
                  }
                : {})}
            />
          ))}
          <FleetSection
            id="fleet"
            title="Their fleet"
            sub="Each vehicle is its own review"
            items={m.fleet.map(fleetItem)}
            canOpen={vehicleHref("any") !== null}
            empty="No vehicles sent in yet."
            foot={waitingVehicles(m)}
          />
          {m.drivers && m.drivers.length > 0 && (
            <FleetSection
              id="drivers"
              title="Their drivers"
              sub="Each driver is its own case"
              items={m.drivers.map(driverRow)}
              canOpen={pageLink(me, "/drivers", "any") !== null}
              empty=""
            />
          )}
        </div>
        <div className="ops-case-cols__side">
          <DeclaredPanel m={m} />
          <ActivityPanel events={m.events} />
        </div>
      </div>

      {!online && <p className="ops-review__offline">{OFFLINE_ACTION_WORDS}</p>}
      <DecisionDock
        sections={sections}
        canDecide={m.can_decide}
        notice={notice}
        actions={actions}
        outcome={
          dock === "approved" ? (
            <div>
              <p className="ops-dock__words">
                <Icon name="check" size={16} /> {verifiedWords(m)}
              </p>
              <p className="ops-panel__sub">New vehicles from {m.name} only need their own documents checked.</p>
            </div>
          ) : undefined
        }
        alert={
          actionError ? (
            <p>
              <Icon name="alert" size={16} /> {actionError}
            </p>
          ) : null
        }
      />

      {modal?.kind === "approve" && <ApproveModal {...approveSheet(m)} busy={pending} onClose={close} onConfirm={() => approveMut.mutate()} />}
      {modal?.kind === "reopen" && <ApproveModal {...reopenSheet(m)} warn busy={pending} onClose={close} onConfirm={() => reopenMut.mutate()} />}
      {modal?.kind === "changes" && (
        <ReasonModal
          mode="changes"
          subject={m.name}
          suggestedNote={m.checklist.suggested_note.changes}
          hint={CHANGES_HINT}
          busy={pending}
          {...draft("changes")}
          onClose={close}
          onConfirm={(note) => changesMut.mutate(note)}
        />
      )}
      {uploadSection && (
        <UploadRequestModal
          docLabel={uploadSection.label}
          flaggedNote={uploadSection.checklist.items
            .filter((i) => i.result === "flag")
            .map((i) => i.note ?? i.label)
            .join(" ")}
          busy={pending}
          {...draft(uploadSection.key)}
          onClose={close}
          onConfirm={(note) => docMut.mutate({ kind: uploadSection.key, decision: "reject", note })}
        />
      )}
      {scanSection && (
        <ScanViewer
          section={scanSection}
          loadUrl={() =>
            scanSection.doc?.document_id
              ? businessDocObjectUrl(m.id, scanSection.doc.document_id)
              : Promise.reject(new Error("no document"))
          }
          savingItemId={savingItemId}
          locked={locked}
          onSetCheck={setCheck}
          onAccept={() => docMut.mutate({ kind: scanSection.key, decision: "accept" })}
          onNext={scanNext ? () => openDoc("scan", scanNext.key) : undefined}
          nextLabel={scanNext?.label}
          onClose={close}
        />
      )}

      <Toast toast={toast} />
    </div>
  );
}
