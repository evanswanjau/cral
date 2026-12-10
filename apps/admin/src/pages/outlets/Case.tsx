import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, DateField, Field, Icon, useOnline } from "@cral/ui/v2";
import { ChecklistRow } from "../../components/console/review/ChecklistRow.js";
import { ApproveModal, ReasonModal } from "../../components/console/review/modals.js";
import type { ChecklistItem, CheckResult } from "../../lib/vehicles-api.js";
import {
  SERVICE_LABELS,
  assignOutlet,
  decideOutlet,
  fetchOutletCase,
  outletPhotoObjectUrl,
  setOutletCheck,
  type OutletCase,
} from "../../lib/outlets-api.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { OUTLET_STATUS_VIEW } from "../../lib/queue-view.js";
import { OFFLINE_ACTION_WORDS, actionsLocked, failureOutcome, photoLine } from "../../lib/review-view.js";
import {
  decidedWords,
  nairobiToday,
  outletApproveBlockers,
  outletCanSendBack,
  outletCheckBody,
  outletDecisionsOpen,
  visitBody,
  visitCanFlag,
  visitCanRecord,
  visitedLine,
} from "../../lib/review-cases.js";
import { ActionDock, CaseBack, CaseLoadState, StaleLine, StatusChip } from "../../components/console/review/CaseParts.js";
import { Toast } from "../../components/console/review/Progress.js";

type Action = "approve" | "request_changes" | "reject";
type CheckBody = Parameters<typeof setOutletCheck>[1];

const GREEN = "var(--cr-verified)";
const AMBER = "var(--cr-pending)";
const SUBMITTED = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Nairobi" });

/**
 * One outlet case (Phase 4 GS1 - docs/decisions/garage.md). Checklist-first
 * on the shared review engine; the "Premises visited" line is the visit
 * record (date + who went) behind any "visited" the merchant or a customer
 * sees.
 *
 * Phase 7 O2c: on `@cral/ui/v2` in the vehicle case's idiom (O2a). Not
 * from a canvas or preview screen. Same calls and payloads as v1, the
 * visit record's included. Approve now asks first in a confirm sheet
 * (owner's call, O2 plan). Decisions and answers are off offline and
 * while any action is on its way, a check save included. A failed one
 * shows the API's words only for an explained 4xx, then re-reads.
 */
