import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Icon, Plate, useOnline } from "@cral/ui/v2";
import { ChecklistRow } from "../../components/console/review/ChecklistRow.js";
import { ApproveModal, ReasonModal } from "../../components/console/review/modals.js";
import type { CheckResult } from "../../lib/vehicles-api.js";
import {
  assignSale,
  decideSale,
  fetchSaleCase,
  saleFileObjectUrl,
  setSaleCheck,
  type SaleCase,
  type SaleFile,
} from "../../lib/sales-api.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { OFFLINE_ACTION_WORDS, actionsLocked, failureOutcome, photoLine } from "../../lib/review-view.js";
import {
  enumWords,
  saleApproveBlockers,
  saleApprovePoints,
  saleAskingWords,
  saleCanSendBack,
  saleCheckBody,
  saleDecidedWords,
  saleDecisionsOpen,
  saleFinancedWords,
  saleStatusView,
  saleTitle,
} from "../../lib/review-cases.js";
import {
  ActionDock,
  CaseBack,
  CaseLoadState,
  StaleLine,
  StatusChip,
} from "../../components/console/review/CaseParts.js";
import { Toast } from "../../components/console/review/Progress.js";

type Action = "approve" | "request_changes" | "reject";
type Modal = null | "approve" | "changes" | "reject";

const GREEN = "var(--cr-verified)";
const AMBER = "var(--cr-pending)";
const SUBMITTED = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Africa/Nairobi",
});

/**
 * One sale-listing case (Phase 6 CS2 - docs/decisions/car-sales.md).
 * Checklist-first on the shared review engine. The reviewer compares the
 * logbook by eye with the listing and the account holder shown here; the
 * console reads nothing off the logbook itself, so nothing here says it
 * matched.
 *
 * Phase 7 O2d: on `@cral/ui/v2` in the parts case's idiom (O2c2). Not from
 * a canvas or preview screen. Same calls, payloads and query keys as v1.
 * Approve now asks first in a confirm sheet (owner's call, O2 plan).
 * Decisions, answers and Assign are off offline and while any action is
 * on its way, a check save included. A failed one closes the sheet, shows
 * the API's words only for an explained 4xx in the dock's one alert, then
 * re-reads the case and the list.
 */
