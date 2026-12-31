import { useEffect, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useOnline } from "@cral/ui/v2";
import { ApiClientError } from "../../../lib/api.js";

/**
 * Paging, sort, tab and filter state for a Portal table, kept in the URL
 * so Back, refresh and a shared link all land on the same view.
 *
 * URL (each only when it is not the default): `status` (the tab), one
 * param per filter (a multi-select is comma-joined), `sort` and `dir`,
 * `size` (12 is the default), `after` (the API's cursor for this page) and
 * `page` (only for the "13-24" words). Cursor paging only, never offset
 * (CLAUDE.md): Next sends the API's own `next_cursor`; Previous walks back
 * a trail of cursors kept in the history entry's state. A link opened cold
 * on page 3 has no trail, so Previous goes to the first page.
 *
 * `readTableUrl` and `writeTableUrl` are pure, so the round trip is
 * testable without a router.
 */

export const PAGE_SIZES = [12, 25, 50] as const;
export const DEFAULT_SIZE = 12;

export interface CursorPage<R, C extends string> {
  items: R[];
  total: number;
  counts: Record<C, number>;
  next_cursor: string | null;
  has_more: boolean;
}

export interface SortState<S extends string> {
  key: S;
  dir: "asc" | "desc";
}

export interface TableView<F extends string, S extends string, Tab extends string> {
  tab: Tab;
  /** Each filter's value, "" when off. */
  values: Record<F, string>;
  sort: SortState<S>;
  size: number;
  after: string;
  page: number;
}

export interface TableSpec<F extends string, S extends string, Tab extends string> {
  filters: readonly F[];
  sorts: readonly S[];
  tabs: readonly Tab[];
  defaultTab: Tab;
  defaultSort: SortState<S>;
}

export function readTableUrl<F extends string, S extends string, Tab extends string>(
  search: string | URLSearchParams,
  spec: TableSpec<F, S, Tab>,
): TableView<F, S, Tab> {
  const sp = typeof search === "string" ? new URLSearchParams(search) : search;
  const tabRaw = sp.get("status");
  const tab = tabRaw && (spec.tabs as readonly string[]).includes(tabRaw) ? (tabRaw as Tab) : spec.defaultTab;
  const values = Object.fromEntries(spec.filters.map((f) => [f, sp.get(f) ?? ""])) as Record<F, string>;
  const sortRaw = sp.get("sort");
  const dirRaw = sp.get("dir");
  const sort: SortState<S> =
    sortRaw && (spec.sorts as readonly string[]).includes(sortRaw)
      ? { key: sortRaw as S, dir: dirRaw === "asc" ? "asc" : "desc" }
      : spec.defaultSort;
  const asked = Number(sp.get("size"));
  const size = (PAGE_SIZES as readonly number[]).includes(asked) ? asked : DEFAULT_SIZE;
  const after = sp.get("after") ?? "";
  const page = after ? Math.max(2, Number(sp.get("page")) || 2) : 1;
  return { tab, values, sort, size, after, page };
}

export function writeTableUrl<F extends string, S extends string, Tab extends string>(view: TableView<F, S, Tab>, spec: TableSpec<F, S, Tab>): string {
  const next = new URLSearchParams();
  if (view.tab !== spec.defaultTab) next.set("status", view.tab);
  for (const f of spec.filters) if (view.values[f]) next.set(f, view.values[f]);
  if (view.sort.key !== spec.defaultSort.key || view.sort.dir !== spec.defaultSort.dir) {
    next.set("sort", view.sort.key);
    next.set("dir", view.sort.dir);
  }
  if (view.size !== DEFAULT_SIZE) next.set("size", String(view.size));
  if (view.after) {
    next.set("after", view.after);
    next.set("page", String(view.page));
  }
  const qs = next.toString();
  return qs ? `?${qs}` : "";
}

/** What the table frame needs from the hook: no data hooks in the frame, so it renders in a test. */
export interface TableState {
  online: boolean;
  loaded: boolean;
  error: boolean;
  /** The API said 403: this account can't open the list. */
  forbidden: boolean;
  /** Showing cached or previous rows while a fetch failed. */
  refreshFailed: boolean;
  /** A fetch is running (first load, a filter change, a page turn or a refresh). */
  fetching: boolean;
  onRetry: () => void;
  page: number;
  size: number;
  /** How many rows match the tab, search and filters; 0 until the first page lands. */
  total: number;
  hasMore: boolean;
  onNext: () => void;
  onPrev: () => void;
  onSize: (size: number) => void;
}

