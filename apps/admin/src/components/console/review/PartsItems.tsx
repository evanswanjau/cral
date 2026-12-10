import { useEffect, useId, useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@cral/ui/v2";
import {
  PARTS_REPORT_REASON_LABELS,
  type AdminPartsReview,
  type PartsReport,
} from "../../../lib/parts-api.js";
import { PRODUCT_STATUS_VIEW } from "../../../lib/queue-view.js";
import { canConfirm } from "../../../lib/review-view.js";
import {
  ratingWords,
  reportCanTakeDown,
  reportHandledWords,
  reportNoteRequired,
  reviewCanRemove,
  type ReportAction,
} from "../../../lib/review-cases.js";
import { StatusChip } from "./CaseParts.js";

/**
 * One reported product and one parts review, for the parts Reports and
 * Reviews pages (Phase 7 O2c2). Props only, no data hooks, so each renders
 * in a test. Not from a canvas or preview screen: `@cral/ui/v2` and its
 * tokens, classes `ops-item*` in `apps/admin/src/index.css`. The page holds
 * the one alert region; a failure leaves the open note as it was.
 */

const SHORT_DATE = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "Africa/Nairobi",
});

const ACTION_WORDS: Record<ReportAction, { open: string; send: string; label: string }> = {
  dismiss: { open: "Dismiss", send: "Dismiss report", label: "Internal note (optional)" },
  take_down: {
    open: "Take down",
    send: "Take down product",
    label: "What the seller reads (required)",
  },
};

export function ReportItem({
  r,
  acting,
  off,
  pending,
  online,
  onOpen,
  onCancel,
  onSend,
}: {
  r: PartsReport;
  /** The note open on this report, if any. */
  acting: ReportAction | null;
  /** Every action off: offline, or any action on the page on its way. */
  off: boolean;
  /** This report's own action is on its way. */
  pending: boolean;
  online: boolean;
  onOpen: (action: ReportAction) => void;
  onCancel: () => void;
  onSend: (action: ReportAction, note: string) => void;
}): JSX.Element {
  const [note, setNote] = useState("");
  const noteId = useId();
  const dismissId = useId();
  const takeDownId = useId();
  // A closed note starts empty next time (sent, or cancelled).
  useEffect(() => {
    if (!acting) setNote("");
  }, [acting]);
  const canSend = acting
    ? canConfirm({ pending: off, online, note, noteRequired: reportNoteRequired(acting) })
    : false;
  const reported = `${r.product.merchant_name}, reported ${SHORT_DATE.format(new Date(r.created_at))}${r.reporter_name ? ` by ${r.reporter_name}` : ""}`;

  return (
    <li className="ops-item">
      <div className="ops-item__head">
        <div>
          <h2 className="ops-item__title">
            <Link to={`/parts/${r.product.id}`} className="ops-review__link">
              {r.product.title}
            </Link>
          </h2>
          <p className="ops-item__sub">{reported}</p>
        </div>
        <StatusChip view={PRODUCT_STATUS_VIEW[r.product.status]} />
      </div>
      <p className="ops-item__reason">{PARTS_REPORT_REASON_LABELS[r.reason] ?? r.reason}</p>
      {r.details && <p className="ops-item__body">{r.details}</p>}

      {r.status !== "open" ? (
        <p className="ops-item__sub">{reportHandledWords(r)}</p>
      ) : acting ? (
        <div className="ops-item__form">
          <label className="ops-label" htmlFor={noteId}>
            {ACTION_WORDS[acting].label}
          </label>
          <textarea
            id={noteId}
            autoFocus
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="ops-textarea ops-textarea--short"
          />
          <div className="ops-docline__formacts">
            <Button
              variant="ghost"
              size="sm"
              disabled={pending}
              onClick={() => {
                const back = acting === "dismiss" ? dismissId : takeDownId;
                onCancel();
                // Back to the button that opened the note.
                window.setTimeout(() => document.getElementById(back)?.focus(), 0);
              }}
            >
              Cancel
            </Button>
            <Button
              variant={acting === "dismiss" ? "secondary" : "danger"}
              size="sm"
              disabled={!canSend}
              loading={pending}
              onClick={() => onSend(acting, note)}
            >
              {ACTION_WORDS[acting].send}
            </Button>
          </div>
        </div>
      ) : (
        <div className="ops-item__acts">
          <Button
            id={dismissId}
            variant="secondary"
            size="sm"
            disabled={off}
            aria-label={`Dismiss the report on ${r.product.title}`}
            onClick={() => onOpen("dismiss")}
          >
            Dismiss
          </Button>
          {reportCanTakeDown(r.product.status) && (
            <Button
              id={takeDownId}
              variant="danger"
              size="sm"
              disabled={off}
              aria-label={`Take down ${r.product.title}`}
              onClick={() => onOpen("take_down")}
            >
              Take down
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

export function ReviewItem({
  r,
  removing,
  off,
  pending,
  online,
  onOpen,
  onCancel,
  onSend,
}: {
  r: AdminPartsReview;
  /** The reason field is open on this review. */
  removing: boolean;
  off: boolean;
  pending: boolean;
  online: boolean;
  onOpen: () => void;
  onCancel: () => void;
  onSend: (note: string) => void;
}): JSX.Element {
  const [note, setNote] = useState("");
  const noteId = useId();
  const openId = useId();
  useEffect(() => {
    if (!removing) setNote("");
  }, [removing]);
  const canSend = !off && online && reviewCanRemove(note);

  return (
    <li className="ops-item">
      <h2 className="ops-item__title">
        <Link to={`/parts/${r.product.id}`} className="ops-review__link">
          {r.product.title}
        </Link>
      </h2>
      <p className="ops-item__sub">
        {ratingWords(r.rating)},{" "}
        <time dateTime={r.created_at}>{SHORT_DATE.format(new Date(r.created_at))}</time>
      </p>
      {r.body && <p className="ops-item__body">{r.body}</p>}
      {r.removed_note && <p className="ops-item__sub">Removed: {r.removed_note}</p>}
      {r.status === "visible" &&
        (removing ? (
          <div className="ops-item__form">
            <label className="ops-label" htmlFor={noteId}>
              Why it's removed (at least 3 characters)
            </label>
            <textarea
              id={noteId}
              autoFocus
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="ops-textarea ops-textarea--short"
            />
            <div className="ops-docline__formacts">
              <Button
                variant="ghost"
                size="sm"
                disabled={pending}
                onClick={() => {
                  onCancel();
                  window.setTimeout(() => document.getElementById(openId)?.focus(), 0);
                }}
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={!canSend}
                loading={pending}
                onClick={() => onSend(note)}
              >
                Remove review
              </Button>
            </div>
          </div>
        ) : (
          <div className="ops-item__acts">
            <Button
              id={openId}
              variant="danger"
              size="sm"
              disabled={off}
              aria-label={`Remove as abuse: the review on ${r.product.title}`}
              onClick={onOpen}
            >
              Remove as abuse
            </Button>
          </div>
        ))}
    </li>
  );
}
