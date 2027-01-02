import { useEffect } from "react";
import { nairobiDeadline } from "@cral/types";
import { useNavigate, useSearchParams } from "react-router-dom";
import { fetchRenters, type RenterListSort, type RenterQueueRow } from "../lib/renters-api.js";
import { renterFilterFrom, type RenterFilter } from "../lib/renters-filter.js";
import { agoWords } from "../lib/orders-view.js";
import { RENTER_STATUS_VIEW, TONE_DOT, TONE_PILL } from "../lib/queue-view.js";
import { nairobiDate, nairobiDateTime } from "../lib/review-cases.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { ChoicePanel, DataTable, type ColumnDef, type TableFilter } from "../components/console/table/DataTable.js";
import { useSearchBox } from "../components/console/table/filters.js";
import { usePagedTable, type TableSpec } from "../components/console/table/usePagedTable.js";
import { Badge } from "@/components/ui/badge";

/**
 * The renter document review queue - the real decision path the
 * documents_required booking gate and the pickup handover gate both key
 * off.
 *
 * On the Portal table standard (`console/table/DataTable`, 2026-12-16,
 * after Bookings): a Status filter with counts, search over name, email
 * and phone, sort on waiting (the queue's own order), last upload, name
 * and joined, 12 rows a page on the API's cursor, everything in the URL.
 * The Inbox's Renters row still links `?filter=pending` (O1); that older
 * key is read once and rewritten as `?status=pending`.
 */
const FILTERS = ["q"] as const;
type Filter = (typeof FILTERS)[number];
const SORTS = ["waiting", "uploaded", "name", "joined"] as const satisfies readonly RenterListSort[];
const TAB_OPTIONS: ReadonlyArray<{ key: RenterFilter; label: string }> = [
  { key: "all", label: "All" },
  { key: "pending", label: "Pending" },
  { key: "verified", label: "Verified" },
  { key: "rejected", label: "Rejected" },
];
const TABS = TAB_OPTIONS.map((t) => t.key);

const SPEC: TableSpec<Filter, RenterListSort, RenterFilter> = {
  filters: FILTERS,
  sorts: SORTS,
  tabs: TABS,
  defaultTab: "all",
  defaultSort: { key: "waiting", dir: "desc" },
};

function Pill({ r }: { r: RenterQueueRow }): JSX.Element {
  const view = RENTER_STATUS_VIEW[r.status];
  return <Badge variant={TONE_PILL[view.tone]}>{view.label}</Badge>;
}

/** An accepted hire's dates run out then unless these papers are cleared (HS5). */
function Holding({ r }: { r: RenterQueueRow }): JSX.Element | null {
  return r.holding_until ? <Badge variant="amber">{nairobiDeadline(r.holding_until)}</Badge> : null;
}

const COLUMNS: ColumnDef<RenterQueueRow, unknown>[] = [
  { id: "name", header: "Renter", cell: ({ row }) => <span className="font-semibold">{row.original.name}</span>, meta: { width: 20, sortKey: "name", title: (r) => r.name, skel: 70 } },
  { id: "email", header: "Email", cell: ({ row }) => row.original.email, meta: { width: 22, quiet: true, title: (r) => r.email } },
  { id: "phone", header: "Phone", cell: ({ row }) => row.original.phone ?? <span className="text-muted-foreground">Not on file</span>, meta: { width: 14, quiet: true, title: (r) => r.phone ?? "Not on file" } },
  { id: "uploaded", header: "Last upload", cell: ({ row }) => agoWords(row.original.uploaded_at), meta: { width: 12, sortKey: "uploaded", quiet: true, title: (r) => nairobiDateTime(r.uploaded_at) } },
  { id: "joined", header: "Joined", cell: ({ row }) => nairobiDate(row.original.member_since), meta: { width: 10, sortKey: "joined", quiet: true, title: (r) => nairobiDateTime(r.member_since) } },
  { id: "holding", header: "Holding a car until", cell: ({ row }) => <Holding r={row.original} />, meta: { width: 14, noClip: true, title: (r) => (r.holding_until ? nairobiDateTime(r.holding_until) : "") } },
  { id: "status", header: "Status", cell: ({ row }) => <Pill r={row.original} />, meta: { width: 10, noClip: true, skel: 70 } },
];

