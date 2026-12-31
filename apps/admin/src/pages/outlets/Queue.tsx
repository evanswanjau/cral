import { fetchOutletQueue, type OutletListSort, type OutletQueueFilter, type OutletQueueRow } from "../../lib/outlets-api.js";
import { agoWords } from "../../lib/orders-view.js";
import { OUTLET_FILTERS, OUTLET_STATUS_VIEW, TONE_DOT, TONE_PILL } from "../../lib/queue-view.js";
import { nairobiDateTime } from "../../lib/review-cases.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { ChecksPanel, ChoicePanel, DataTable, type ColumnDef, type TableFilter } from "../../components/console/table/DataTable.js";
import { useSearchBox } from "../../components/console/table/filters.js";
import { usePagedTable, type TableSpec } from "../../components/console/table/usePagedTable.js";
import { Badge } from "@/components/ui/badge";

/**
 * The outlet queue (Phase 4 GS1 - docs/decisions/garage.md): merchants'
 * premises waiting for a visit and a decision.
 *
 * On the Portal table standard (`console/table/DataTable`, 2026-12-16,
 * after Bookings): a Status filter with counts ("To review" is the
 * default), a Kind filter (garage or parts shop), search over the name,
 * county and merchant, sort on when it was sent and the name, 12 rows a
 * page on the API's cursor, everything in the URL. Oldest first by default.
 */
const FILTERS = ["q", "kind"] as const;
type Filter = (typeof FILTERS)[number];
const SORTS = ["submitted", "name"] as const satisfies readonly OutletListSort[];
const TABS = OUTLET_FILTERS.map((t) => t.key);
const KIND_OPTIONS = [
  { key: "garage", label: "Garage" },
  { key: "parts", label: "Parts shop" },
] as const;

const SPEC: TableSpec<Filter, OutletListSort, OutletQueueFilter> = {
  filters: FILTERS,
  sorts: SORTS,
  tabs: TABS,
  defaultTab: "open",
  defaultSort: { key: "submitted", dir: "asc" },
};

const kindWords = (r: OutletQueueRow): string => (r.kind === "parts" ? "Parts shop" : "Garage");
const sentCell = (r: OutletQueueRow): string => (r.submitted_at ? agoWords(r.submitted_at) : "Not sent");
const visitCell = (r: OutletQueueRow): string => (r.visited ? "Recorded" : "Not yet");

function Pill({ r }: { r: OutletQueueRow }): JSX.Element {
  const view = OUTLET_STATUS_VIEW[r.status];
  return <Badge variant={TONE_PILL[view.tone]}>{view.label}</Badge>;
}

const COLUMNS: ColumnDef<OutletQueueRow, unknown>[] = [
  { id: "name", header: "Outlet", cell: ({ row }) => <span className="font-semibold">{row.original.name}</span>, meta: { width: 22, sortKey: "name", title: (r) => r.name, skel: 70 } },
  { id: "kind", header: "Kind", cell: ({ row }) => kindWords(row.original), meta: { width: 10, quiet: true, title: kindWords } },
  { id: "county", header: "County", cell: ({ row }) => row.original.county, meta: { width: 12, quiet: true, title: (r) => r.county } },
  { id: "merchant", header: "Merchant", cell: ({ row }) => row.original.merchant_name, meta: { width: 20, title: (r) => r.merchant_name } },
  { id: "visit", header: "Visit", cell: ({ row }) => (row.original.visited ? "Recorded" : <span className="text-muted-foreground">Not yet</span>), meta: { width: 9, quiet: true, title: visitCell } },
  { id: "reviewer", header: "Reviewer", cell: ({ row }) => row.original.assignee_name ?? <span className="text-muted-foreground">Nobody</span>, meta: { width: 12, quiet: true, title: (r) => r.assignee_name ?? "Nobody" } },
  { id: "sent", header: "Sent", cell: ({ row }) => sentCell(row.original), meta: { width: 9, sortKey: "submitted", quiet: true, title: (r) => (r.submitted_at ? nairobiDateTime(r.submitted_at) : "Not sent") } },
  { id: "status", header: "Status", cell: ({ row }) => <Pill r={row.original} />, meta: { width: 12, noClip: true, skel: 70 } },
];

