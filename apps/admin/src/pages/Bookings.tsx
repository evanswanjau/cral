import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchBookings, fetchNewBookingCount, type AdminBookingSort, type AdminBookingSummary, type AdminBookingTab, type AdminBookingType } from "../lib/bookings-api.js";
import {
  agoWords,
  BOOKING_PILL,
  BOOKING_STATUS_VIEW,
  BOOKING_TAB_OPTIONS,
  BOOKING_TYPE_OPTIONS,
  BOOKING_TYPE_WORDS,
  dayRangeWords,
  nairobiYmd,
  nairobiYmdPlus,
  pickupRangeWords,
} from "../lib/orders-view.js";
import { nairobiDateTime } from "../lib/review-cases.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { ChecksPanel, ChoicePanel, DataTable, DateRangePanel, type ColumnDef, type DatePreset, type TableFilter } from "../components/console/table/DataTable.js";
import { kesFigure } from "@cral/ui/v2";
import { Flag } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useDebounced, usePagedTable, type TableSpec } from "../components/console/table/usePagedTable.js";

/**
 * Read-only Portal view of every booking - no decision lives on this
 * screen; cancel/refund/dispute are a later phase.
 *
 * The first list on the Portal table standard (`console/table/DataTable`,
 * 2026-12-16, owner's spec): a Status filter with the API's counts, search
 * (ref, renter, owner, registration - the API's `q`), Type, Pickup and
 * Requested filters, sort on Pickup, Requested and Total, 12 rows a page
 * (25, 50) on the API's cursor, everything in the URL, a 30-second poll
 * for new bookings, and a row that opens `/bookings/:id`. The query key
 * keeps v1's `["admin", "bookings", "list"]` prefix so anything that
 * invalidates it still re-reads the list.
 *
 * "Total (KES)" is the booking's gross, what the renter pays, as a bare
 * figure. Staff only: no commission percentage and no deposit here
 * (CLAUDE.md).
 */
const FILTERS = ["q", "type", "pickupFrom", "pickupTo", "requestedFrom", "requestedTo", "flagged"] as const;
type Filter = (typeof FILTERS)[number];
const SORTS = ["requested", "pickup", "total"] as const satisfies readonly AdminBookingSort[];
const TABS = BOOKING_TAB_OPTIONS.map((t) => t.key);

const SPEC: TableSpec<Filter, AdminBookingSort, AdminBookingTab> = {
  filters: FILTERS,
  sorts: SORTS,
  tabs: TABS,
  defaultTab: "all",
  defaultSort: { key: "requested", dir: "desc" },
};

const NEW_POLL_MS = 30_000;

/** The whole figure, no currency: "KES" is in the header. */
const figure = kesFigure;

const plate = "inline-block max-w-[72px] min-[1100px]:max-w-24 truncate rounded bg-[#F1F2F5] px-1.5 py-px align-middle font-mono text-[10px] font-semibold leading-[1.4] tracking-[.02em] text-[#4B5563]";

const vehicleCell = (b: AdminBookingSummary) =>
  b.vehicle_name ? (
    <>
      {b.registration && <span className={`${plate} mr-1.5`}>{b.registration}</span>}
      <span className="align-middle">{b.vehicle_name}</span>
    </>
  ) : (
    <span className="align-middle">{b.driver_name ?? "Vehicle no longer on file"}</span>
  );
const vehicleWords = (b: AdminBookingSummary) => (b.vehicle_name ? [b.registration, b.vehicle_name].filter(Boolean).join(" ") : (b.driver_name ?? "Vehicle no longer on file"));

/**
 * TanStack column defs. Sorting, paging and filtering run on the server;
 * `meta` carries the spec's width, alignment, sort key and `title` text.
 */
