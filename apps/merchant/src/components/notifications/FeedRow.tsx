import { Link } from "react-router-dom";
import { Button, Icon } from "@cral/ui/v2";
import type { NotificationRow } from "../../lib/notifications-api.js";
import { kindIcon, whenWords } from "../../lib/notifications-view.js";
import { clean } from "../../lib/payout-view.js";
import "./notifications.css";

/**
 * One notification in the feed (Phase 7 M9b), props only. The kind is an
 * icon and a word, never colour alone; unread says "Unread" in words. The
 * API's CTA (`cta`, `cta_href`) is a link that also marks the row read;
 * an unread row has "Mark read" too. Mark read is off offline and while
 * the feed refetches. Not from a canvas file: v2 tokens.
 */
export function FeedRow({
  row,
  canMark,
  onOpen,
  onMarkRead,
}: {
  row: NotificationRow;
  /** Online, not refetching, no mark call running. */
  canMark: boolean;
  onOpen: (row: NotificationRow) => void;
  onMarkRead: (id: string) => void;
}): JSX.Element {
  const kind = kindIcon(row.kind);
  const title = clean(row.title).trim();
  return (
    <li className={row.read ? "m-nt-row" : "m-nt-row is-unread"}>
      <span className="m-nt-row__icon" aria-hidden="true">
        <Icon name={kind.icon} size={18} />
      </span>
      <div className="m-nt-row__main">
        <p className="m-nt-row__title">{title}</p>
        <p className="m-nt-row__body">{clean(row.body).trim()}</p>
        <p className="m-nt-row__meta">
          <span>{kind.word}</span>
          <span>{whenWords(row.occurred_at)}</span>
          {row.ref && <span className="m-nt-row__ref">{clean(row.ref).trim()}</span>}
          {!row.read && <span className="m-nt-row__unread">Unread</span>}
        </p>
      </div>
      {((row.cta && row.cta_href) || !row.read) && (
        <div className="m-nt-row__acts">
          {row.cta && row.cta_href && (
            <Link
              to={row.cta_href}
              className="cr-btn cr-btn--secondary cr-btn--sm"
              aria-label={`${clean(row.cta).trim()}: ${title}`}
              onClick={() => onOpen(row)}
            >
              <span className="cr-btn__face">
                <span className="cr-btn__label">{clean(row.cta).trim()}</span>
              </span>
            </Link>
          )}
          {!row.read && (
            <Button variant="ghost" size="sm" disabled={!canMark} aria-label={`Mark read: ${title}`} onClick={() => onMarkRead(row.id)}>
              Mark read
            </Button>
          )}
        </div>
      )}
    </li>
  );
}
