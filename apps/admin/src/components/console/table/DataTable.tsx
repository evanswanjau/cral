import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { flexRender, getCoreRowModel, useReactTable, type ColumnDef, type ColumnMeta, type RowData } from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ArrowUpDown, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, ChevronsUpDown, Columns3, Inbox, Lock, Search, SearchX, ServerCrash, SlidersHorizontal, WifiOff, X, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetClose, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { PAGE_SIZES, type SortState, type TableState } from "./usePagedTable.js";

/**
 * The Portal's one table standard (2026-12-14): shadcn/ui components
 * (`src/components/ui`) on TanStack Table, in CRAL's own fonts and the
 * owner's list spec colours; not from a canvas (none exists for it).
 *
 *   tabs      optional: a segmented control with the API's count per tab
 *   toolbar   search on the left; filter popovers on the right
 *   filters   one Filters button (a count badge when any is on) opening every
 *             filter; "Reset" puts the view back to its default
 *   notice    "N new since you opened this page" (never reorders rows)
 *   table     one card; every cell one line, truncated with the full text
 *             in `title`; sortable headers are buttons with `aria-sort`;
 *             the status pill is never clipped; 52px rows
 *   footer    "Showing 1-12 of N", rows per page, Previous / Page N / Next
 *             on the API's cursor (never offset paging), a key hint
 *
 * TanStack Table owns column definitions, visibility and rendering;
 * sorting, paging and filtering stay on the server (`usePagedTable`). One
 * body state at a time: 6 skeleton rows / can't open (403) / offline /
 * error with Retry / "No bookings yet" / "No bookings match these filters"
 * with Reset filters / rows. A row opens its page: the first cell is a
 * real link; a click anywhere on the row follows it; with the table body
 * focused, up and down move a row and Enter opens it (no global key
 * listener). Under 768px rows become the page's own one-line `phoneRow`.
 */

declare module "@tanstack/react-table" {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface ColumnMeta<TData extends RowData, TValue> {
    /** Percentage width; the table is `table-layout: fixed`. */
    /** A share of the table as a number of percent, or any CSS width. */
    width: number | string;
    align?: "left" | "right";
    /** Secondary text colour. */
    quiet?: boolean;
    /** Weight 600 figures. */
    strong?: boolean;
    /** The API sort key this header orders by. */
    sortKey?: string;
    /** The cell may spill (a pill); it is never clipped. */
    noClip?: boolean;
    /** The full text, for `title` on a truncated cell. */
    title?: (row: TData) => string;
    /** Skeleton bar width, as a number of percent of the cell. */
    skel?: number;
  }
}

export type { ColumnDef, ColumnMeta };

export interface TableTab<Tab extends string> {
  key: Tab;
  label: string;
}

/** One toolbar filter: a popover button. */
export interface TableFilter {
  key: string;
  label: string;
  /** What it is set to, in words ("Truck, Machine", "5 Dec - 8 Dec"), or null when off. */
  value: string | null;
  onClear: () => void;
  /** The popover's body; call `close` once a choice is applied. */
  panel: (close: () => void) => ReactNode;
}

export interface DataTableProps<T, S extends string, Tab extends string> extends TableState {
  /** Small words over the title ("Operations"). */
  eyebrow?: string;
  title: string;
  lede?: ReactNode;
  /** Buttons on the right of the title (a refresh, a "new rows" pill). */
  headerRight?: ReactNode;
  /** A strip between the title and the card (stat cards from the API's counts). */
  stats?: ReactNode;
  /** Status tabs above the toolbar; leave out to keep status among the filters. */
  tabs?: { options: ReadonlyArray<TableTab<Tab>>; value: Tab; counts: Record<Tab, number> | null; onChange: (tab: Tab) => void };
  search: { value: string; onChange: (v: string) => void; placeholder: string };
  filters: TableFilter[];
  /** Whether anything narrows the list (search or a filter): drives "No matches". */
  narrowed: boolean;
  onClearAll: () => void;
  columns: ColumnDef<T, unknown>[];
  /** Column ids left out by the page (the Status column on a status tab). */
  hiddenColumns?: string[];
  /** Columns off until the reader turns them on in the Columns menu; the reader's choice is kept per browser under `columnsKey`. */
  defaultHidden?: string[];
  columnsKey?: string;
  /** Column ids the reader may hide from the Columns menu, with their words; the first column never hides. */
  toggleableColumns?: Array<{ id: string; label: string }>;
  sort: SortState<S>;
  /** A header click (cycles). */
  onSort: (key: S) => void;
  /** The Sort menu's choices, in words ("Newest first"), and what a pick sets. */
  sortOptions?: Array<{ key: S; dir: "asc" | "desc"; label: string }>;
  onSortSet?: (sort: SortState<S>) => void;
  rows: T[];
  rowKey: (row: T) => string;
  /** The row's full page. */
  rowHref: (row: T) => string;
  /** What a screen reader hears for the row's link. */
  rowLabel: (row: T) => string;
  /** The row as one 52px line on a phone. */
  phoneRow: (row: T) => ReactNode;
  /** Plural noun ("bookings"). */
  noun: string;
  emptyTitle: string;
  emptyBody: ReactNode;
  /** Rows created since the page opened; 0 hides the bar. */
  /** Rows that arrived since the page opened; leave out on a list with no poll. */
  newCount?: number;
  onShowNew?: () => void;
}