const COLUMNS: ColumnDef<AdminBookingSummary, unknown>[] = [
  {
    id: "ref",
    header: "Ref",
    cell: ({ row }) => (
      <span className="inline-flex items-center gap-1.5">
        <span className="font-mono text-xs font-semibold tracking-[.01em] text-foreground group-hover:underline group-hover:decoration-primary group-hover:underline-offset-[3px]">{row.original.ref}</span>
        {row.original.flagged && <Flag className="h-3 w-3 shrink-0 fill-[#E5383B] text-[#E5383B]" aria-label="Flagged for follow-up" />}
      </span>
    ),
    meta: { width: 14, noClip: true, skel: 75 },
  },
  { id: "vehicle", header: "Vehicle", cell: ({ row }) => vehicleCell(row.original), meta: { width: 24, title: vehicleWords } },
  { id: "type", header: "Type", cell: ({ row }) => BOOKING_TYPE_WORDS[row.original.type], meta: { width: 10, quiet: true, title: (b) => BOOKING_TYPE_WORDS[b.type] } },
  { id: "renter", header: "Renter", cell: ({ row }) => row.original.hirer_name, meta: { width: 18, title: (b) => b.hirer_name } },
  {
    id: "owner",
    header: "Owner",
    cell: ({ row }) => row.original.merchant_name ?? <span className="text-muted-foreground">Not on file</span>,
    meta: { width: 16, title: (b) => b.merchant_name ?? "Not on file" },
  },
  { id: "pickup", header: "Pickup", cell: ({ row }) => pickupRangeWords(row.original), meta: { width: 14, sortKey: "pickup", title: pickupRangeWords } },
  {
    id: "requested",
    header: "Requested",
    cell: ({ row }) => agoWords(row.original.created_at),
    meta: { width: 12, sortKey: "requested", quiet: true, title: (b) => nairobiDateTime(b.created_at) },
  },
  {
    id: "total",
    header: "Total",
    cell: ({ row }) => figure(row.original.gross.amount),
    meta: { width: 12, align: "right", strong: true, sortKey: "total", title: (b) => `KES ${figure(b.gross.amount)}` },
  },
  { id: "status", header: "Status", cell: ({ row }) => <Pill b={row.original} />, meta: { width: 18, noClip: true, skel: 70 } },
];

function Pill({ b }: { b: AdminBookingSummary }): JSX.Element {
  return (
    <Badge variant={BOOKING_PILL[b.status]}>{BOOKING_STATUS_VIEW[b.status].label}</Badge>
  );
}

/** The Sort menu, in words; the same three orders the headers cycle. */
const SORT_OPTIONS: Array<{ key: AdminBookingSort; dir: "asc" | "desc"; label: string }> = [
  { key: "requested", dir: "desc", label: "Newest first" },
  { key: "requested", dir: "asc", label: "Oldest first" },
  { key: "pickup", dir: "asc", label: "Pickup: soonest" },
  { key: "pickup", dir: "desc", label: "Pickup: latest" },
  { key: "total", dir: "desc", label: "Total: high to low" },
  { key: "total", dir: "asc", label: "Total: low to high" },
];

/** The columns a reader may hide; Ref and Status always show. Type, Owner and Requested start off: Type is a filter, Owner is searchable, Requested is the default order. */
const DEFAULT_HIDDEN = ["type", "owner", "requested"];

const TOGGLEABLE = [
  { id: "vehicle", label: "Vehicle" },
  { id: "type", label: "Type" },
  { id: "renter", label: "Renter" },
  { id: "owner", label: "Owner" },
  { id: "pickup", label: "Pickup" },
  { id: "requested", label: "Requested" },
  { id: "total", label: "Total" },
];

