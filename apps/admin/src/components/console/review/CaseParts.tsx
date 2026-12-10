import { useEffect, useId, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Button, EmptyState, ErrorState, Icon, OfflineState, Skeleton, type IconName } from "@cral/ui/v2";
import { ApiClientError } from "../../../lib/api.js";
import type { StatusView } from "../../../lib/queue-view.js";
import { canConfirm, staleLine } from "../../../lib/review-view.js";

/**
 * The pieces the driver, outlet and renter review pages share (Phase 7
 * O2c), on `@cral/ui/v2`, in the vehicle case's idiom (O2a). Not from a
 * canvas or preview screen. Props only, no data hooks, so each renders in
 * a test.
 */

/** The way back to a list: always on, whatever is pending. */
export function CaseBack({ to, label }: { to: string; label: string }): JSX.Element {
  return (
    <Link to={to} className="ops-review__back">
      <Icon name="chevron-left" size={18} />
      {label}
    </Link>
  );
}

/**
 * A case page with nothing to show yet: a 404 says it isn't in the queue
 * with a way back; a 403 says this account can't open it; offline, a
 * failure and loading each get their v2 state.
 * One h1 (hidden), so the page still has its heading.
 */
export function CaseLoadState({
  heading,
  backTo,
  backLabel,
  missingTitle = "That isn't in the queue",
  missing,
  errorNoun = "that case",
  error,
  isError,
  online,
  onRetry,
}: {
  heading: string;
  backTo: string;
  backLabel: string;
  /** The 404's title; a queue case says it isn't in the queue. */
  missingTitle?: string | undefined;
  /** "This driver isn't waiting for review, or the link is wrong." */
  missing: string;
  /** What didn't load, when it isn't a case ("that payout"). */
  errorNoun?: string | undefined;
  error: unknown;
  isError: boolean;
  online: boolean;
  onRetry: () => void;
}): JSX.Element {
  const notFound = error instanceof ApiClientError && error.status === 404;
  let body: JSX.Element;
  if (notFound) {
    body = (
      <div className="ops-review__card">
        <EmptyState
          title={missingTitle}
          action={
            <Link to={backTo} className="ops-review__link">
              {backLabel}
            </Link>
          }
        >
          {missing}
        </EmptyState>
      </div>
    );
  } else if (error instanceof ApiClientError && error.status === 403) {
    body = (
      <div className="ops-review__card">
        <EmptyState title="Your account can't open this">Ask the owner if you need it.</EmptyState>
      </div>
    );
  } else if (!online) body = <OfflineState onRetry={onRetry} />;
  else if (isError) body = <ErrorState title={`Couldn't load ${errorNoun}`} onRetry={onRetry} />;
  else
    body = (
      <div className="ops-review__skel" role="status" aria-busy="true" aria-label="Loading the case">
        <Skeleton h={140} r={12} />
        <Skeleton h={220} r={12} />
      </div>
    );
  return (
    <div className="ops-review">
      <CaseBack to={backTo} label={backLabel} />
      <h1 className="cr-visually-hidden">{heading}</h1>
      {body}
    </div>
  );
}

/** The O1 stale line over cached data, with a retry while online. */
export function StaleLine({
  online,
  refreshFailed,
  fetching,
  onRetry,
}: {
  online: boolean;
  refreshFailed: boolean;
  fetching: boolean;
  onRetry: () => void;
}): JSX.Element | null {
  const stale = staleLine({ online, refreshFailed });
  if (!stale) return null;
  return (
    <p className="ops-review__stale">
      <span>{stale}</span>
      {online && (
        <Button variant="secondary" size="md" icon="refresh" onClick={onRetry} disabled={fetching}>
          Try again
        </Button>
      )}
    </p>
  );
}

/**
 * The sticky foot of a case with no checklist dock (drivers, outlets):
 * the page's one `role="alert"` region, a notice, where the case stands
 * and its actions. Same frame as the vehicle case's `DecisionDock`.
 */
export function ActionDock({
  alert,
  notice,
  status,
  actions,
}: {
  alert: string | null;
  notice?: ReactNode;
  status: ReactNode;
  actions?: ReactNode;
}): JSX.Element {
  return (
    <div className="ops-dock-wrap">
      <div className="ops-review__alert" role="alert">
        {alert && (
          <p>
            <Icon name="alert" size={16} /> {alert}
          </p>
        )}
      </div>
      <section className="ops-dock" aria-label="Decision">
        {notice && <div className="ops-dock__notice">{notice}</div>}
        <div className="ops-dock__row">
          <div className="ops-dock__status">{status}</div>
          {actions && <div className="ops-dock__acts">{actions}</div>}
        </div>
      </section>
    </div>
  );
}