const SORT_OPTIONS: Array<{ key: RenterListSort; dir: "asc" | "desc"; label: string }> = [
  { key: "waiting", dir: "desc", label: "Most waiting first" },
  { key: "uploaded", dir: "desc", label: "Latest upload first" },
  { key: "uploaded", dir: "asc", label: "Oldest upload first" },
  { key: "name", dir: "asc", label: "Name A to Z" },
  { key: "joined", dir: "desc", label: "Newest members first" },
];

const TOGGLEABLE = [
  { id: "email", label: "Email" },
  { id: "phone", label: "Phone" },
  { id: "uploaded", label: "Last upload" },
  { id: "joined", label: "Joined" },
];
const DEFAULT_HIDDEN = ["joined"];

const phoneRow = (r: RenterQueueRow) => (
  <>
    <span className="min-w-0 flex-1 truncate font-medium">{r.name}</span>
    <span className="min-w-0 max-w-[10rem] truncate text-[13px] text-muted-foreground">{r.email}</span>
    <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[13px] text-muted-foreground">
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full bg-current ${TONE_DOT[RENTER_STATUS_VIEW[r.status].tone]}`} aria-label={RENTER_STATUS_VIEW[r.status].label} role="img" />
      {r.holding_until ? `Holds a car until ${nairobiDeadline(r.holding_until)}` : agoWords(r.uploaded_at)}
    </span>
  </>
);

export function Renters(): JSX.Element {
  usePageTitle("Renters");

  // The Inbox links `?filter=pending`: read it once and move it to `status`.
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const legacy = searchParams.has("filter") && !searchParams.has("status") ? renterFilterFrom(searchParams) : null;
  useEffect(() => {
    if (legacy === null) return;
    const next = new URLSearchParams(searchParams);
    next.delete("filter");
    if (legacy !== "all") next.set("status", legacy);
    navigate({ search: next.toString() ? `?${next.toString()}` : "" }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [legacy]);

  const { rows, counts, params, state } = usePagedTable({
    key: ["admin", "renters", "list"],
    spec: SPEC,
    fetchPage: async ({ tab, values, sort, size, after }) => {
      const r = await fetchRenters({
        status: tab,
        ...(values.q ? { q: values.q } : {}),
        sort: sort.key,
        dir: sort.dir,
        ...(after ? { cursor: after } : {}),
        pageSize: size,
      });
      return { items: r.data, total: r.total, counts: r.counts, next_cursor: r.next_cursor, has_more: r.has_more };
    },
  });
  const v = params.values;
  const [text, setText] = useSearchBox(params, "q");

  const filters: TableFilter[] = [
    {
      key: "status",
      label: "Status",
      value: params.tab === "all" ? null : (TAB_OPTIONS.find((t) => t.key === params.tab)?.label ?? null),
      onClear: () => params.setTab("all"),
      panel: () => <ChoicePanel options={TAB_OPTIONS} value={params.tab} counts={counts} onChange={params.setTab} />,
    },
  ];

  return (
    <DataTable
      {...state}
      eyebrow="People"
      title="Renters"
      lede="Everyone who has uploaded an ID or licence. A renter can send a booking request the moment both are uploaded, but can't pay until you clear them. Renters whose papers are holding a car come first."
      toggleableColumns={TOGGLEABLE}
      defaultHidden={DEFAULT_HIDDEN}
      columnsKey="renters"
      search={{ value: text, onChange: setText, placeholder: "Filter by name, email or phone" }}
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
      rowKey={(r) => r.user_id}
      rowHref={(r) => `/renters/${r.user_id}`}
      rowLabel={(r) => `${r.name}, ${r.email}, uploaded ${agoWords(r.uploaded_at)}, ${r.holding_until ? `holding a car until ${nairobiDeadline(r.holding_until)}, ` : ""}${RENTER_STATUS_VIEW[r.status].label}`}
      phoneRow={phoneRow}
      noun="renters"
      emptyTitle="No renters yet"
      emptyBody="A renter is listed once they upload an ID or a licence."
    />
  );
}