export function Case(): JSX.Element {
  const { listingId } = useParams<{ listingId: string }>();
  const qc = useQueryClient();
  const online = useOnline();
  const key = ["admin", "sales", listingId];
  const {
    data: l,
    error,
    isError,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: key,
    queryFn: () => fetchSaleCase(listingId!),
    enabled: !!listingId,
  });
  usePageTitle(l ? `${l.ref} ${l.make} ${l.model}` : "Car sale");

  const [modal, setModal] = useState<Modal>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; dot: string } | null>(null);
  // The words typed in a reason sheet, kept here so a failure that closes
  // the sheet loses nothing: it reopens with them. Cleared on success.
  const [drafts, setDrafts] = useState<Partial<Record<"changes" | "reject", string>>>({});
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    setModal(null);
    setActionError(null);
    setDrafts({});
  }, [listingId]);

  // The approve sheet goes if Approve stops being on offer under it (a re-read).
  const approveOnOffer = !!l && saleDecisionsOpen(l.status) && saleApproveBlockers(l).length === 0;
  useEffect(() => {
    if (modal === "approve" && !approveOnOffer) setModal(null);
  }, [modal, approveOnOffer]);

  // One toast timer at a time, cleared on a new toast and on leaving.
  const toastTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(toastTimer.current), []);
  const flash = (text: string, dot = GREEN) => {
    window.clearTimeout(toastTimer.current);
    setToast({ text, dot });
    toastTimer.current = window.setTimeout(() => setToast(null), 3600);
  };
  const reReadList = () => void qc.invalidateQueries({ queryKey: ["admin", "sales", "list"] });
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
  const onDone = (updated: SaleCase) => {
    qc.setQueryData(key, updated);
    reReadList();
  };

  const checkMut = useMutation({
    mutationFn: (v: Parameters<typeof setSaleCheck>[1]) => setSaleCheck(listingId!, v),
    onMutate: () => setActionError(null),
    onSuccess: onDone,
    onError: failed,
  });
  const assignMut = useMutation({
    mutationFn: () => assignSale(listingId!),
    onMutate: () => setActionError(null),
    onSuccess: (u) => {
      onDone(u);
      flash(`${saleTitle(u)} is in your queue.`, "var(--cr-review)");
    },
    onError: failed,
  });
  const decideMut = useMutation({
    mutationFn: (v: { action: Action; note?: string }) => decideSale(listingId!, v.action, v.note),
    onMutate: () => setActionError(null),
    onSuccess: (u, v) => {
      onDone(u);
      setModal(null);
      setDrafts({});
      // The dock's buttons are gone or changed: focus goes to the heading.
      window.setTimeout(() => headingRef.current?.focus(), 0);
      flash(
        v.action === "approve"
          ? `${saleTitle(u)} is live. The merchant has been told.`
          : v.action === "request_changes"
            ? "Changes sent - the merchant has been told."
            : `${saleTitle(u)} rejected. The merchant has been told.`,
        v.action === "approve" ? GREEN : AMBER,
      );
    },
    onError: failed,
  });

  const pending = checkMut.isPending || assignMut.isPending || decideMut.isPending;
  // Every answer and every action lock while anything is in flight, a
  // check save included: two saves could land out of order and the later
  // response would overwrite the newer case (O2c review).
  const locked = actionsLocked({ online, pending });

  if (!l) {
    return (
      <CaseLoadState
        heading="Car sale review"
        backTo="/sales"
        backLabel="Back to car sales"
        missing="This listing isn't waiting for review, or the link is wrong."
        error={error}
        isError={isError}
        online={online}
        onRetry={() => void refetch()}
      />
    );
  }

  const title = saleTitle(l);
  const open = saleDecisionsOpen(l.status);
  const cl = l.checklist;
  const blockers = saleApproveBlockers(l);
  const canApprove = open && blockers.length === 0;
  const canSendBack = saleCanSendBack(l);
  const groups = [...new Set(cl.items.map((i) => i.group))];
  const savingItemId = checkMut.isPending ? (checkMut.variables?.item_id ?? null) : null;
  const onSet = (itemId: string, result: CheckResult, note?: string) => checkMut.mutate(saleCheckBody(itemId, result, note));
  const merchantHref = `/merchants/${l.merchant.id}`;
  const decided = open ? null : saleDecidedWords(l.status, title, l.merchant.name);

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
        Approve and go live
      </Button>
    </>
  ) : undefined;

  return (
    <div className="ops-review">
      <CaseBack to="/sales" label="Back to car sales" />
      <StaleLine online={online} refreshFailed={isError} fetching={isFetching} onRetry={() => void refetch()} />

      <header className="ops-review__card ops-case-head">
        <div className="ops-case-head__main">
          <div className="ops-case-head__tags">
            <span className="ops-reg">{l.registration}</span>
            <StatusChip view={saleStatusView(l.status)} />
          </div>
          <h1 ref={headingRef} tabIndex={-1} className="cr-title ops-review__h">
            {title}
          </h1>
          <p className="cr-muted ops-case-head__facts">
            {l.viewing_area}, {l.county}
          </p>
        </div>
        <div className="ops-case-head__side">
          <div className="ops-case-head__ref">
            <span className="cr-overline">Sale ref</span>
            <Plate value={l.ref} kind="Sale" />
          </div>
          {l.submitted_at && (
            <p className="cr-muted ops-case-head__date">
              Submitted <time dateTime={l.submitted_at}>{SUBMITTED.format(new Date(l.submitted_at))}</time>
            </p>
          )}
          {open && (
            <Button
              variant="secondary"
              size="sm"
              disabled={locked}
              loading={assignMut.isPending}
              onClick={() => assignMut.mutate()}
            >
              Assign to me
            </Button>
          )}
        </div>
      </header>

      {!l.merchant.approved && (
        <div className="ops-callout ops-tone--pending ops-review__gap">
          <p className="ops-callout__title">
            <Icon name="alert" size={16} /> The merchant's account isn't approved yet, so this listing can't go live.
          </p>
          <Link to={merchantHref} className="ops-review__link">
            Review the account
          </Link>
        </div>
      )}
      {l.open_reports > 0 && (
        <div className="ops-callout ops-tone--rejected ops-review__gap">
          <p className="ops-callout__title">
            <Icon name="alert" size={16} /> {l.open_reports} open {l.open_reports === 1 ? "report" : "reports"} from
            buyers.
          </p>
          <Link to="/sales/reports" className="ops-review__link">
            Open reports
          </Link>
        </div>
      )}
      {l.reviewer_note && !open && (
        <p className="ops-callout ops-tone--pending ops-review__gap">Last note to the merchant: {l.reviewer_note}</p>
      )}

      <div className="ops-case-cols">
        <div className="ops-case-cols__work">
          <section className="ops-panel" aria-labelledby="logbook-h">
            <div className="ops-panel__head">
              <h2 id="logbook-h" className="ops-panel__title">
                Logbook
              </h2>
              <p className="ops-panel__sub">Compare it with the details and the account holder.</p>
            </div>
            <div className="ops-panel__pad">
              {l.logbook ? (
                <SaleFileView key={l.logbook.id} listingId={l.id} file={l.logbook} wide />
              ) : (
                <p className="ops-panel__sub">No logbook uploaded.</p>
              )}
            </div>
          </section>

          <section className="ops-panel" aria-labelledby="photos-h">
            <div className="ops-panel__head">
              <h2 id="photos-h" className="ops-panel__title">
                Photos
              </h2>
              <p className="ops-panel__sub">{photoLine(l.photos.length, "sale")}</p>
            </div>
            <div className="ops-photos ops-photos--top">
              {l.photos.length === 0 && <p className="ops-panel__sub">No photos on file.</p>}
              {l.photos.map((ph) => (
                <SaleFileView key={ph.id} listingId={l.id} file={ph} />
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
                <h3 className="ops-group-h">{enumWords(g)}</h3>
                {cl.items
                  .filter((i) => i.group === g)
                  .map((item, idx) => (
                    <ChecklistRow
                      key={item.id}
                      item={item}
                      index={idx}
                      saving={savingItemId === item.id}
                      locked={!open || locked}
                      onSet={onSet}
                    />
                  ))}
              </div>
            ))}
          </section>
        </div>

        <div className="ops-case-cols__side">
          <section className="ops-panel" aria-labelledby="holder-h">
            <div className="ops-panel__head">
              <h2 id="holder-h" className="ops-panel__title">
                Account holder
              </h2>
            </div>
            <dl className="ops-kv ops-panel__pad">
              <div>
                <dt>Name</dt>
                <dd>
                  <Link to={merchantHref} className="ops-review__link">
                    {l.merchant.name}
                  </Link>
                </dd>
              </div>
              <div>
                <dt>Account type</dt>
                <dd>{l.merchant.owner_type === "company" ? "Company" : "Individual"}</dd>
              </div>
              <div>
                <dt>Reviewer</dt>
                <dd>{l.assignee?.name ?? "Unassigned"}</dd>
              </div>
            </dl>
          </section>

          <section className="ops-panel" aria-labelledby="listing-h">
            <div className="ops-panel__head">
              <h2 id="listing-h" className="ops-panel__title">
                What the merchant says
              </h2>
            </div>
            <dl className="ops-kv ops-panel__pad">
              <div>
                <dt>Registration</dt>
                <dd>{l.registration}</dd>
              </div>
              <div>
                <dt>Make and model</dt>
                <dd>
                  {l.make} {l.model}
                </dd>
              </div>
              <div>
                <dt>Year</dt>
                <dd>{l.year}</dd>
              </div>
              <div>
                <dt>Financed</dt>
                <dd>{saleFinancedWords(l.encumbered)}</dd>
              </div>
              <div>
                <dt>Asking</dt>
                <dd>{saleAskingWords(l)}</dd>
              </div>
              <div>
                <dt>Mileage</dt>
                <dd>{l.mileage_km.toLocaleString("en-KE")} km</dd>
              </div>
              <div>
                <dt>Body</dt>
                <dd>{enumWords(l.body_type)}</dd>
              </div>
              <div>
                <dt>Gearbox and fuel</dt>
                <dd>
                  {enumWords(l.transmission)}, {enumWords(l.fuel)}
                </dd>
              </div>
              <div>
                <dt>Import</dt>
                <dd>{enumWords(l.import_status)}</dd>
              </div>
              <div>
                <dt>Accidents</dt>
                <dd>{enumWords(l.accident_history)}</dd>
              </div>
              <div>
                <dt>Known faults</dt>
                <dd className="ops-prewrap">{l.known_faults}</dd>
              </div>
              {l.description && (
                <div>
                  <dt>Description</dt>
                  <dd className="ops-prewrap">{l.description}</dd>
                </div>
              )}
            </dl>
          </section>
        </div>
      </div>

      {!online && <p className="ops-review__offline">{OFFLINE_ACTION_WORDS}</p>}
      <ActionDock alert={actionError} status={status} actions={actions} />

      {modal === "approve" && canApprove && (
        <ApproveModal
          title={`Approve ${title}, ${l.ref}`}
          sub="It goes live for buyers and the merchant is told."
          points={saleApprovePoints(l)}
          cta="Approve and go live"
          busy={pending}
          onClose={() => setModal(null)}
          onConfirm={() => decideMut.mutate({ action: "approve" })}
        />
      )}
      {(modal === "changes" || modal === "reject") && (
        <ReasonModal
          mode={modal}
          subject={title}
          suggestedNote={modal === "reject" ? cl.suggested_note.reject : cl.suggested_note.changes}
          hint="The merchant reads this as written."
          busy={pending}
          initialNote={drafts[modal]}
          onNoteChange={(note) => setDrafts((d) => ({ ...d, [modal]: note }))}
          onConfirm={(note) => decideMut.mutate({ action: modal === "reject" ? "reject" : "request_changes", note })}
          onClose={() => setModal(null)}
        />
      )}

      <Toast toast={toast} />
    </div>
  );
}

/** A photo, or the logbook (an image inline, a PDF as a link). Says when it can't load. */
function SaleFileView({ listingId, file, wide }: { listingId: string; file: SaleFile; wide?: boolean }): JSX.Element {
  const online = useOnline();
  const [url, setUrl] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    let made: string | null = null;
    let live = true;
    // A new file starts fresh, never showing the last one's picture or failure.
    setUrl(null);
    setGone(false);
    saleFileObjectUrl(listingId, file.id)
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
  }, [listingId, file.id]);
  const frame = wide ? "ops-photo ops-photo--wide" : "ops-photo";
  if (!url) return <span className={`${frame} ops-photo--empty`}>{gone ? "Couldn't load" : online ? "Loading" : "Offline"}</span>;
  if (!file.content_type.startsWith("image/")) {
    return (
      <a href={url} target="_blank" rel="noopener noreferrer" className="ops-review__link ops-filelink">
        <Icon name="doc" size={16} /> Open {file.original_name}
      </a>
    );
  }
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className={frame} title={`${file.original_name}, open full size`}>
      <img src={url} alt={file.original_name} />
    </a>
  );
}
