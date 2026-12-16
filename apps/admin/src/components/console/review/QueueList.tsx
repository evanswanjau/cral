import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Button, Chip, ChipRow, ClearState, EmptyState, ErrorState, Icon, OfflineState, Skeleton, useOnline, type IconName } from "@cral/ui/v2";
import { ApiClientError } from "../../../lib/api.js";
import {
  countLine,
  emptyView,
  joinPages,
  nextCursor,
  showMoreView,
  type CursorPage,
  type FilterOption,
  type Noun,
  type QueueItem,
  type QueueTone,
  type StatusView,
} from "../../../lib/queue-view.js";
import { staleLine } from "../../../lib/review-view.js";

/**
 * The one list frame for the six Review queues (Phase 7 O2b): title, chip
 * filters, the count line, one link per row, the states, and "Show more"
 * on the endpoint's own cursor. Rules in `lib/queue-view.ts`.
 *
 * Not from a canvas or preview screen: the R5 preview has no review list,
 * so it is built from `@cral/ui/v2` and its tokens, classes `ops-list*` /
 * `ops-row*` in `apps/admin/src/index.css`, in the Inbox's row idiom (O1).
 */

/** What the frame needs to know about the pages loaded so far. */
export interface QueueListState {
  online: boolean;
  loaded: boolean;
  error: boolean;
  /** The API said 403: this account can't open the list, so there is nothing to try again. */
  forbidden?: boolean;
  refreshFailed: boolean;
  fetching: boolean;
  hasMore: boolean;
  loadingMore: boolean;
  moreFailed: boolean;
  onRetry: () => void;
  onShowMore: () => void;
}

/**
 * Every page of one queue through `useInfiniteQuery`, the same call as v1
 * plus the previous page's cursor. `key` keeps v1's prefix, so a case
 * page's `invalidateQueries(["admin", "drivers", "list"])` still re-reads it.
 */
export function useQueuePages<P extends CursorPage<unknown>>(
  key: readonly unknown[],
  fetchPage: (cursor?: string) => Promise<P>,
): { rows: P["data"]; first: P | undefined; state: QueueListState } {
  const online = useOnline();
  const q = useInfiniteQuery({
    queryKey: [...key, "pages"],
    queryFn: ({ pageParam }) => fetchPage(pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => nextCursor(last),
  });
  return {
    rows: joinPages(q.data?.pages) as P["data"],
    first: q.data?.pages[0],
    state: {
      online,
      loaded: q.data !== undefined,
      error: q.isError,
      forbidden: q.error instanceof ApiClientError && q.error.status === 403,
      refreshFailed: q.isRefetchError,
      fetching: q.isFetching,
      hasMore: q.hasNextPage,
      loadingMore: q.isFetchingNextPage,
      moreFailed: q.isFetchNextPageError,
      onRetry: () => void q.refetch(),
      // Never cancels a refetch in flight; the button is off while one runs.
      onShowMore: () => void q.fetchNextPage({ cancelRefetch: false }),
    },
  };
}

/** The chip filters and what an empty list means under each. */
export interface QueueFilterProps<K extends string> {
  filters: FilterOption<K>[];
  filter: K;
  onFilter: (key: K) => void;
  /** The filter that means "waiting on a reviewer": empty there is "Nothing waiting". */
  waitingFilter: K;
  emptyBody?: undefined;
}

/** A list with no chips (Merchants, My merchants) says itself what empty means. */
export interface QueueNoFilterProps {
  filters?: undefined;
  filter?: undefined;
  onFilter?: undefined;
  waitingFilter?: undefined;
  emptyBody: ReactNode;
}

export type QueueListProps<K extends string> = QueueListBaseProps<K> & (QueueFilterProps<K> | QueueNoFilterProps);

interface QueueListBaseProps<K extends string> extends QueueListState {
  title: string;
  lede: ReactNode;
  /** Buttons beside the title (vehicles: Only mine, Review next). */
  actions?: ReactNode;
  /** The queue's own sub-pages (parts reviews, sales money). */
  links?: Array<{ to: string; label: string }>;
  /** Shown over the filters (vehicles: the overdue line). */
  banner?: ReactNode;
  /** The filter that means every row, when it isn't "all" (Bookings: ""). */
  allKey?: K;
  /** The waiting filter's empty words, when the rows wait on someone other than a reviewer. */
  waitingBody?: string;
  noun: Noun;
  /** How the API orders the rows, in words ("oldest first"). */
  order: string;
  items?: QueueItem[];
  /** The page's own rows in place of `items`, for a row that is more than one link (My merchants). */
  rows?: Array<{ id: string; node: ReactNode }>;
  /** The API's own total for this filter, or null when it sends none. */
  total: number | null;
  mine?: boolean;
}

const TONE_ICON: Record<QueueTone, IconName> = {
  pending: "clock",
  review: "eye",
  verified: "check",
  rejected: "x",
  neutral: "more",
};

/** Props only, no data hooks: the page passes `useQueuePages`' state in, so this renders in a test. */
export function QueueList<K extends string>(p: QueueListProps<K>): JSX.Element {
  const rows = p.rows ?? (p.items ?? []).map((item) => ({ id: item.id, node: <Row item={item} /> }));
  let body: JSX.Element;
  if (!p.loaded) {
    if (p.forbidden)
      body = (
        <div className="ops-list__card">
          <EmptyState title="Your account can't open this">Ask the owner if you need it.</EmptyState>
        </div>
      );
    else if (!p.online) body = <OfflineState onRetry={p.onRetry} />;
    else if (p.error) body = <ErrorState onRetry={p.onRetry} />;
    else
      body = (
        <div className="ops-list__skel" role="status" aria-busy="true" aria-label={`Loading ${p.title.toLowerCase()}`}>
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} h={64} r={8} />
          ))}
        </div>
      );
  } else if (rows.length === 0) {
    const e =
      p.filters
        ? emptyView({
            filter: p.filter,
            waitingFilter: p.waitingFilter,
            filterLabel: p.filters.find((f) => f.key === p.filter)?.label ?? "",
            noun: p.noun,
            mine: p.mine ?? false,
            allKey: p.allKey ?? "all",
            waitingBody: p.waitingBody,
          })
        : { kind: "empty", title: "Nothing here", body: p.emptyBody };
    body = (
      <>
        <Stale {...p} />
        <div className="ops-list__card">
          {e.kind === "clear" ? <ClearState title={e.title}>{e.body}</ClearState> : <EmptyState title={e.title}>{e.body}</EmptyState>}
        </div>
      </>
    );
  } else {
    const more = showMoreView({ hasMore: p.hasMore, online: p.online, loading: p.fetching || p.loadingMore });
    body = (
      <>
        <Stale {...p} />
        <p className="ops-list__count" aria-live="polite">
          {countLine({ shown: rows.length, total: p.total, hasMore: p.hasMore, noun: p.noun, order: p.order, mine: p.mine ?? false })}
        </p>
        <ul className="ops-list__rows" aria-label={p.title}>
          {rows.map((row) => (
            <li key={row.id}>{row.node}</li>
          ))}
        </ul>
        {more.show && (
          <div className="ops-list__more">
            {p.moreFailed && (
              <p className="ops-list__alert" role="alert">
                The next page didn't load. Try again.
              </p>
            )}
            <Button variant="secondary" size="md" onClick={p.onShowMore} disabled={more.disabled} loading={p.loadingMore}>
              Show more
            </Button>
            {more.note && <p className="cr-muted ops-list__note">{more.note}</p>}
          </div>
        )}
      </>
    );
  }

  return (
    <div className="ops-list">
      <header className="ops-list__head">
        <div className="ops-list__intro">
          <h1 className="cr-title ops-list__h">{p.title}</h1>
          <p className="cr-muted ops-list__lede">{p.lede}</p>
        </div>
        {p.actions && <div className="ops-list__actions">{p.actions}</div>}
      </header>
      {p.links && p.links.length > 0 && (
        <nav className="ops-list__links" aria-label={`More in ${p.title}`}>
          {p.links.map((l) => (
            <Link key={l.to} to={l.to} className="ops-review__link">
              {l.label}
              <Icon name="chevron-right" size={16} />
            </Link>
          ))}
        </nav>
      )}
      {p.banner}
      {p.filters && (
        <div className="ops-list__filters">
          <ChipRow label={`Filter ${p.title.toLowerCase()}`}>
            {p.filters.map((f) => (
              <Chip key={f.key} selected={f.key === p.filter} onClick={() => p.onFilter(f.key)}>
                {f.label}
                {f.count !== undefined && <span className="ops-list__chipcount">{f.count}</span>}
              </Chip>
            ))}
          </ChipRow>
        </div>
      )}
      {body}
    </div>
  );
}

