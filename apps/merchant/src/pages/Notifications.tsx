import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button, Chip, ChipRow, EmptyState, ErrorState, OfflineState, Skeleton, SlowBar, useOnline } from "@cral/ui/v2";
import { FeedRow } from "../components/notifications/FeedRow.js";
import { useToast } from "../components/portal/Toast.js";
import {
  FILTER_LABEL,
  FILTER_ORDER,
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useNotificationPages,
  useNotificationPreferences,
  type NotificationFilter,
  type NotificationListResult,
  type NotificationRow,
} from "../lib/notifications-api.js";
import {
  FEED_LEDE,
  channelWords,
  dayGroups,
  feedEmpty,
  feedFoot,
  firstPage,
  urgentRow,
  urgentWords,
} from "../lib/notifications-view.js";
import { apiWords } from "../lib/parts-orders-view.js";
import { useProfile } from "../lib/settings-api.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { useSlow } from "../lib/use-slow.js";
import "../components/vehicles/vehicles.css";
import "../components/notifications/notifications.css";

const GREEN = "#57D69E";
const RED = "#D81E32";

/**
 * Notifications on v2 (Phase 7 M9b). Every page through the cursor (v1
 * read the first 25); filter counts, the unread total and the urgent row
 * from page one only (the API counts the whole feed). Same calls as v1:
 * `POST /merchant/notifications/:id/read` when a row is opened or marked,
 * `POST /merchant/notifications/read-all`; both refresh the feed and the
 * nav badge (`["notifications"]`, `["notifications-unread"]`). Mark and
 * "Show more" are off offline and while the feed refetches. SMS is
 * claimed only with a verified phone. Not from a canvas file: v2 tokens.
 */
export function Notifications(): JSX.Element {
  usePageTitle("Notifications");
  const navigate = useNavigate();
  const toast = useToast();
  const online = useOnline();
  const [filter, setFilter] = useState<NotificationFilter>("all");

  const q = useNotificationPages(filter);
  const { data: prefs } = useNotificationPreferences();
  const { data: profile } = useProfile();
  const markRead = useMarkNotificationRead();
  const markAll = useMarkAllNotificationsRead();
  const loading = !q.data && q.fetchStatus === "fetching";
  const slow = useSlow(loading);

  // Page one's counts, unread and urgent, kept across a filter change so
  // the chips and the urgent row don't blank while the new filter loads.
  const lastFirst = useRef<NotificationListResult | null>(null);
  const fresh = firstPage(q.data?.pages);
  if (fresh) lastFirst.current = fresh;
  const first = fresh ?? lastFirst.current;
  const rows = q.data?.pages.flatMap((p) => p.data) ?? [];
  const urgent = urgentRow(first, rows);
  const refetching = q.isFetching && !q.isFetchingNextPage;
  const canMark = online && !refetching && !markRead.isPending && !markAll.isPending;

  function onMarkRead(id: string): void {
    markRead.mutate(id, { onError: (e) => toast(apiWords(e, "That wasn't marked read. Try again."), RED) });
  }

  /** Following a row's link marks it read, as v1 did (only when the call can go). */
  function onOpen(row: NotificationRow): void {
    if (!row.read && online) markRead.mutate(row.id);
  }

  function onMarkAll(): void {
    markAll.mutate(undefined, {
      onSuccess: () => toast("All notifications marked read.", GREEN),
      onError: (e) => toast(apiWords(e, "They weren't marked read. Try again."), RED),
    });
  }

  let body: JSX.Element;
  if (!q.data) {
    if (loading && online) {
      body = (
        <>
          {slow && <SlowBar />}
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} h={72} r={12} />
          ))}
        </>
      );
    } else if (online && !q.isPending) {
      body = <ErrorState onRetry={() => void q.refetch()} />;
    } else {
      body = <OfflineState onRetry={() => void q.refetch()} />;
    }
  } else if (rows.length === 0) {
    const empty = feedEmpty(filter);
    body = <EmptyState title={empty.title}>{empty.body}</EmptyState>;
  } else {
    body = (
      <>
        {dayGroups(rows).map((g) => (
          <section key={g.label} aria-label={g.label}>
            <h2 className="m-nt-group">{g.label}</h2>
            <ul className="m-nt-list">
              {g.rows.map((row) => (
                <FeedRow key={row.id} row={row} canMark={canMark} onOpen={onOpen} onMarkRead={onMarkRead} />
              ))}
            </ul>
          </section>
        ))}
        {q.isFetchNextPageError && (
          <p className="m-vh__error" role="alert">
            Couldn't load more. Try again.
          </p>
        )}
        {q.hasNextPage && (
          <Button
            variant="secondary"
            className="m-vh__more"
            loading={q.isFetchingNextPage}
            disabled={!online || refetching}
            onClick={() => void q.fetchNextPage()}
          >
            Show more
          </Button>
        )}
        <p className="m-vh__muted">{feedFoot(rows.length, first?.counts[filter])}</p>
      </>
    );
  }

  return (
    <div className="m-vh m-nt" aria-busy={loading || undefined}>
      <header className="m-vh__head">
        <div>
          <h1 className="cr-title m-vh__h">Notifications</h1>
          <p className="m-vh__muted">{FEED_LEDE}</p>
        </div>
        <Button variant="secondary" loading={markAll.isPending} disabled={!canMark || !first?.unread} onClick={onMarkAll}>
          Mark all read
        </Button>
      </header>
      {!online && q.data && (
        <p className="m-vh__offline" role="status">
          You're offline. This is what we last saw.
        </p>
      )}

      {urgent && (
        <section className="m-nt-urgent" aria-label="Unread">
          <div className="m-nt-urgent__words">
            <p className="m-nt-urgent__title">{urgentWords(urgent).title}</p>
            <p className="m-nt-urgent__body">{urgentWords(urgent).body}</p>
          </div>
          {urgent.cta && urgent.cta_href ? (
            <Button
              size="sm"
              onClick={() => {
                onOpen(urgent);
                navigate(urgent.cta_href as string);
              }}
            >
              {urgent.cta}
            </Button>
          ) : (
            <Button size="sm" variant="secondary" disabled={!canMark} onClick={() => onMarkRead(urgent.id)}>
              Mark read
            </Button>
          )}
        </section>
      )}

      <div className="m-nt-chips">
        <ChipRow label="Show">
          {FILTER_ORDER.map((key) => {
            const count = first?.counts[key];
            return (
              <Chip key={key} selected={filter === key} onClick={() => setFilter(key)}>
                {FILTER_LABEL[key]}
                {count !== undefined && <span className="m-nt-count">{count}</span>}
              </Chip>
            );
          })}
        </ChipRow>
      </div>

      <div className="m-vh-body">
        <div className="m-vh-body__main">{body}</div>
        <aside className="m-vh-body__side m-nt-side" aria-label="Where alerts go">
          <section className="m-vh-card">
            <h2 className="m-vh-card__title">Where alerts go</h2>
            <p className="m-vh__muted">{channelWords(profile ? prefs?.categories : undefined, Boolean(profile?.phone_verified))}</p>
            <div>
              <Link to="/settings?tab=notifications" className="cr-btn cr-btn--secondary cr-btn--sm">
                <span className="cr-btn__face">
                  <span className="cr-btn__label">Notification settings</span>
                </span>
              </Link>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
