import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Icon, formatKes, useOnline } from "@cral/ui/v2";
import { ChecklistRow } from "../../components/console/review/ChecklistRow.js";
import { ApproveModal, NoteModal, ReasonModal } from "../../components/console/review/modals.js";
import type { CheckResult } from "../../lib/vehicles-api.js";
import {
  CONDITION_LABELS,
  assignPartsCase,
  decidePartsCase,
  fetchPartsCase,
  partsPhotoObjectUrl,
  pauseSellerParts,
  resumeSellerParts,
  setPartsCheck,
  takeDownProduct,
  type PartsCase,
} from "../../lib/parts-api.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import {
  OFFLINE_ACTION_WORDS,
  actionsLocked,
  failureOutcome,
  photoLine,
} from "../../lib/review-view.js";
import {
  partApproveBlockers,
  partCanSendBack,
  partCanTakeDown,
  partCategoryWords,
  partCheckBody,
  partDecidedWords,
  partDecisionsOpen,
  partFitments,
  partPausedWords,
  partStatusView,
  partTrustPoints,
  partTrustWords,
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
type Modal = null | "approve" | "changes" | "reject" | "take_down" | "pause";

const GREEN = "var(--cr-verified)";
const AMBER = "var(--cr-pending)";
const SUBMITTED = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Africa/Nairobi",
});

/**
 * One parts product case (Phase 5 PT5 - docs/decisions/parts.md).
 * Checklist-first on the shared review engine: the reviewer looks at the
 * photos against the listing and answers every check. Also takes a product
 * down, and pauses or lifts the pause on the seller's parts. Shows the
 * commission in shillings (Ops only; never a percentage).
 *
 * Phase 7 O2c2: on `@cral/ui/v2` in the outlet case's idiom (O2c). Not
 * from a canvas or preview screen. Same calls, payloads and query keys as
 * v1. Approve now asks first in a confirm sheet (owner's call, O2 plan).
 * Decisions, answers, take down and the pause are off offline and while
 * any action is on its way, a check save included. A failed one closes
 * the sheet, shows the API's words only for an explained 4xx in the dock's
 * one alert, then re-reads the case and the list.
 */