/** The O1 stale line over cached rows, with Try again while online. */
function Stale(p: Pick<QueueListState, "online" | "refreshFailed" | "fetching" | "onRetry">): JSX.Element | null {
  const line = staleLine({ online: p.online, refreshFailed: p.refreshFailed });
  if (!line) return null;
  return (
    <p className="ops-list__stale">
      <span>{line}</span>
      {p.online && (
        <Button variant="secondary" size="md" icon="refresh" onClick={p.onRetry} disabled={p.fetching}>
          Try again
        </Button>
      )}
    </p>
  );
}

/** A status in words with its glyph. */
export function QueueStatus({ status }: { status: StatusView }): JSX.Element {
  return (
    <span className={`ops-qstatus ops-tone--${status.tone}`}>
      {/* An ended row gets a quiet dot: the "more" glyph read as loading. */}
      {status.tone === "neutral" ? <span className="ops-qstatus__dot" aria-hidden="true" /> : <Icon name={TONE_ICON[status.tone]} size={14} />}
      {status.label}
    </span>
  );
}

/** One row: a link named in full, or `plain` (the merchant file's fleet, for someone who can't open the page). */
export function Row({ item, plain = false }: { item: QueueItem; plain?: boolean }): JSX.Element {
  const hide = plain ? undefined : true;
  const inside = (
    <>
      <span className="ops-row__main" aria-hidden={hide}>
        <span className="ops-row__title">
          {item.reg && <span className="ops-row__reg">{item.reg}</span>}
          <span>{item.title}</span>
        </span>
        {item.sub && <span className="ops-row__sub">{item.sub}</span>}
      </span>
      <span className="ops-row__side" aria-hidden={hide}>
        {item.side && <span className="ops-row__sub">{item.side}</span>}
        {item.sideNote && <span className="ops-row__sub">{item.sideNote}</span>}
        {item.flags.map((f) => (
          <span key={f.words} className={`ops-row__flag ops-row__flag--${f.tone}`}>
            <Icon name="alert" size={14} />
            {f.words}
          </span>
        ))}
      </span>
      <span className="ops-row__meta ops-mono" aria-hidden={hide}>
        {item.meta}
      </span>
      <span className="ops-row__status" aria-hidden={hide}>
        <QueueStatus status={item.status} />
      </span>
      {!plain && <Icon name="chevron-right" size={18} />}
    </>
  );
  if (plain) return <div className="ops-row is-plain">{inside}</div>;
  return (
    <Link to={item.to} className="ops-row" aria-label={item.name}>
      {inside}
    </Link>
  );
}