export interface TableParams<F extends string, S extends string, Tab extends string> {
  tab: Tab;
  values: Record<F, string>;
  sort: SortState<S>;
  size: number;
  after: string;
  setTab: (tab: Tab) => void;
  /** Sets one filter and goes back to the first page. */
  set: (key: F, value: string) => void;
  /** Sets several filters in one step (a date range's two ends). */
  setMany: (patch: Partial<Record<F, string>>) => void;
  /** A header click: descending, then ascending, then back to the default order. */
  cycleSort: (key: S) => void;
  /** The Sort menu: one order, outright. */
  setSort: (sort: SortState<S>) => void;
  /** Back to the default view: every filter off and the default tab; keeps the sort. */
  clear: () => void;
  /** Back to the first page in the default order; keeps the tab and filters ("Show them" on the new-rows bar). */
  resetToTop: () => void;
}

export function usePagedTable<F extends string, S extends string, Tab extends string, R>(opts: {
  key: readonly unknown[];
  spec: TableSpec<F, S, Tab>;
  fetchPage: (view: TableView<F, S, Tab>) => Promise<CursorPage<R, Tab>>;
}): { rows: R[]; counts: Record<Tab, number> | null; params: TableParams<F, S, Tab>; state: TableState } {
  const [sp] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const online = useOnline();
  const { spec } = opts;

  const view = readTableUrl(sp, spec);
  const { tab, values, sort, size, after, page } = view;
  const trail = ((location.state as { trail?: unknown } | null)?.trail as string[] | undefined) ?? [];

  const go = (next: TableView<F, S, Tab>, nextTrail: string[], replace = false) => {
    navigate({ pathname: location.pathname, search: writeTableUrl(next, spec) }, { replace, state: { trail: nextTrail } });
  };
  const firstPage = (patch: Partial<TableView<F, S, Tab>>, replace = false) => go({ ...view, ...patch, after: "", page: 1 }, [], replace);

  const q = useQuery({
    queryKey: [...opts.key, tab, values, sort, size, after],
    queryFn: () => opts.fetchPage(view),
    placeholderData: keepPreviousData,
    // One retry, then the error card with its own Retry: three backoffs left a 7-second skeleton.
    retry: 1,
  });

  const data = q.data;
  return {
    rows: data?.items ?? [],
    counts: data?.counts ?? null,
    params: {
      tab,
      values,
      sort,
      size,
      after,
      setTab: (t) => firstPage({ tab: t }),
      // A search keystroke replaces the history entry, so Back skips typing.
      set: (key, value) => firstPage({ values: { ...values, [key]: value } }, key === ("q" as F)),
      setMany: (patch) => firstPage({ values: { ...values, ...patch } as Record<F, string> }),
      cycleSort: (key) => {
        const d = spec.defaultSort;
        let next: SortState<S>;
        if (sort.key !== key) next = { key, dir: "desc" };
        else if (sort.dir === "desc") next = { key, dir: "asc" };
        else next = d;
        firstPage({ sort: next });
      },
      setSort: (next) => firstPage({ sort: next }),
      clear: () => firstPage({ tab: spec.defaultTab, values: Object.fromEntries(spec.filters.map((f) => [f, ""])) as Record<F, string> }),
      resetToTop: () => firstPage({ sort: spec.defaultSort }),
    },
    state: {
      online,
      loaded: data !== undefined,
      error: q.isError,
      forbidden: q.error instanceof ApiClientError && q.error.status === 403,
      refreshFailed: q.isError && data !== undefined,
      fetching: q.isFetching,
      onRetry: () => void q.refetch(),
      page,
      size,
      total: data?.total ?? 0,
      hasMore: !q.isPlaceholderData && !!data?.has_more && !!data.next_cursor,
      onNext: () => {
        if (!data?.next_cursor || q.isPlaceholderData) return;
        go({ ...view, after: data.next_cursor, page: page + 1 }, [...trail, after]);
      },
      onPrev: () => {
        if (page <= 1) return;
        const back = [...trail];
        const prev = back.pop();
        if (prev === undefined || page === 2) go({ ...view, after: "", page: 1 }, []);
        else go({ ...view, after: prev, page: page - 1 }, back);
      },
      onSize: (s) => firstPage({ size: s }),
    },
  };
}

/** A value that settles `ms` after the last change: a search box calls the API once typing pauses. */
export function useDebounced<V>(value: V, ms = 300): V {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return settled;
}