export function Case(): JSX.Element {
  const { productId } = useParams<{ productId: string }>();
  const qc = useQueryClient();
  const online = useOnline();
  const key = ["admin", "parts", productId];
  const {
    data: p,
    error,
    isError,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: key,
    queryFn: () => fetchPartsCase(productId!),
    enabled: !!productId,
  });
  usePageTitle(p ? p.title : "Parts product");

  const [modal, setModal] = useState<Modal>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; dot: string } | null>(null);
  // The words typed in a note sheet, kept here so a failure that closes
  // the sheet loses nothing: it reopens with them. Cleared on success.
  const [drafts, setDrafts] = useState<Partial<Record<"changes" | "reject" | "take_down" | "pause", string | undefined>>>({});
  const keepDraft = (m: "changes" | "reject" | "take_down" | "pause") => (note: string) =>
    setDrafts((d) => ({ ...d, [m]: note }));
  const headingRef = useRef<HTMLHeadingElement>(null);
  // The dock's buttons are gone or changed after a decision: focus goes to the heading.
  const focusHeading = () => window.setTimeout(() => headingRef.current?.focus(), 0);

  useEffect(() => {
    setModal(null);
    setActionError(null);
    setDrafts({});
  }, [productId]);

  // One toast timer at a time, cleared on a new toast and on leaving.
  const toastTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(toastTimer.current), []);
  const flash = (text: string, dot = GREEN) => {
    window.clearTimeout(toastTimer.current);
    setToast({ text, dot });
    toastTimer.current = window.setTimeout(() => setToast(null), 3600);
  };
  const reReadList = () => void qc.invalidateQueries({ queryKey: ["admin", "parts", "list"] });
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
  const onDone = (updated: PartsCase) => {
    qc.setQueryData(key, updated);
    reReadList();
  };
  // v1's refresh after the seller pause: the case and every parts list.
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["admin", "parts"] });
    setModal(null);
  };

  const checkMut = useMutation({
    mutationFn: (v: Parameters<typeof setPartsCheck>[1]) => setPartsCheck(productId!, v),
    onMutate: () => setActionError(null),
    onSuccess: onDone,
    onError: failed,
  });
  const assignMut = useMutation({
    mutationFn: () => assignPartsCase(productId!),
    onMutate: () => setActionError(null),
    onSuccess: (u) => {
      onDone(u);
      flash(`${u.title} is in your queue.`, "var(--cr-review)");
    },
    onError: failed,
  });
  const decideMut = useMutation({
    mutationFn: (v: { action: Action; note?: string }) =>
      decidePartsCase(productId!, v.action, v.note),
    onMutate: () => setActionError(null),
    onSuccess: (u, v) => {
      onDone(u);
      setModal(null);
      setDrafts({});
      focusHeading();
      flash(
        v.action === "approve"
          ? `${u.title} is on sale. The seller has been told.`
          : v.action === "request_changes"
            ? "Changes sent - the seller has been told."
            : `${u.title} rejected. The seller has been told.`,
        v.action === "approve" ? GREEN : AMBER,
      );
    },
    onError: failed,
  });
  const takeDownMut = useMutation({
    mutationFn: (text: string) => takeDownProduct(productId!, text),
    onMutate: () => setActionError(null),
    onSuccess: (u) => {
      onDone(u);
      setModal(null);
      setDrafts((d) => ({ ...d, take_down: undefined }));
      focusHeading();
      flash(`${u.title} is taken down. The seller has been told.`, AMBER);
    },
    onError: failed,
  });
  const pauseMut = useMutation({
    mutationFn: (text: string) => pauseSellerParts(p!.merchant.id, text),
    onMutate: () => setActionError(null),
    onSuccess: () => {
      refresh();
      setDrafts((d) => ({ ...d, pause: undefined }));
      flash("The seller's parts are paused.", AMBER);
    },
    onError: failed,
  });
  const resumeMut = useMutation({
    mutationFn: () => resumeSellerParts(p!.merchant.id),
    onMutate: () => setActionError(null),
    onSuccess: () => {
      refresh();
      flash("The pause on the seller's parts is lifted.");
    },
    onError: failed,
  });

  const pending =
    checkMut.isPending ||
    assignMut.isPending ||
    decideMut.isPending ||
    takeDownMut.isPending ||
    pauseMut.isPending ||
    resumeMut.isPending;
  // Every answer and every action lock while anything is in flight, a
  // check save included: two saves could land out of order and the later
  // response would overwrite the newer case (O2c review).
  const locked = actionsLocked({ online, pending });
  // The pause and its lift also wait for the re-read after one lands, so
  // the button can't offer the old state (pause twice, lift twice).
  const sellerLocked = locked || isFetching;

  if (!p) {
    return (
      <CaseLoadState
        heading="Parts product review"
        backTo="/parts"
        backLabel="Back to parts"
        missing="This product isn't waiting for review, or the link is wrong."
        error={error}
        isError={isError}
        online={online}
        onRetry={() => void refetch()}
      />
    );
  }

  const open = partDecisionsOpen(p.status);
  const cl = p.checklist;
  const blockers = partApproveBlockers(p);
  const canApprove = open && blockers.length === 0;
  const canSendBack = partCanSendBack(p);
  const groups = [...new Set(cl.items.map((i) => i.group))];
  const savingItemId = checkMut.isPending ? (checkMut.variables?.item_id ?? null) : null;
  const onSet = (itemId: string, result: CheckResult, note?: string) =>
    checkMut.mutate(partCheckBody(itemId, result, note));
  const merchantHref = `/merchants/${p.merchant.id}`;
  const decided = open ? null : partDecidedWords(p.status, p.title, p.merchant.name);
  const paused = p.merchant.parts_paused;

  const status = open ? (
    <>
      <p className="ops-dock__words">
        {cl.checked} of {cl.total} checks answered{cl.flagged ? `, ${cl.flagged} flagged` : ""}
      </p>
      <p className="ops-panel__sub">
        {canApprove ? "Ready to approve." : `Approve needs: ${blockers.join(", ")}.`}
      </p>
    </>
  ) : (
    <p className="ops-dock__words">{decided ?? "Not in review."}</p>
  );
  const canTakeDown = partCanTakeDown(p.status);
  const actions =
    open || canTakeDown ? (
      <>
        {canTakeDown && (
          <Button variant="danger" disabled={locked} onClick={() => setModal("take_down")}>
            Take down
          </Button>
        )}
        {open && (
          <>
            <Button
              variant="danger"
              disabled={!canSendBack || locked}
              onClick={() => setModal("reject")}
            >
              Reject
            </Button>
            <Button
              variant="secondary"
              disabled={!canSendBack || locked}
              onClick={() => setModal("changes")}
            >
              Request changes
            </Button>
            <Button
              variant="primary"
              icon="check"
              disabled={!canApprove || locked}
              onClick={() => setModal("approve")}
            >
              Approve and put on sale
            </Button>
          </>
        )}
      </>
    ) : undefined;

  return (
    <div className="ops-review">
      <CaseBack to="/parts" label="Back to parts" />
      <StaleLine
        online={online}
        refreshFailed={isError}
        fetching={isFetching}
        onRetry={() => void refetch()}
      />

      <header className="ops-review__card ops-case-head">
        <div className="ops-case-head__main">
          <div className="ops-case-head__tags">
            <StatusChip view={partStatusView(p)} />
          </div>
          <h1 ref={headingRef} tabIndex={-1} className="cr-title ops-review__h">
            {p.title}
          </h1>
          <p className="cr-muted ops-case-head__facts">
            {partCategoryWords(p.category)}
            {p.brand ? `, ${p.brand}` : ""}
          </p>
        </div>
        <div className="ops-case-head__side">
          {p.submitted_at && (
            <p className="cr-muted ops-case-head__date">
              Submitted{" "}
              <time dateTime={p.submitted_at}>{SUBMITTED.format(new Date(p.submitted_at))}</time>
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

      {!p.merchant.approved && (
        <div className="ops-callout ops-tone--pending ops-review__gap">
          <p className="ops-callout__title">
            <Icon name="alert" size={16} /> The seller's account isn't approved yet.
          </p>
          <Link to={merchantHref} className="ops-review__link">
            Review the account
          </Link>
        </div>
      )}
      {paused && (
        <p className="ops-callout ops-tone--rejected ops-review__gap">{partPausedWords(paused)}</p>
      )}
      {p.open_reports > 0 && (
        <div className="ops-callout ops-tone--rejected ops-review__gap">
          <p className="ops-callout__title">
            <Icon name="alert" size={16} /> {p.open_reports} open{" "}
            {p.open_reports === 1 ? "report" : "reports"} from customers.
          </p>
          <Link to="/parts/reports" className="ops-review__link">
            Open reports
          </Link>
        </div>
      )}
      {p.reviewer_note && !open && (
        <p className="ops-callout ops-tone--pending ops-review__gap">
          Last note to the seller: {p.reviewer_note}
        </p>
      )}

      <div className="ops-case-cols">
        <div className="ops-case-cols__work">
          <section className="ops-panel" aria-labelledby="photos-h">
            <div className="ops-panel__head">
              <h2 id="photos-h" className="ops-panel__title">
                Photos
              </h2>
              <p className="ops-panel__sub">{photoLine(p.photos.length, "part")}</p>
            </div>
            <div className="ops-photos ops-photos--top">
              {p.photos.length === 0 && <p className="ops-panel__sub">No photos on file.</p>}
              {p.photos.map((ph) => (
                <Photo key={ph.id} productId={p.id} photoId={ph.id} alt={ph.original_name} />
              ))}
            </div>
          </section>

          <section className="ops-panel" aria-labelledby="listing-h">
            <div className="ops-panel__head">
              <h2 id="listing-h" className="ops-panel__title">
                What the seller says
              </h2>
            </div>
            <dl className="ops-kv ops-panel__pad">
              <div>
                <dt>Fits</dt>
                <dd>
                  {partFitments(p).length > 0 ? (
                    <ul className="ops-plainlist">
                      {partFitments(p).map((f) => (
                        <li key={f}>{f}</li>
                      ))}
                    </ul>
                  ) : (
                    "None listed"
                  )}
                </dd>
              </div>
              <div>
                <dt>Condition</dt>
                <dd>{CONDITION_LABELS[p.condition] ?? p.condition}</dd>
              </div>
              <div>
                <dt>Description</dt>
                <dd className="ops-prewrap">{p.description}</dd>
              </div>
            </dl>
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
                <h3 className="ops-group-h">{g.charAt(0).toUpperCase() + g.slice(1)}</h3>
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
          <section className="ops-panel" aria-labelledby="details-h">
            <div className="ops-panel__head">
              <h2 id="details-h" className="ops-panel__title">
                Details
              </h2>
            </div>
            <dl className="ops-kv ops-panel__pad">
              <div>
                <dt>Price</dt>
                <dd>{formatKes(p.price.amount)}</dd>
              </div>
              <div>
                <dt>Commission (Ops only)</dt>
                <dd>{formatKes(p.commission.amount)}</dd>
              </div>
              <div>
                <dt>Stock</dt>
                <dd>
                  {p.stock.available} available of {p.stock.on_hand}
                </dd>
              </div>
              <div>
                <dt>Ships from</dt>
                <dd>{p.outlet ? `${p.outlet.name}, ${p.outlet.county}` : "None"}</dd>
              </div>
              <div>
                <dt>SKU</dt>
                <dd>{p.sku ?? "None"}</dd>
              </div>
              <div>
                <dt>OEM numbers</dt>
                <dd>{p.oem_numbers.join(", ") || "None"}</dd>
              </div>
              <div>
                <dt>Reviewer</dt>
                <dd>{p.assignee?.name ?? "Unassigned"}</dd>
              </div>
            </dl>
          </section>

          <section className="ops-panel" aria-labelledby="seller-h">
            <div className="ops-panel__head">
              <h2 id="seller-h" className="ops-panel__title">
                Seller
              </h2>
            </div>
            <dl className="ops-kv ops-panel__pad">
              <div>
                <dt>Name</dt>
                <dd>
                  <Link to={merchantHref} className="ops-review__link">
                    {p.merchant.name}
                  </Link>
                </dd>
              </div>
              <div>
                <dt>First products</dt>
                <dd>{partTrustWords(p.merchant.parts_approved_products)}</dd>
              </div>
              <div>
                <dt>Taken down before</dt>
                <dd>{p.merchant.parts_taken_down}</dd>
              </div>
            </dl>
            <div className="ops-panel__pad">
              {paused ? (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={sellerLocked}
                  loading={resumeMut.isPending}
                  onClick={() => resumeMut.mutate()}
                >
                  Lift the pause on this seller's parts
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={sellerLocked}
                  onClick={() => setModal("pause")}
                >
                  Pause this seller's parts
                </Button>
              )}
            </div>
          </section>
        </div>
      </div>

      {!online && <p className="ops-review__offline">{OFFLINE_ACTION_WORDS}</p>}
      <ActionDock alert={actionError} status={status} actions={actions} />

      {modal === "approve" && canApprove && (
        <ApproveModal
          title={`Approve ${p.title}`}
          sub="It goes on sale and the seller is told."
          points={[
            "Every check passed and the seller's account is approved.",
            `On sale at ${formatKes(p.price.amount)}.`,
            ...partTrustPoints(p.merchant.name, p.merchant.parts_approved_products),
          ]}
          cta="Approve and put on sale"
          busy={pending}
          onClose={() => setModal(null)}
          onConfirm={() => decideMut.mutate({ action: "approve" })}
        />
      )}
      {(modal === "changes" || modal === "reject") && (
        <ReasonModal
          mode={modal}
          subject={p.title}
          suggestedNote={modal === "reject" ? cl.suggested_note.reject : cl.suggested_note.changes}
          hint="The seller reads this as written."
          busy={pending}
          initialNote={drafts[modal]}
          onNoteChange={keepDraft(modal)}
          onConfirm={(note) =>
            decideMut.mutate({ action: modal === "reject" ? "reject" : "request_changes", note })
          }
          onClose={() => setModal(null)}
        />
      )}
      {modal === "take_down" && (
        <NoteModal
          title={`Take down ${p.title}`}
          sub="It comes off the store for good and the seller can't relist it. Open reports on it close. The seller reads your note."
          label="What the seller reads"
          cta="Take down"
          busy={pending}
          initialNote={drafts.take_down}
          onNoteChange={keepDraft("take_down")}
          onConfirm={(note) => takeDownMut.mutate(note)}
          onClose={() => setModal(null)}
        />
      )}
      {modal === "pause" && (
        <NoteModal
          title={`Pause all of ${p.merchant.name}'s parts`}
          sub="Every product on sale is paused and the seller can't put any back until you lift it. The seller reads your note."
          label="What the seller reads"
          cta="Pause parts"
          busy={pending}
          initialNote={drafts.pause}
          onNoteChange={keepDraft("pause")}
          onConfirm={(note) => pauseMut.mutate(note)}
          onClose={() => setModal(null)}
        />
      )}

      <Toast toast={toast} />
    </div>
  );
}

function Photo({
  productId,
  photoId,
  alt,
}: {
  productId: string;
  photoId: string;
  alt: string;
}): JSX.Element {
  const online = useOnline();
  const [url, setUrl] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    let made: string | null = null;
    let live = true;
    partsPhotoObjectUrl(productId, photoId)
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
  }, [productId, photoId]);
  if (!url)
    return (
      <span className="ops-photo ops-photo--empty">
        {gone ? "Couldn't load" : online ? "Loading" : "Offline"}
      </span>
    );
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="ops-photo"
      title={`${alt}, open full size`}
    >
      <img src={url} alt={alt} />
    </a>
  );
}
