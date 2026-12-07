import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button, Chip, ChipRow, EmptyState, ErrorState, Icon, OfflineState, Skeleton, SlowBar, useOnline } from "@cral/ui/v2";
import { usePageTitle } from "../lib/use-page-title.js";
import { useSlow } from "../lib/use-slow.js";
import { timeAgo } from "../lib/time-ago.js";
import {
  listMyNotifications,
  markAllMyNotificationsRead,
  markMyNotificationRead,
  type NotificationFilter,
  type NotificationRow,
} from "../lib/notifications-api.js";
import "../components/account/account.css";

/**
 * `/notifications` - a renter's own feed (C8, Migration B), on v2 in
 * Phase 7 C6. Not from a canvas file. A row with somewhere to go is a
 * link and marks itself read on the way; one without is a button that
 * marks it read. Pages on the API's cursor.
 */

const FILTERS: Array<{ key: NotificationFilter; label: string }> = [
  { key: "all", label: "All" },
  { key: "unread", label: "Unread" },
];
const PAGE = 20;

function Row({ row, onRead }: { row: NotificationRow; onRead: (id: string) => void }): JSX.Element {
  const read = () => {
    if (!row.read) onRead(row.id);
  };
  const inner = (
    <>
      <span className="cral-row__top">
        <span className="cral-row__main">
          <span className="cral-row__title" style={{ display: "block" }}>
            {!row.read && <span className="cral-row__new">New</span>}
            {row.title}
          </span>
          <span className="cral-row__text" style={{ display: "block", marginTop: 4 }}>
            {row.body}
          </span>
        </span>
        <span className="cral-row__meta">{timeAgo(row.occurred_at)}</span>
      </span>
      {row.cta && row.cta_href && (
        <span className="cral-row__link">
          {row.cta}
          <Icon name="arrow-right" size={18} />
        </span>
      )}
    </>
  );
  const cls = `cral-row cral-row--link${row.read ? "" : " cral-row--unread"}`;
  return (
    <li>
      {row.cta_href ? (
        <Link to={row.cta_href} onClick={read} className={cls} style={{ textDecoration: "none" }}>
          {inner}
        </Link>
      ) : row.read ? (
        // Read, and nowhere to go: nothing to press.
        <div className="cral-row">{inner}</div>
      ) : (
        <button type="button" onClick={read} className={cls} style={{ width: "100%", textAlign: "left", border: 0, cursor: "pointer" }}>
          {inner}
        </button>
      )}
    </li>
  );
}

export function Notifications(): JSX.Element {
  usePageTitle("Notifications");
  const online = useOnline();
  const [filter, setFilter] = useState<NotificationFilter>("all");
  const queryClient = useQueryClient();

  const list = useInfiniteQuery({
    // "list": the account menu's unread count lives under ["notifications","mine"] too.
    queryKey: ["notifications", "mine", "list", filter],
    queryFn: ({ pageParam }) => listMyNotifications(pageParam ? { filter, cursor: pageParam, limit: PAGE } : { filter, limit: PAGE }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.has_more ? (last.next_cursor ?? undefined) : undefined),
  });
  // The prefix, so the account menu's unread badge refreshes too.
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["notifications", "mine"] });
  const markRead = useMutation({ mutationFn: markMyNotificationRead, onSuccess: refresh });
  const markAll = useMutation({ mutationFn: markAllMyNotificationsRead, onSuccess: refresh });

  const rows = list.data?.pages.flatMap((p) => p.data) ?? [];
  const first = list.data?.pages[0];
  const unread = first?.unread ?? 0;
  const loading = list.isPending && list.fetchStatus === "fetching";
  const paused = list.isPending && list.fetchStatus === "paused";
  const slow = useSlow(loading);
  const retry = () => void list.refetch();

  let body: ReactNode;
  if (rows.length === 0 && (paused || (!online && list.isPending))) {
    body = <OfflineState onRetry={retry} />;
  } else if (list.isError && rows.length === 0) {
    body = online ? <ErrorState onRetry={retry} /> : <OfflineState onRetry={retry} />;
  } else if (loading) {
    body = (
      <div className="cral-acct__list" aria-busy="true">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} h={88} r={12} />
        ))}
      </div>
    );
  } else if (rows.length === 0) {
    body = <EmptyState title={filter === "unread" ? "Nothing unread" : "No notifications yet"}>{filter === "unread" ? "You're up to date." : "Updates on your bookings show here."}</EmptyState>;
  } else {
    body = (
      <ul className="cral-acct__list">
        {rows.map((row) => (
          <Row key={row.id} row={row} onRead={(id) => markRead.mutate(id)} />
        ))}
      </ul>
    );
  }

  return (
    <div className="cral-acct">
      <div className="cral-acct__head">
        <h1 className="cr-title cral-acct__h">Notifications</h1>
        {unread > 0 && (
          <Button variant="secondary" size="sm" icon="check" loading={markAll.isPending} disabled={markAll.isPending} onClick={() => markAll.mutate()}>
            Mark all read
          </Button>
        )}
      </div>
      <ChipRow label="Show">
        {FILTERS.map((f) => {
          const n = f.key === "unread" ? first?.unread : first?.counts.all;
          return (
            <Chip key={f.key} selected={filter === f.key} onClick={() => setFilter(f.key)}>
              {n ? `${f.label} (${n})` : f.label}
            </Chip>
          );
        })}
      </ChipRow>
      {slow && <SlowBar />}
      {body}
      {list.isFetchNextPageError && !list.isFetchingNextPage && (
        <div className="cral-acct__more">
          {online ? <ErrorState onRetry={() => void list.fetchNextPage()} /> : <OfflineState onRetry={() => void list.fetchNextPage()} />}
        </div>
      )}
      {list.hasNextPage && !list.isFetchNextPageError && (
        <div className="cral-acct__more">
          <Button variant="secondary" loading={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
            Show more
          </Button>
        </div>
      )}
    </div>
  );
}