const SKELETON_ROWS_MAX = 8;

export function DataTable<T, S extends string, Tab extends string>(p: DataTableProps<T, S, Tab>): JSX.Element {
  const navigate = useNavigate();
  const topRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLTableSectionElement>(null);
  const [focusIdx, setFocusIdx] = useState<number | null>(null);
  const [phoneSearch, setPhoneSearch] = useState(false);

  const storeKey = p.columnsKey ? `pt-columns:${p.columnsKey}` : null;
  const [userHidden, setUserHidden] = useState<Record<string, boolean>>(() => {
    if (storeKey) {
      try {
        const kept = window.localStorage.getItem(storeKey);
        if (kept) return JSON.parse(kept) as Record<string, boolean>;
      } catch {
        /* a blocked or full store: fall through to the defaults */
      }
    }
    return Object.fromEntries((p.defaultHidden ?? []).map((id) => [id, false]));
  });
  useEffect(() => {
    if (!storeKey) return;
    try {
      window.localStorage.setItem(storeKey, JSON.stringify(userHidden));
    } catch {
      /* nothing to do: the choice just won't be kept */
    }
  }, [storeKey, userHidden]);
  const columnVisibility = useMemo(
    () => ({ ...userHidden, ...Object.fromEntries((p.hiddenColumns ?? []).map((id) => [id, false])) }),
    [p.hiddenColumns, userHidden],
  );
  const table = useReactTable({
    data: p.rows,
    columns: p.columns,
    getRowId: (row) => p.rowKey(row),
    getCoreRowModel: getCoreRowModel(),
    state: { columnVisibility },
    onColumnVisibilityChange: (u) => setUserHidden((cur) => (typeof u === "function" ? u(cur) : u)),
    manualSorting: true,
    manualPagination: true,
    manualFiltering: true,
  });
  const leafColumns = table.getVisibleLeafColumns();
  const tableRows = table.getRowModel().rows;

  // A page turn starts at the top of the table, not where the last page ended.
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    const el = topRef.current;
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: "start" });
    setFocusIdx(null);
  }, [p.page, p.size, p.rows]);

  // Up and down move the focused row, Enter opens it: only while the table body has focus.
  const onBodyKey = (e: ReactKeyboardEvent<HTMLTableSectionElement>) => {
    if (p.rows.length === 0) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      setFocusIdx((i) => Math.min(p.rows.length - 1, Math.max(0, (i ?? -1) + step)));
    } else if (e.key === "Enter" && focusIdx !== null) {
      e.preventDefault();
      const row = p.rows[focusIdx];
      if (row) navigate(p.rowHref(row));
    } else if (e.key === "Home") {
      e.preventDefault();
      setFocusIdx(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setFocusIdx(p.rows.length - 1);
    }
  };
  useEffect(() => {
    if (focusIdx === null) return;
    bodyRef.current?.querySelector<HTMLElement>(`tr:nth-child(${focusIdx + 1})`)?.scrollIntoView({ block: "nearest" });
  }, [focusIdx]);

  const colgroup = (
    <colgroup>
      {leafColumns.map((c) => (
        <col key={c.id} style={{ width: typeof c.columnDef.meta?.width === "number" ? `${c.columnDef.meta.width}%` : c.columnDef.meta?.width }} />
      ))}
    </colgroup>
  );
  const head = (
    <TableHeader>
      {table.getHeaderGroups().map((hg) => (
        <TableRow key={hg.id}>
          {hg.headers.map((h) => {
            const meta = h.column.columnDef.meta;
            const sortKey = meta?.sortKey;
            const active = !!sortKey && p.sort.key === sortKey;
            const ariaSort = active ? (p.sort.dir === "asc" ? "ascending" : "descending") : sortKey ? "none" : undefined;
            const label = h.isPlaceholder ? null : flexRender(h.column.columnDef.header, h.getContext());
            return (
              <TableHead key={h.id} aria-sort={ariaSort} className={cn(meta?.align === "right" && "text-right")}>
                {sortKey ? (
                  <button
                    type="button"
                    className={cn(
                      "group/sort -mx-1.5 inline-flex h-6 items-center gap-1 rounded-md px-1.5 font-semibold hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      meta?.align === "right" && "flex-row-reverse",
                      active && "text-foreground",
                    )}
                    onClick={() => p.onSort(sortKey as S)}
                  >
                    <span>{label}</span>
                    {active ? p.sort.dir === "asc" ? <ArrowUp className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" /> : <ChevronsUpDown className="h-3.5 w-3.5 opacity-0 group-hover/sort:opacity-50 group-focus-visible/sort:opacity-50" />}
                  </button>
                ) : (
                  label
                )}
              </TableHead>
            );
          })}
        </TableRow>
      ))}
    </TableHeader>
  );

  let body: ReactNode;
  let kind: "rows" | "other" = "other";
  if (!p.loaded) {
    if (p.forbidden) body = <Blank icon={Lock} title="Your account can't open this">Ask the owner if you need it.</Blank>;
    else if (!p.online) body = <Blank icon={WifiOff} title="You're offline">These rows will load once you're back online.</Blank>;
    else if (p.error)
      body = (
        <Blank icon={ServerCrash} title={`Couldn't load ${p.noun}`}>
          <Button variant="outline" onClick={p.onRetry}>
            Retry
          </Button>
        </Blank>
      );
    else
      body = (
        <div role="status" aria-busy="true" aria-label={`Loading ${p.title.toLowerCase()}`}>
          <Table className="max-md:hidden" aria-hidden="true">
            {colgroup}
            {head}
            <TableBody>
              {Array.from({ length: Math.min(SKELETON_ROWS_MAX, p.size) }, (_, r) => (
                <TableRow key={r}>
                  {leafColumns.map((c, i) => (
                    <TableCell key={c.id} className={cn(c.columnDef.meta?.align === "right" && "text-right")}>
                      <Skeleton className={cn("h-2.5", c.columnDef.meta?.align === "right" && "ml-auto")} style={{ width: `${c.columnDef.meta?.skel ?? (i === 0 ? 70 : 60)}%` }} />
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <ul className="md:hidden" aria-hidden="true">
            {Array.from({ length: Math.min(SKELETON_ROWS_MAX, p.size) }, (_, r) => (
              <li key={r} className="flex h-11 items-center justify-between gap-3 border-b border-[#F1F2F5] px-4 last:border-b-0">
                <Skeleton className="h-3 w-1/5" />
                <Skeleton className="h-3 w-2/5" />
                <Skeleton className="h-3 w-1/6" />
              </li>
            ))}
          </ul>
          <div className="flex h-12 items-center justify-between border-t border-border px-6 max-md:px-4" aria-hidden="true">
            <Skeleton className="h-2.5 w-28" />
            <Skeleton className="h-2.5 w-40" />
          </div>
        </div>
      );
  } else if (p.rows.length === 0) {
    body = p.narrowed ? (
      <Blank icon={SearchX} title={`No ${p.noun} match these filters`}>
        <Button variant="outline" onClick={p.onClearAll}>
          Reset filters
        </Button>
      </Blank>
    ) : (
      <Blank icon={Inbox} title={p.emptyTitle}>{p.emptyBody}</Blank>
    );
  } else {
    kind = "rows";
    body = (
      <>
        <Table className="max-md:hidden">
          <caption className="sr-only">{p.title}</caption>
          {colgroup}
          {head}
          <TableBody
            ref={bodyRef}
            tabIndex={0}
            onKeyDown={onBodyKey}
            onFocus={() => setFocusIdx((i) => i ?? 0)}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocusIdx(null);
            }}
            aria-label={`${p.title} rows. Up and down move, Enter opens.`}
          >
            {tableRows.map((row, idx) => {
              const href = p.rowHref(row.original);
              const focused = idx === focusIdx;
              return (
                <TableRow
                  key={row.id}
                  className={cn("group cursor-pointer hover:bg-[#F3F5FA]", focused && "bg-[#EAEEFF] hover:bg-[#EAEEFF]")}
                  aria-selected={focused || undefined}
                  onClick={(e) => {
                    // A click on the link itself, or a text selection, is left alone.
                    if ((e.target as HTMLElement).closest("a,button") || window.getSelection()?.toString()) return;
                    navigate(href);
                  }}
                >
                  {row.getVisibleCells().map((cell, i) => {
                    const meta = cell.column.columnDef.meta;
                    const content = flexRender(cell.column.columnDef.cell, cell.getContext());
                    return (
                      <TableCell
                        key={cell.id}
                        title={meta?.title?.(row.original)}
                        className={cn(
                          meta?.align === "right" && "text-right",
                          meta?.quiet && "text-muted-foreground",
                          meta?.strong && "font-semibold",
                          meta?.noClip && "overflow-visible text-clip",
                          focused && i === 0 && "shadow-[inset_3px_0_0_#2B47D9]",
                        )}
                      >
                        {i === 0 ? (
                          <Link to={href} className="text-inherit no-underline outline-none" aria-label={p.rowLabel(row.original)} tabIndex={-1}>
                            {content}
                          </Link>
                        ) : (
                          content
                        )}
                      </TableCell>
                    );
                  })}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        <ul className="md:hidden" aria-label={p.title}>
          {p.rows.map((row) => (
            <li key={p.rowKey(row)} className="border-b border-[#F1F2F5] last:border-b-0">
              <Link to={p.rowHref(row)} className="flex h-11 items-center gap-2.5 px-4 text-[13px] text-foreground no-underline [font-variant-numeric:tabular-nums]" aria-label={p.rowLabel(row)}>
                {p.phoneRow(row)}
              </Link>
            </li>
          ))}
        </ul>
      </>
    );
  }

  const first = (p.page - 1) * p.size + 1;
  const last = first + p.rows.length - 1;
  const anyFilterOn = p.filters.some((f) => f.value !== null) || !!p.search.value;

  const filtersOn = p.filters.filter((f) => f.value !== null).length;
  const filterSections = p.filters.map((f) => (
    <section key={f.key} className="border-t border-[#F1F2F5] py-3 first:border-t-0 first:pt-0">
      <h3 className="mb-2 flex min-h-5 items-center justify-between gap-3 text-[12px] font-semibold uppercase tracking-[.06em] text-muted-foreground">
        <span>{f.label}</span>
        {f.value && (
          <button type="button" className="inline-flex h-5 items-center gap-1 rounded px-1 text-[11px] font-medium normal-case tracking-normal text-primary hover:bg-secondary" onClick={f.onClear}>
            Clear
            <X className="h-3 w-3" />
          </button>
        )}
      </h3>
      {f.panel(() => undefined)}
    </section>
  ));

  return (
    <div className="pt-list font-sans text-foreground">
      <header className="mb-5 flex items-end justify-between gap-4 max-md:mb-3 max-md:items-center">
        <div className="min-w-0">
          {p.eyebrow && <p className="mb-1 text-[11px] font-semibold uppercase tracking-[.12em] text-muted-foreground max-md:hidden">{p.eyebrow}</p>}
          <h1 className="font-display text-[24px] font-semibold tracking-[-.015em] max-md:text-xl">{p.title}</h1>
          {p.lede && <p className="mt-1 text-[13px] text-muted-foreground max-md:hidden">{p.lede}</p>}
        </div>
        {p.headerRight && <div className="flex shrink-0 items-center gap-2 max-md:hidden">{p.headerRight}</div>}
        <div className="flex gap-1 md:hidden">
          <Button variant="ghost" size="icon" aria-pressed={phoneSearch} aria-label="Search" onClick={() => setPhoneSearch((s) => !s)}>
            <Search className="!h-5 !w-5" />
          </Button>
          <Sheet>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Filters" className="relative">
                <SlidersHorizontal className="!h-5 !w-5" />
                {anyFilterOn && <span className="absolute right-2.5 top-2.5 h-2 w-2 rounded-full bg-primary" aria-hidden="true" />}
              </Button>
            </SheetTrigger>
            <SheetContent title={filtersOn ? `Filters, ${filtersOn} on` : "Filters"}>
              {p.sortOptions && p.onSortSet && (
                <section className="pb-3">
                  <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-[.06em] text-muted-foreground">Sort</h3>
                  <div className="flex flex-wrap gap-1.5" role="radiogroup">
                    {p.sortOptions.map((o) => {
                      const on = o.key === p.sort.key && o.dir === p.sort.dir;
                      return (
                        <Chip key={`${o.key}-${o.dir}`} role="radio" on={on} onClick={() => p.onSortSet!({ key: o.key, dir: o.dir })}>
                          {o.label}
                        </Chip>
                      );
                    })}
                  </div>
                </section>
              )}
              {filterSections}
              <footer className="flex justify-between gap-2 border-t border-[#F1F2F5] pt-3">
                <Button variant="outline" size="lg" onClick={p.onClearAll} disabled={!anyFilterOn}>
                  Reset
                </Button>
                <SheetClose asChild>
                  <Button size="lg">Done</Button>
                </SheetClose>
              </footer>
            </SheetContent>
          </Sheet>
        </div>
      </header>

      {p.stats && <div className="mb-5 max-md:hidden">{p.stats}</div>}

      <div className={cn("mb-3 flex flex-wrap items-center gap-x-3 gap-y-2.5", !phoneSearch && "max-md:mb-0")}>
        {p.tabs && (
          <Tabs value={p.tabs.value} onValueChange={(v) => p.tabs!.onChange(v as Tab)} className="max-md:w-full">
            <TabsList aria-label={`${p.title} by status`} className="max-md:flex max-md:h-11">
              {p.tabs.options.map((t) => {
                const n = p.tabs!.counts?.[t.key];
                return (
                  <TabsTrigger key={t.key} value={t.key} className="max-md:h-[38px]">
                    {t.label}
                    {n !== undefined && <span className={cn("text-xs font-medium [font-variant-numeric:tabular-nums]", t.key === p.tabs!.value ? "text-primary" : "text-muted-foreground")}>{n}</span>}
                  </TabsTrigger>
                );
              })}
            </TabsList>
          </Tabs>
        )}

        <div className={cn("flex flex-wrap items-center gap-2 max-md:w-full", p.tabs ? "ml-auto max-md:ml-0" : "w-full")}>
          <div className={cn("relative w-[260px] max-md:w-full", !p.tabs && "mr-auto md:w-[300px]", !phoneSearch && "max-md:hidden")} role="search">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              aria-label={`Search ${p.noun}`}
              value={p.search.value}
              placeholder={p.search.placeholder}
              onChange={(e) => p.search.onChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape" && p.search.value) {
                  e.stopPropagation();
                  p.search.onChange("");
                }
              }}
              className="h-8 pl-9 pr-8 text-[13px] max-md:h-11 [&::-webkit-search-cancel-button]:hidden"
            />
            {p.search.value && (
              <button type="button" className="absolute right-2 top-1/2 grid h-[22px] w-[22px] -translate-y-1/2 place-items-center rounded-full bg-secondary text-muted-foreground" onClick={() => p.search.onChange("")} aria-label="Clear search">
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
          <div className="flex items-center gap-2 max-md:hidden" role="group" aria-label="Filters">
            {p.filters.length > 0 && (
              <FiltersPopover count={filtersOn} onClear={p.onClearAll}>
                {filterSections}
              </FiltersPopover>
            )}
            {p.sortOptions && p.onSortSet && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" className="h-8 gap-1.5 border-transparent bg-transparent text-[13px] font-medium shadow-none hover:border-input hover:bg-card" aria-label="Sort" title={p.sortOptions.find((o) => o.key === p.sort.key && o.dir === p.sort.dir)?.label}>
                    <ArrowUpDown className="!h-4 !w-4 text-muted-foreground" />
                    <span className="max-lg:hidden">Sort</span>
                    {!(p.sortOptions[0]?.key === p.sort.key && p.sortOptions[0]?.dir === p.sort.dir) && <span className="h-2 w-2 rounded-full bg-primary" aria-label="Not the default order" />}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  <DropdownMenuLabel>Sort by</DropdownMenuLabel>
                  {p.sortOptions.map((o) => (
                    <DropdownMenuCheckboxItem key={`${o.key}-${o.dir}`} checked={o.key === p.sort.key && o.dir === p.sort.dir} onCheckedChange={() => p.onSortSet!({ key: o.key, dir: o.dir })}>
                      {o.label}
                    </DropdownMenuCheckboxItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {p.toggleableColumns && p.toggleableColumns.length > 0 && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" className="h-8 border-transparent bg-transparent text-[13px] font-medium shadow-none hover:border-input hover:bg-card" aria-label="Choose columns">
                    <Columns3 className="!h-4 !w-4 text-muted-foreground" />
                    <span className="max-lg:hidden">Columns</span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  <DropdownMenuLabel>Show columns</DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  {p.toggleableColumns.map((c) => {
                    const col = table.getColumn(c.id);
                    if (!col) return null;
                    return (
                      <DropdownMenuCheckboxItem key={c.id} checked={col.getIsVisible()} onCheckedChange={(v) => col.toggleVisibility(!!v)} onSelect={(e) => e.preventDefault()}>
                        {c.label}
                      </DropdownMenuCheckboxItem>
                    );
                  })}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem className="text-[12px] text-muted-foreground" onSelect={() => setUserHidden(Object.fromEntries((p.defaultHidden ?? []).map((id) => [id, false])))}>
                    Reset to default
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>
      </div>

      {(p.newCount ?? 0) > 0 && (
        <div className={cn("mb-3 flex items-center justify-between gap-3 rounded-[10px] border border-[#C7D0F7] bg-[#EEF1FF] px-4 py-2.5 text-[13px] font-medium text-[#1F36B3]", p.headerRight && "md:hidden")} role="status">
          <span>
            {p.newCount} new {p.newCount === 1 ? p.noun.replace(/s$/, "") : p.noun} since you opened this page
          </span>
          <Button variant="link" size="sm" className="text-[13px]" onClick={p.onShowNew}>
            Show them
          </Button>
        </div>
      )}

      <div ref={topRef} className="overflow-clip rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(16,24,40,.04)]">
        {p.loaded && p.refreshFailed && (
          <p className={cn("m-0 flex items-center justify-between gap-3 border-b border-[#F3DCA8] bg-[#FFF7E6] px-6 py-2 text-[13px] font-medium text-[#7A4B00]", !p.online && "opacity-70")} role="alert">
            <span>{p.online ? "Couldn't refresh. These rows may be out of date." : "You're offline. These rows may be out of date."}</span>
            {p.online && (
              <Button variant="outline" onClick={p.onRetry} disabled={p.fetching}>
                Retry
              </Button>
            )}
          </p>
        )}
        <div className={cn("transition-opacity", p.loaded && p.fetching && "opacity-50")} aria-busy={p.fetching}>
          <div className={cn("overflow-x-auto", kind === "rows" && "pt-scroll-x")}>{body}</div>
        </div>
        {p.loaded && (kind === "rows" || p.page > 1) && (
          <footer className="flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-border bg-card px-6 py-2 text-[13px] max-md:px-4">
            <p className="m-0 text-xs text-muted-foreground max-md:basis-full" aria-live="polite">
              {p.rows.length > 0 ? (
                <>
                  Showing <strong className="font-semibold text-foreground [font-variant-numeric:tabular-nums]">{first}-{last}</strong> of{" "}
                  <strong className="font-semibold text-foreground [font-variant-numeric:tabular-nums]">{p.total}</strong>
                </>
              ) : (
                `No more ${p.noun}`
              )}
            </p>
            <label className="inline-flex items-center gap-2 text-xs text-muted-foreground max-md:hidden">
              <span>Rows per page</span>
              <Select value={String(p.size)} onValueChange={(v) => p.onSize(Number(v))}>
                <SelectTrigger className="h-8 w-[68px] text-xs" aria-label="Rows per page">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PAGE_SIZES.map((s) => (
                    <SelectItem key={s} value={String(s)}>
                      {s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            {focusIdx !== null && (
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground max-md:hidden" aria-hidden="true">
                <Kbd>↑</Kbd> <Kbd>↓</Kbd> move <Kbd>Enter</Kbd> open
              </span>
            )}
            <div className="ml-auto flex flex-wrap items-center gap-4 max-md:w-full">
              <nav className="flex items-center gap-3 max-md:w-full max-md:justify-between" aria-label="Pages">
                <span className="whitespace-nowrap text-xs text-muted-foreground [font-variant-numeric:tabular-nums]">
                  Page {p.page} of {Math.max(1, Math.ceil(p.total / p.size))}
                </span>
                <span className="flex items-center gap-2">
                  <Button variant="outline" size="sm" className="gap-1 max-md:h-11 max-md:min-w-24" onClick={p.onPrev} disabled={p.page <= 1 || p.fetching}>
                    <ChevronLeft className="!h-4 !w-4" />
                    Previous
                  </Button>
                  <Button variant="outline" size="sm" className="gap-1 max-md:h-11 max-md:min-w-24" onClick={p.onNext} disabled={!p.hasMore || p.fetching || !p.online}>
                    Next
                    <ChevronRight className="!h-4 !w-4" />
                  </Button>
                </span>
              </nav>
            </div>
          </footer>
        )}
      </div>
    </div>
  );
}

function Kbd({ children }: { children: ReactNode }): JSX.Element {
  return <kbd className="inline-grid h-[18px] min-w-[18px] place-items-center rounded border border-border bg-[#FAFBFC] px-1 text-[11px] font-medium text-[#4B5563]">{children}</kbd>;
}

function Blank({ icon: I, title, children }: { icon: LucideIcon; title: string; children: ReactNode }): JSX.Element {
  return (
    <div className="grid min-h-[280px] content-center justify-items-center gap-2 px-6 py-10 text-center max-md:min-h-[220px] max-md:px-4 max-md:py-8">
      <span className="mb-1 grid h-12 w-12 place-items-center rounded-full bg-secondary text-muted-foreground" aria-hidden="true">
        <I className="h-5 w-5" strokeWidth={1.75} />
      </span>
      <p className="m-0 text-[15px] font-semibold text-foreground">{title}</p>
      <div className="text-sm text-muted-foreground">{children}</div>
    </div>
  );
}

/** One icon button for every filter; a count badge when any is on. "Reset" puts the view back to its default. */
function FiltersPopover({ count, onClear, children }: { count: number; onClear: () => void; children: ReactNode }): JSX.Element {
  const [open, setOpen] = useState(false);
  const on = count > 0;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" className={cn("relative h-8 gap-1.5 text-[13px] font-medium", on && "border-primary text-primary")} aria-label={on ? `Filters, ${count} on` : "Filters"} aria-pressed={on}>
          <SlidersHorizontal className={cn("!h-4 !w-4", on ? "text-primary" : "text-muted-foreground")} />
          <span className="max-lg:hidden">Filters</span>
          {on && <span className="grid h-[18px] min-w-[18px] place-items-center rounded-full bg-primary px-1 font-mono text-[11px] font-semibold leading-none text-primary-foreground">{count}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" aria-label="Filters" className="w-[400px] p-0">
        <div className="max-h-[calc(100vh-18rem)] overflow-y-auto px-4 pt-3.5">{children}</div>
        <footer className="flex items-center justify-between gap-2 border-t border-[#F1F2F5] px-4 py-2.5">
          <Button
            variant="link"
            size="sm"
            className="px-0 text-[12px]"
            disabled={!on}
            onClick={() => {
              onClear();
              setOpen(false);
            }}
          >
            Reset
          </Button>
          <Button size="sm" onClick={() => setOpen(false)}>
            Done
          </Button>
        </footer>
      </PopoverContent>
    </Popover>
  );
}

/** One filter chip: a rounded toggle, blue when on. */
function Chip({ on, onClick, children, role = "checkbox" }: { on: boolean; onClick: () => void; children: ReactNode; role?: "checkbox" | "radio" }): JSX.Element {
  return (
    <button
      type="button"
      role={role}
      aria-checked={on}
      onClick={onClick}
      className={cn(
        "inline-flex h-7 items-center gap-1.5 rounded-full border border-input bg-card px-2.5 text-[12px] font-medium max-[899px]:h-11 max-[899px]:px-4 max-[899px]:text-[13px] text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        on && "border-primary bg-[#EEF1FF] font-semibold text-primary hover:bg-[#E3E8FF]",
      )}
    >
      {children}
    </button>
  );
}

/** A filter panel of several choices as chips: each tap applies at once. */
export function ChecksPanel({
  options,
  values,
  onChange,
}: {
  options: ReadonlyArray<{ key: string; label: string }>;
  values: string[];
  onChange: (next: string[]) => void;
}): JSX.Element {
  return (
    <div className="flex flex-wrap gap-1.5" role="group">
      {options.map((o) => {
        const on = values.includes(o.key);
        return (
          <Chip key={o.key} on={on} onClick={() => onChange(on ? values.filter((v) => v !== o.key) : [...values, o.key])}>
            {o.label}
          </Chip>
        );
      })}
    </div>
  );
}

/** A filter panel of one choice at a time (a status) as chips, each with its count. */
export function ChoicePanel<K extends string>({
  options,
  value,
  counts,
  onChange,
}: {
  options: ReadonlyArray<{ key: K; label: string }>;
  value: K;
  counts: Record<K, number> | null;
  onChange: (next: K) => void;
}): JSX.Element {
  return (
    <div className="flex flex-wrap gap-1.5" role="radiogroup">
      {options.map((o) => {
        const on = o.key === value;
        const n = counts?.[o.key];
        return (
          <Chip key={o.key} role="radio" on={on} onClick={() => onChange(o.key)}>
            {o.label}
            {n !== undefined && <span className={cn("text-[11px] [font-variant-numeric:tabular-nums]", on ? "text-primary/80" : "text-muted-foreground")}>{n}</span>}
          </Chip>
        );
      })}
    </div>
  );
}

export interface DatePreset {
  key: string;
  label: string;
  from: string;
  to: string;
}

/** YYYY-MM-DD as a local calendar day, and back; the filters are Nairobi days, the picker is day-only. */
const toDate = (ymd: string): Date | undefined => (ymd ? new Date(`${ymd}T12:00:00`) : undefined);
const toYmd = (d: Date | undefined): string => (d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` : "");

/** A filter panel for a from-to day range: presets, then a calendar range applied with a button. */
export function DateRangePanel({
  from,
  to,
  presets,
  onApply,
}: {
  from: string;
  to: string;
  presets: DatePreset[];
  onApply: (from: string, to: string) => void;
}): JSX.Element {
  const [range, setRange] = useState<{ from: Date | undefined; to: Date | undefined }>({ from: toDate(from), to: toDate(to) });
  const custom = !!from && !presets.some((pr) => pr.from === from && pr.to === to);
  const [pick, setPick] = useState(custom);
  const a = toYmd(range.from);
  const b = toYmd(range.to);
  return (
    <Collapsible open={pick} onOpenChange={setPick} className="grid gap-2">
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Presets">
        {presets.map((pr) => {
          const on = pr.from === from && pr.to === to;
          return (
            <Chip key={pr.key} role="radio" on={on} onClick={() => onApply(pr.from, pr.to)}>
              {pr.label}
            </Chip>
          );
        })}
        <CollapsibleTrigger asChild>
          <Button type="button" variant="outline" size="sm" className={cn("h-7 gap-1.5 rounded-full text-[12px] font-medium max-[899px]:h-11 max-[899px]:px-4 max-[899px]:text-[13px]", (custom || pick) && "border-primary bg-[#EEF1FF] font-semibold text-primary")} aria-pressed={pick}>
            <CalendarDays className="h-3.5 w-3.5" />
            {custom ? `${from}${to && to !== from ? ` to ${to}` : ""}` : "Dates"}
            <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", pick && "rotate-180")} />
          </Button>
        </CollapsibleTrigger>
      </div>
      <CollapsibleContent>
          <Calendar mode="range" className="mx-auto w-fit" selected={range.from ? { from: range.from, to: range.to } : undefined} onSelect={(r) => setRange({ from: r?.from, to: r?.to })} defaultMonth={range.from ?? new Date()} numberOfMonths={1} />
          <div className="flex items-center justify-between gap-2 px-1 text-[13px] text-muted-foreground">
            <span className="truncate">{a && b && a !== b ? `${a} to ${b}` : a ? `${a} only` : "Click a day; click another for a range"}</span>
            <Button type="button" size="sm" className="max-[899px]:h-11 max-[899px]:px-4" disabled={!a} onClick={() => onApply(a, b || a)}>
              Apply
            </Button>
          </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