const SORT_OPTIONS: Array<{ key: OutletListSort; dir: "asc" | "desc"; label: string }> = [
  { key: "submitted", dir: "asc", label: "Longest waiting first" },
  { key: "submitted", dir: "desc", label: "Newest first" },
  { key: "name", dir: "asc", label: "Name A to Z" },
];

const TOGGLEABLE = [
  { id: "kind", label: "Kind" },
  { id: "county", label: "County" },
  { id: "merchant", label: "Merchant" },
  { id: "visit", label: "Visit" },
  { id: "reviewer", label: "Reviewer" },
  { id: "sent", label: "Sent" },
];

const phoneRow = (r: OutletQueueRow) => (
  <>
    <span className="min-w-0 flex-1 truncate font-medium">{r.name}</span>
    <span className="min-w-0 max-w-[9rem] truncate text-[13px] text-muted-foreground">{r.county}</span>
    <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[13px] text-muted-foreground">
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full bg-current ${TONE_DOT[OUTLET_STATUS_VIEW[r.status].tone]}`} aria-label={OUTLET_STATUS_VIEW[r.status].label} role="img" />
      {sentCell(r)}
    </span>
  </>
);

export function Queue(): JSX.Element {
  usePageTitle("Outlets");
  const { rows, counts, params, state } = usePagedTable({
    key: ["admin", "outlets", "list"],
    spec: SPEC,
    fetchPage: async ({ tab, values, sort, size, after }) => {
      const r = await fetchOutletQueue({
        status: tab,
        ...(values.q ? { q: values.q } : {}),
        ...(values.kind === "garage" || values.kind === "parts" ? { kind: values.kind } : {}),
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
  const kinds = v.kind ? v.kind.split(",") : [];
  const filters: TableFilter[] = [
    {
      key: "status",
      label: "Status",
      value: params.tab === "open" ? null : (OUTLET_FILTERS.find((t) => t.key === params.tab)?.label ?? null),
      onClear: () => params.setTab("open"),
      panel: () => <ChoicePanel options={OUTLET_FILTERS} value={params.tab} counts={counts} onChange={params.setTab} />,
    },
    {
      key: "kind",
      label: "Kind",
      value: kinds.length ? kinds.map((k) => KIND_OPTIONS.find((o) => o.key === k)?.label ?? k).join(", ") : null,
      onClear: () => params.set("kind", ""),
      // The API takes one kind; both ticked means no narrowing.
      panel: () => <ChecksPanel options={KIND_OPTIONS} values={kinds} onChange={(next) => params.set("kind", next.length === 1 ? next[0]! : "")} />,
    },
  ];
  return (
    <DataTable
      {...state}
      eyebrow="Review"
      title="Outlets"
      lede="Merchants' premises. Someone visits each address, then the checklist records what they found. An outlet can't go live until its merchant's account is approved too."
      toggleableColumns={TOGGLEABLE}
      defaultHidden={["reviewer"]}
      columnsKey="outlets"
      search={{ value: text, onChange: setText, placeholder: "Filter by name, county or merchant" }}
      filters={filters}
      narrowed={params.tab !== "open" || FILTERS.some((f) => !!v[f])}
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
      rowKey={(r) => r.id}
      rowHref={(r) => `/outlets/${r.id}`}
      rowLabel={(r) => `${r.name}, ${kindWords(r)}, ${r.county}, merchant ${r.merchant_name}, visit ${visitCell(r)}, reviewer ${r.assignee_name ?? "nobody"}, sent ${sentCell(r)}, ${OUTLET_STATUS_VIEW[r.status].label}`}
      phoneRow={phoneRow}
      noun="outlets"
      emptyTitle="No outlets to review"
      emptyBody="Nothing waits on a reviewer. Other statuses are under Filters."
    />
  );
}