export function Case(): JSX.Element {
  const { outletId } = useParams<{ outletId: string }>();
  const qc = useQueryClient();
  const online = useOnline();
  const key = ["admin", "outlets", outletId];
  const { data: o, error, isError, isFetching, refetch } = useQuery({
    queryKey: key,
    queryFn: () => fetchOutletCase(outletId!),
    enabled: !!outletId,
  });
  usePageTitle(o ? o.name : "Outlet");

  const [modal, setModal] = useState<null | "approve" | "changes" | "reject">(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; dot: string } | null>(null);

  useEffect(() => {
    setModal(null);
    setActionError(null);
  }, [outletId]);

  const flash = (text: string, dot = GREEN) => {
    setToast({ text, dot });
    window.setTimeout(() => setToast(null), 3600);
  };
  const reReadList = () => void qc.invalidateQueries({ queryKey: ["admin", "outlets", "list"] });
  const failed = (e: unknown) => {
    const out = failureOutcome(e, "That didn't go through. Try again.");
    // Close any sheet, so the alert in the dock is seen.
    setModal(null);
    setActionError(out.words);
    if (out.reRead) {
      void qc.invalidateQueries({ queryKey: key });
      reReadList();
    }
  };
  const onDone = (updated: OutletCase) => {
    qc.setQueryData(key, updated);
    reReadList();
  };

  const checkMut = useMutation({
    mutationFn: (v: CheckBody) => setOutletCheck(outletId!, v),
    onMutate: () => setActionError(null),
    onSuccess: onDone,
    onError: failed,
  });
  const assignMut = useMutation({
    mutationFn: () => assignOutlet(outletId!),
    onMutate: () => setActionError(null),
    onSuccess: (u) => {
      onDone(u);
      flash(`${u.name} is in your queue.`, "var(--cr-review)");
    },
    onError: failed,
  });
  const decideMut = useMutation({
    mutationFn: (v: { action: Action; note?: string }) => decideOutlet(outletId!, v.action, v.note),
    onMutate: () => setActionError(null),
    onSuccess: (u, v) => {
      onDone(u);
      setModal(null);
      flash(
        v.action === "approve"
          ? `${u.name} is approved. The merchant has been told.`
          : v.action === "request_changes"
            ? "Changes sent - the merchant has been told."
            : `${u.name} rejected. The merchant has been told.`,
        v.action === "approve" ? GREEN : AMBER,
      );
    },
    onError: failed,
  });

  const pending = assignMut.isPending || decideMut.isPending || checkMut.isPending;
  // Every answer, the visit and the dock lock while anything is in flight,
  // a check save included: two saves could land out of order and the later
  // response would overwrite the newer case (O2c review).
  const locked = actionsLocked({ online, pending });

  if (!o) {
    return (
      <CaseLoadState
        heading="Outlet review"
        backTo="/outlets"
        backLabel="Back to outlets"
        missing="These premises aren't waiting for review, or the link is wrong."
        error={error}
        isError={isError}
        online={online}
        onRetry={() => void refetch()}
      />
    );
  }

  const open = outletDecisionsOpen(o.status);
  const cl = o.checklist;
  const blockers = outletApproveBlockers(o);
  const canApprove = open && blockers.length === 0;
  const canSendBack = outletCanSendBack(o);
  const groups = [...new Set(cl.items.map((i) => i.group))];
  const savingItemId = checkMut.isPending ? (checkMut.variables?.item_id ?? null) : null;
  const onSet = (itemId: string, result: CheckResult, note?: string) => checkMut.mutate(outletCheckBody(itemId, result, note));
  const merchantHref = `/merchants/${o.merchant.id}`;
  const kind = o.kind === "garage" ? "Garage" : "Parts";
  const decided = open ? null : decidedWords(o.status, o.name, o.merchant.name);

  const status = open ? (
    <>
      <p className="ops-dock__words">
        {cl.checked} of {cl.total} checks answered{cl.flagged ? `, ${cl.flagged} flagged` : ""}
      </p>
      <p className="ops-panel__sub">{canApprove ? "Ready to approve." : `Approve needs: ${blockers.join(", ")}.`}</p>
    </>
  ) : (
    <p className="ops-dock__words">{decided ?? "Not in review."}</p>
  );
  const actions = open ? (
    <>
      <Button variant="danger" disabled={!canSendBack || locked} onClick={() => setModal("reject")}>
        Reject
      </Button>
      <Button variant="secondary" disabled={!canSendBack || locked} onClick={() => setModal("changes")}>
        Request changes
      </Button>
      <Button variant="primary" icon="check" disabled={!canApprove || locked} onClick={() => setModal("approve")}>
        Approve outlet
      </Button>
    </>
  ) : undefined;

  return (
    <div className="ops-review">
      <CaseBack to="/outlets" label="Back to outlets" />
      <StaleLine online={online} refreshFailed={isError} fetching={isFetching} onRetry={() => void refetch()} />

      <header className="ops-review__card ops-case-head">
        <div className="ops-case-head__main">
          <div className="ops-case-head__tags">
            <StatusChip view={OUTLET_STATUS_VIEW[o.status]} />
            <span className="ops-chip ops-tone--neutral">
              <Icon name={o.kind === "garage" ? "wrench" : "box"} size={14} />
              {kind}
            </span>
          </div>
          <h1 className="cr-title ops-review__h">{o.name}</h1>
          <p className="cr-muted ops-case-head__facts">
            {o.address}, {o.county}
          </p>
          {o.service_types.length > 0 && (
            <ul className="ops-tags" aria-label="Services">
              {o.service_types.map((t) => (
                <li key={t} className="ops-chip ops-tone--neutral">
                  {SERVICE_LABELS[t] ?? t}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="ops-case-head__side">
          {o.submitted_at && (
            <p className="cr-muted ops-case-head__date">
              Submitted <time dateTime={o.submitted_at}>{SUBMITTED.format(new Date(o.submitted_at))}</time>
            </p>
          )}
          {open && (
            <Button variant="secondary" size="sm" disabled={locked} loading={assignMut.isPending} onClick={() => assignMut.mutate()}>
              Assign to me
            </Button>
          )}
        </div>
      </header>

      {!o.merchant.approved && (
        <div className="ops-callout ops-tone--pending ops-review__gap">
          <p className="ops-callout__title">
            <Icon name="alert" size={16} /> The merchant's account isn't approved yet, so this outlet can't go live.
          </p>
          <Link to={merchantHref} className="ops-review__link">
            Review the account
          </Link>
        </div>
      )}
      {o.reviewer_note && !open && (
        <p className="ops-callout ops-tone--pending ops-review__gap">Last note to the merchant: {o.reviewer_note}</p>
      )}

      <div className="ops-case-cols">
        <div className="ops-case-cols__work">
          <section className="ops-panel" aria-labelledby="photos-h">
            <div className="ops-panel__head">
              <h2 id="photos-h" className="ops-panel__title">
                Photos
              </h2>
              <p className="ops-panel__sub">{photoLine(o.photos.length, "outlet")}</p>
            </div>
            <div className="ops-photos ops-photos--top">
              {o.photos.length === 0 && <p className="ops-panel__sub">No photos on file.</p>}
              {o.photos.map((p) => (
                <Photo key={p.id} outletId={o.id} photoId={p.id} alt={p.original_name} />
              ))}
            </div>
          </section>

          <section className="ops-panel" aria-labelledby="checks-h">
            <div className="ops-panel__head">
              <h2 id="checks-h" className="ops-panel__title">
                Checklist
              </h2>
              <p className="ops-panel__sub">
                {cl.checked} of {cl.total} answered{cl.flagged ? `, ${cl.flagged} flagged` : ""}
              </p>
            </div>
            {groups.map((g) => (
              <div key={g}>
                <h3 className="ops-group-h">
                  {g.charAt(0).toUpperCase() + g.slice(1)}
                </h3>
                {cl.items
                  .filter((i) => i.group === g)
                  .map((item, idx) =>
                    item.id === "visit_done" ? (
                      <VisitRow
                        key={item.id}
                        item={item}
                        o={o}
                        saving={savingItemId === item.id}
                        locked={!open || locked}
                        onSave={(v) => checkMut.mutate(v)}
                      />
                    ) : (
                      <ChecklistRow
                        key={item.id}
                        item={item}
                        index={idx}
                        saving={savingItemId === item.id}
                        locked={!open || locked}
                        onSet={onSet}
                      />
                    ),
                  )}
              </div>
            ))}
          </section>
        </div>

        <div className="ops-case-cols__side">
          <section className="ops-panel" aria-labelledby="details-h">
            <div className="ops-panel__head">
              <h2 id="details-h" className="ops-panel__title">
                Details
              </h2>
            </div>
            <dl className="ops-kv ops-panel__pad">
              <div>
                <dt>Kind</dt>
                <dd>{kind}</dd>
              </div>
              <div>
                <dt>Opening hours</dt>
                <dd>{o.opening_hours}</dd>
              </div>
              <div>
                <dt>Phone</dt>
                <dd>{o.phone ?? "Not given"}</dd>
              </div>
              <div>
                <dt>Merchant</dt>
                <dd>
                  <Link to={merchantHref} className="ops-review__link">
                    {o.merchant.name}
                  </Link>
                </dd>
              </div>
              <div>
                <dt>Reviewer</dt>
                <dd>{o.assignee?.name ?? "Unassigned"}</dd>
              </div>
            </dl>
          </section>
        </div>
      </div>

      {!online && <p className="ops-review__offline">{OFFLINE_ACTION_WORDS}</p>}
      <ActionDock alert={actionError} status={status} actions={actions} />

      {modal === "approve" && (
        <ApproveModal
          title={`Approve ${o.name}`}
          sub="The premises go live and the merchant is told."
          points={[
            "Every check passed and the merchant's account is approved.",
            o.visit ? `${visitedLine(o.visit)}.` : `${o.address}, ${o.county}.`,
          ]}
          cta="Approve outlet"
          busy={pending}
          onClose={() => setModal(null)}
          onConfirm={() => decideMut.mutate({ action: "approve" })}
        />
      )}
      {(modal === "changes" || modal === "reject") && (
        <ReasonModal
          mode={modal}
          subject={o.name}
          suggestedNote={modal === "reject" ? cl.suggested_note.reject : cl.suggested_note.changes}
          hint="The merchant reads this as written."
          busy={pending}
          onConfirm={(note) => decideMut.mutate({ action: modal === "reject" ? "reject" : "request_changes", note })}
          onClose={() => setModal(null)}
        />
      )}

      <Toast toast={toast} />
    </div>
  );
}

/**
 * The visit: a date and who went, recorded with the pass. A flag clears
 * it (the server drops the recorded visit). Payloads from `visitBody`,
 * exactly v1's.
 */
function VisitRow({
  item,
  o,
  saving,
  locked,
  onSave,
}: {
  item: ChecklistItem;
  o: OutletCase;
  saving: boolean;
  locked: boolean;
  onSave: (v: CheckBody) => void;
}): JSX.Element {
  const [on, setOn] = useState(o.visit?.visited_on ?? nairobiToday());
  const [by, setBy] = useState(o.visit?.visited_by ?? "");
  const [note, setNote] = useState(item.note ?? "");
  useEffect(() => setNote(item.note ?? ""), [item.note]);
  const done = item.result === "pass" && o.visit;
  const flagged = item.result === "flag";
  const off = locked || saving;

  return (
    <div className={flagged ? "ops-check is-flagged" : "ops-check"}>
      <span className={`ops-check__num${done ? " is-pass" : flagged ? " is-flag" : ""}`} aria-hidden="true">
        <Icon name={done ? "check" : flagged ? "alert" : "pin"} size={16} />
      </span>
      <div className="ops-check__text">
        <p className="ops-check__label">{item.label}</p>
        {item.help && <p className="ops-check__help">{item.help}</p>}
        {done ? (
          <div className="ops-visit__done">
            <span className="ops-chip ops-tone--verified">
              <Icon name="check" size={14} />
              {visitedLine(o.visit!)}
            </span>
            {o.visit!.recorded_by_name && <span className="ops-check__help">Recorded by {o.visit!.recorded_by_name}</span>}
            <Button variant="secondary" size="sm" disabled={off} loading={saving} onClick={() => onSave(visitBody.undo(item.id))}>
              Undo
            </Button>
          </div>
        ) : (
          <div className="ops-visit__form">
            <div className="ops-visit__fields">
              <DateField label="Visit date" max={nairobiToday()} value={on} onChange={(e) => setOn(e.target.value)} />
              <Field label="Who went" value={by} onChange={(e) => setBy(e.target.value)} autoComplete="off" />
            </div>
            <Field
              label="Note"
              hint="Optional when you record the visit; needed to flag it."
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            {flagged && <p className="ops-check__help is-red">Flagged: the visit couldn't be confirmed.</p>}
            <div className="ops-visit__acts">
              <Button
                variant="secondary"
                size="sm"
                icon="check"
                disabled={off || !visitCanRecord({ on, by })}
                onClick={() => onSave(visitBody.pass(item.id, on, by, note))}
              >
                Record visit
              </Button>
              <Button
                variant="secondary"
                size="sm"
                icon="alert"
                aria-pressed={flagged}
                disabled={off || !visitCanFlag(note)}
                onClick={() => onSave(visitBody.flag(item.id, note))}
              >
                {flagged ? "Flagged" : "Couldn't confirm"}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Photo({ outletId, photoId, alt }: { outletId: string; photoId: string; alt: string }): JSX.Element {
  const online = useOnline();
  const [url, setUrl] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    let made: string | null = null;
    let live = true;
    outletPhotoObjectUrl(outletId, photoId)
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
  }, [outletId, photoId]);
  if (!url) return <span className="ops-photo ops-photo--empty">{gone ? "Couldn't load" : online ? "Loading" : "Offline"}</span>;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="ops-photo" title={`${alt}, open full size`}>
      <img src={url} alt={alt} />
    </a>
  );
}