const phoneRow = (b: AdminBookingSummary) => (
  <>
    {b.registration ? <span className={`${plate} max-w-[84px] shrink-0`}>{b.registration}</span> : <span className={`${plate} shrink-0 font-medium text-muted-foreground`}>{b.driver_name ? "Driver" : "No plate"}</span>}
    <span className="min-w-0 flex-1 truncate font-medium">{b.vehicle_name ?? b.driver_name ?? "Vehicle no longer on file"}</span>
    <span className="shrink-0 whitespace-nowrap text-[13px] text-muted-foreground">{pickupRangeWords(b)}</span>
    <span className="inline-flex min-w-16 shrink-0 items-center justify-end gap-1.5 whitespace-nowrap font-semibold">
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${STATUS_DOT[BOOKING_PILL[b.status]]}`} aria-label={BOOKING_STATUS_VIEW[b.status].label} role="img" />
      {figure(b.gross.amount)}
    </span>
  </>
);

/** The pill colours as a dot, for the phone list's amount. */
const STATUS_DOT: Record<(typeof BOOKING_PILL)[keyof typeof BOOKING_PILL], string> = {
  green: "bg-[#13724A]",
  teal: "bg-[#0F766E]",
  blue: "bg-[#2B47D9]",
  amber: "bg-[#B45309]",
  red: "bg-[#E5383B]",
  grey: "bg-[#6B7280]",
};

/** The date filters' presets, as Nairobi days. */
function presets(): DatePreset[] {
  const today = nairobiYmd();
  return [
    { key: "today", label: "Today", from: today, to: today },
    { key: "next7", label: "Next 7 days", from: today, to: nairobiYmdPlus(7) },
    { key: "last30", label: "Last 30 days", from: nairobiYmdPlus(-30), to: today },
  ];
}

/** A tag's words: the preset's name when the range is one, else the days. */
function rangeTag(from: string, to: string, all: DatePreset[]): string | null {
  const hit = all.find((pr) => pr.from === from && pr.to === to);
  return hit ? hit.label.toLowerCase() : dayRangeWords(from, to);
}

export function Bookings(): JSX.Element {
  usePageTitle("Bookings");
  const queryClient = useQueryClient();
  const { rows, counts, params, state } = usePagedTable({
    key: ["admin", "bookings", "list"],
    spec: SPEC,
    fetchPage: ({ tab, values, sort, size, after }) =>
      fetchBookings({
        ...(tab !== "all" ? { status: tab } : {}),
        ...(values.q ? { q: values.q } : {}),
        ...(values.type ? { type: values.type.split(",") as AdminBookingType[] } : {}),
        ...(values.pickupFrom ? { pickupFrom: values.pickupFrom } : {}),
        ...(values.pickupTo ? { pickupTo: values.pickupTo } : {}),
        ...(values.requestedFrom ? { requestedFrom: values.requestedFrom } : {}),
        ...(values.requestedTo ? { requestedTo: values.requestedTo } : {}),
        ...(values.flagged ? { flagged: true } : {}),
        sort: sort.key,
        dir: sort.dir,
        ...(after ? { cursor: after } : {}),
        pageSize: size,
      }),
  });
  const v = params.values;

  // The search box types freely; the URL (and the API) get it once typing
  // pauses and it is 2+ characters. Clear all empties the box too.
  const [text, setText] = useState(v.q);
  const settled = useDebounced(text).trim();
  useEffect(() => {
    const next = settled.length >= 2 ? settled : "";
    if (next !== v.q) params.set("q", next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled]);
  useEffect(() => {
    if (v.q !== text.trim() && !(v.q === "" && text.trim().length < 2)) setText(v.q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v.q]);

  // New bookings since the page opened: polled, never pushed into the rows.
  const openedAt = useRef(new Date().toISOString());
  const fresh = useQuery({
    queryKey: ["admin", "bookings", "new-count", openedAt.current],
    queryFn: () => fetchNewBookingCount(openedAt.current),
    refetchInterval: NEW_POLL_MS,
    enabled: state.online,
  });
  const showNew = () => {
    openedAt.current = new Date().toISOString();
    void queryClient.invalidateQueries({ queryKey: ["admin", "bookings", "list"] });
    void queryClient.resetQueries({ queryKey: ["admin", "bookings", "new-count"] });
    params.resetToTop();
    window.scrollTo({ top: 0 });
  };

  const all = presets();
  const types = v.type ? (v.type.split(",") as AdminBookingType[]) : [];
  const dateFilter = (key: string, label: string, from: Filter, to: Filter): TableFilter => {
    const patch = (a: string, b: string): Partial<Record<Filter, string>> => {
      const out: Partial<Record<Filter, string>> = {};
      out[from] = a;
      out[to] = b;
      return out;
    };
    return {
      key,
      label,
      value: rangeTag(v[from], v[to], all),
      onClear: () => params.setMany(patch("", "")),
      panel: (close) => (
        <DateRangePanel
          from={v[from]}
          to={v[to]}
          presets={all}
          onApply={(a, b) => {
            params.setMany(patch(a, b));
            close();
          }}
        />
      ),
    };
  };
  const filters: TableFilter[] = [
    {
      key: "status",
      label: "Status",
      value: params.tab === "all" ? null : (BOOKING_TAB_OPTIONS.find((t) => t.key === params.tab)?.label ?? null),
      onClear: () => params.setTab("all"),
      panel: () => <ChoicePanel options={BOOKING_TAB_OPTIONS} value={params.tab} counts={counts} onChange={params.setTab} />,
    },
    {
      key: "type",
      label: "Type",
      value: types.length ? types.map((t) => BOOKING_TYPE_WORDS[t]).join(", ") : null,
      onClear: () => params.set("type", ""),
      panel: () => <ChecksPanel options={BOOKING_TYPE_OPTIONS} values={types} onChange={(next) => params.set("type", next.join(","))} />,
    },
    dateFilter("pickup", "Pickup", "pickupFrom", "pickupTo"),
    dateFilter("requested", "Requested", "requestedFrom", "requestedTo"),
    {
      key: "flagged",
      label: "Follow-up",
      value: v.flagged ? "Flagged only" : null,
      onClear: () => params.set("flagged", ""),
      panel: () => <ChecksPanel options={[{ key: "1", label: "Flagged for follow-up only" }]} values={v.flagged ? ["1"] : []} onChange={(next) => params.set("flagged", next.length ? "1" : "")} />,
    },
  ];


  return (
    <DataTable
      {...state}
      eyebrow="Operations"
      title="Bookings"
      lede="Every hire request: cars, drivers, trucks and machines."
      headerRight={
        <>
          {(fresh.data?.count ?? 0) > 0 && (
            <Button variant="outline" className="border-[#C7D0F7] bg-[#EEF1FF] text-[#1F36B3] hover:bg-[#E3E8FF]" onClick={showNew}>
              <span className="h-2 w-2 rounded-full bg-primary" aria-hidden="true" />
              {fresh.data!.count} new
            </Button>
          )}
        </>
      }
      toggleableColumns={TOGGLEABLE}
      defaultHidden={DEFAULT_HIDDEN}
      columnsKey="bookings"
      search={{ value: text, onChange: setText, placeholder: "Filter by ref, renter, owner or plate" }}
      filters={filters}
      narrowed={params.tab !== "all" || FILTERS.some((f) => !!v[f])}
      onClearAll={() => {
        setText("");
        params.clear();
      }}
      columns={COLUMNS}
      sort={params.sort}
      onSort={params.cycleSort}
      sortOptions={SORT_OPTIONS}
      onSortSet={params.setSort}
      rows={rows}
      rowKey={(b) => b.id}
      rowHref={(b) => `/bookings/${b.id}`}
      rowLabel={(b) =>
        `${b.ref}, ${vehicleWords(b)}, ${BOOKING_TYPE_WORDS[b.type]}, renter ${b.hirer_name}, owner ${b.merchant_name ?? "not on file"}, pickup ${pickupRangeWords(b)}, requested ${agoWords(b.created_at)}, KES ${figure(b.gross.amount)}, ${BOOKING_STATUS_VIEW[b.status].label}`
      }
      phoneRow={phoneRow}
      noun="bookings"
      emptyTitle="No bookings yet"
      emptyBody="Hire requests show here as soon as a renter sends one."
      newCount={fresh.data?.count ?? 0}
      onShowNew={showNew}
    />
  );
}
