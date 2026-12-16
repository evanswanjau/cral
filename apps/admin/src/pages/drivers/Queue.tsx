import { fetchDriverQueue, type DriverListSort, type DriverQueueFilter, type DriverQueueRow } from "../../lib/drivers-api.js";
import { agoWords } from "../../lib/orders-view.js";
import { DRIVER_FILTERS, DRIVER_STATUS_VIEW, TONE_DOT, TONE_PILL } from "../../lib/queue-view.js";
import { nairobiDateTime } from "../../lib/review-cases.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { ChoicePanel, DataTable, type ColumnDef, type TableFilter } from "../../components/console/table/DataTable.js";
import { useSearchBox } from "../../components/console/table/filters.js";
import { usePagedTable, type TableSpec } from "../../components/console/table/usePagedTable.js";
import { Badge } from "@/components/ui/badge";

/**
 * The driver review queue (owner's call, 2026-10-18 - docs/plans/drivers.md).
 *
 * On the Portal table standard (`console/table/DataTable`, 2026-12-16,
 * after Bookings): a Status filter with counts ("To review" is the
 * default), search over the name, county and merchant, sort on when it
 * was sent and the name, 12 rows a page on the API's cursor, everything in
 * the URL. Oldest first by default, so the longest wait is at the top.
 */
const FILTERS = ["q"] as const;
type Filter = (typeof FILTERS)[number];
const SORTS = ["submitted", "name"] as const satisfies readonly DriverListSort[];
const TABS = DRIVER_FILTERS.map((t) => t.key);

const SPEC: TableSpec<Filter, DriverListSort, DriverQueueFilter> = {
  filters: FILTERS,
  sorts: SORTS,
  tabs: TABS,
  defaultTab: "open",
  defaultSort: { key: "submitted", dir: "asc" },
};

const sentCell = (r: DriverQueueRow): string => (r.submitted_at ? agoWords(r.submitted_at) : "Not sent");
const docsCell = (r: DriverQueueRow): string => `${r.docs_accepted} of 3`;
const flagsCell = (r: DriverQueueRow): string => [r.licence_expired && "Licence expired", !r.merchant_approved && "Account not approved"].filter(Boolean).join(", ");

function Pill({ r }: { r: DriverQueueRow }): JSX.Element {
  const view = DRIVER_STATUS_VIEW[r.status];
  return <Badge variant={TONE_PILL[view.tone]}>{view.label}</Badge>;
}

const COLUMNS: ColumnDef<DriverQueueRow, unknown>[] = [
  { id: "name", header: "Driver", cell: ({ row }) => <span className="font-semibold">{row.original.full_name}</span>, meta: { width: 20, sortKey: "name", title: (r) => r.full_name, skel: 70 } },
  { id: "county", header: "County", cell: ({ row }) => row.original.county, meta: { width: 12, quiet: true, title: (r) => r.county } },
  { id: "merchant", header: "Merchant", cell: ({ row }) => row.original.merchant_name, meta: { width: 20, title: (r) => r.merchant_name } },
  { id: "docs", header: "Documents", cell: ({ row }) => docsCell(row.original), meta: { width: 10, align: "right", quiet: true, title: (r) => `${docsCell(r)} documents accepted` } },
  {
    id: "flags",
    header: "Flags",
    cell: ({ row }) => (flagsCell(row.original) ? <span className="text-[#B45309]">{flagsCell(row.original)}</span> : <span className="text-muted-foreground">None</span>),
    meta: { width: 16, title: (r) => flagsCell(r) || "None" },
  },
  { id: "sent", header: "Sent", cell: ({ row }) => sentCell(row.original), meta: { width: 10, sortKey: "submitted", quiet: true, title: (r) => (r.submitted_at ? nairobiDateTime(r.submitted_at) : "Not sent") } },
  { id: "status", header: "Status", cell: ({ row }) => <Pill r={row.original} />, meta: { width: 12, noClip: true, skel: 70 } },
];

const SORT_OPTIONS: Array<{ key: DriverListSort; dir: "asc" | "desc"; label: string }> = [
  { key: "submitted", dir: "asc", label: "Longest waiting first" },
  { key: "submitted", dir: "desc", label: "Newest first" },
  { key: "name", dir: "asc", label: "Name A to Z" },
];

const TOGGLEABLE = [
  { id: "county", label: "County" },
  { id: "merchant", label: "Merchant" },
  { id: "docs", label: "Documents" },
  { id: "flags", label: "Flags" },
  { id: "sent", label: "Sent" },
];

const phoneRow = (r: DriverQueueRow) => (
  <>
    <span className="min-w-0 flex-1 truncate font-medium">{r.full_name}</span>
    <span className="min-w-0 max-w-[9rem] truncate text-[13px] text-muted-foreground">{r.merchant_name}</span>
    <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[13px] text-muted-foreground">
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full bg-current ${TONE_DOT[DRIVER_STATUS_VIEW[r.status].tone]}`} aria-label={DRIVER_STATUS_VIEW[r.status].label} role="img" />
      {sentCell(r)}
    </span>
  </>
);

export function Queue(): JSX.Element {
  usePageTitle("Drivers");
  const { rows, counts, params, state } = usePagedTable({
    key: ["admin", "drivers", "list"],
    spec: SPEC,
    fetchPage: async ({ tab, values, sort, size, after }) => {
      const r = await fetchDriverQueue({ status: tab, ...(values.q ? { q: values.q } : {}), sort: sort.key, dir: sort.dir, ...(after ? { cursor: after } : {}), pageSize: size });
      return { items: r.data, total: r.total, counts: r.counts, next_cursor: r.next_cursor, has_more: r.has_more };
    },
  });
  const v = params.values;
  const [text, setText] = useSearchBox(params, "q");
  const filters: TableFilter[] = [
    {
      key: "status",
      label: "Status",
      value: params.tab === "open" ? null : (DRIVER_FILTERS.find((t) => t.key === params.tab)?.label ?? null),
      onClear: () => params.setTab("open"),
      panel: () => <ChoicePanel options={DRIVER_FILTERS} value={params.tab} counts={counts} onChange={params.setTab} />,
    },
  ];
  return (
    <DataTable
      {...state}
      eyebrow="Review"
      title="Drivers"
      lede="Drivers merchants list for hire. Check the licence, national ID and KRA PIN, then approve. A driver can't be booked until their merchant's account is approved too."
      toggleableColumns={TOGGLEABLE}
      defaultHidden={["county"]}
      columnsKey="drivers"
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
      rowHref={(r) => `/drivers/${r.id}`}
      rowLabel={(r) => `${r.full_name}, ${r.county}, merchant ${r.merchant_name}, ${docsCell(r)} documents accepted, ${flagsCell(r) || "no flags"}, sent ${sentCell(r)}, ${DRIVER_STATUS_VIEW[r.status].label}`}
      phoneRow={phoneRow}
      noun="drivers"
      emptyTitle="No drivers to review"
      emptyBody="Nothing waits on a reviewer. Other statuses are under Filters."
    />
  );
}