const LINE_ICON: Record<"verified" | "rejected" | "pending" | "neutral", IconName> = {
  verified: "check",
  rejected: "x",
  pending: "clock",
  neutral: "doc",
};

/**
 * One document on a driver or renter file: its state in words, Open scan,
 * and (unless the account decides it) Accept and an inline Reject with
 * the note the reader gets, quoted as written. Accept is pressed when the
 * document is accepted; Reject says whether its note is open.
 */
export function DocLineRow({
  label,
  words,
  tone,
  hasFile,
  onOpenScan,
  decide,
}: {
  label: string;
  words: string;
  tone: "verified" | "rejected" | "pending" | "neutral";
  hasFile: boolean;
  onOpenScan: () => Promise<void>;
  /** Left out where the document is decided elsewhere (the account's own). */
  decide?: {
    state: string;
    /** Accept and Reject off: `docDecisionOff`. */
    off: boolean;
    /** This line's own decision on its way, if any. */
    pending: "accept" | "reject" | null;
    online: boolean;
    /** The inline reject form is open. */
    rejecting: boolean;
    /** Who reads the note, for its label. */
    reader: string;
    onAccept: () => void;
    onRejectOpen: () => void;
    onRejectCancel: () => void;
    onRejectSend: (note: string) => void;
  };
}): JSX.Element {
  const [note, setNote] = useState("");
  const [scanGone, setScanGone] = useState(false);
  const noteId = useId();
  const rejectId = useId();
  const open = decide?.rejecting ?? false;
  // A closed form starts empty next time (sent, or cancelled).
  useEffect(() => {
    if (!open) setNote("");
  }, [open]);
  const accepted = decide?.state === "ok";
  const rejected = decide?.state === "rejected";
  const canSend = decide ? canConfirm({ pending: decide.off, online: decide.online, note, noteRequired: true }) : false;
  return (
    <li className={rejected ? "ops-docline is-rejected" : "ops-docline"}>
      <div className="ops-docline__row">
        <span className={`ops-docline__icon ops-tone--${tone}`} aria-hidden="true">
          <Icon name={LINE_ICON[tone]} size={16} />
        </span>
        <div className="ops-docline__text">
          <h3 className="ops-docline__label">{label}</h3>
          <p className={`ops-docline__words ops-docline__words--${tone}`}>{words}</p>
          {scanGone && <p className="ops-docline__words ops-docline__words--rejected">This file couldn't be opened.</p>}
        </div>
        <div className="ops-docline__acts">
          <Button
            variant="secondary"
            size="sm"
            icon="eye"
            disabled={!hasFile}
            aria-label={`Open scan: ${label}`}
            onClick={() => {
              setScanGone(false);
              onOpenScan().catch(() => setScanGone(true));
            }}
          >
            Open scan
          </Button>
          {decide && (
            <>
              <Button
                variant="secondary"
                size="sm"
                icon="check"
                aria-pressed={accepted}
                aria-label={`Accept: ${label}`}
                disabled={decide.off}
                loading={decide.pending === "accept"}
                onClick={decide.onAccept}
              >
                Accept
              </Button>
              <Button
                variant="secondary"
                size="sm"
                icon="x"
                id={rejectId}
                aria-expanded={decide.rejecting}
                aria-label={`Reject: ${label}`}
                disabled={decide.off}
                onClick={decide.rejecting ? decide.onRejectCancel : decide.onRejectOpen}
              >
                Reject
              </Button>
            </>
          )}
        </div>
      </div>
      {decide?.rejecting && (
        <div className="ops-docline__form">
          <label className="ops-label" htmlFor={noteId}>
            What the {decide.reader} reads, quoted as written
          </label>
          <textarea
            id={noteId}
            autoFocus
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Say what is wrong with the file, plainly."
            className="ops-textarea ops-textarea--short"
          />
          <div className="ops-docline__formacts">
            <Button
              variant="ghost"
              size="sm"
              disabled={decide.pending === "reject"}
              onClick={() => {
                decide.onRejectCancel();
                // Back to the Reject button that opened the note.
                document.getElementById(rejectId)?.focus();
              }}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              disabled={!canSend}
              loading={decide.pending === "reject"}
              onClick={() => decide.onRejectSend(note.trim())}
            >
              Send rejection
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

const STATUS_ICON: Record<StatusView["tone"], IconName> = {
  pending: "clock",
  review: "eye",
  verified: "check",
  rejected: "x",
  neutral: "more",
};

/** A case's status as icon and word on its tint (the lists' `StatusView`); never the paid `boosted` tone. */
export function StatusChip({ view }: { view: StatusView }): JSX.Element {
  return (
    <span className={`ops-chip ops-tone--${view.tone}`}>
      <Icon name={STATUS_ICON[view.tone]} size={14} />
      {view.label}
    </span>
  );
}
