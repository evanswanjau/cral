import { Link } from "react-router-dom";
import { fetchSaleQueue, type SaleListSort, type SaleQueueFilter, type SaleQueueRow } from "../../lib/sales-api.js";
import { agoWords } from "../../lib/orders-view.js";
import { SALE_FILTERS, SALE_STATUS_VIEW, TONE_DOT, TONE_PILL } from "../../lib/queue-view.js";
import { nairobiDateTime } from "../../lib/review-cases.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { ChoicePanel, DataTable, type ColumnDef, type TableFilter } from "../../components/console/table/DataTable.js";
import { useSearchBox } from "../../components/console/table/filters.js";
import { usePagedTable, type TableSpec } from "../../components/console/table/usePagedTable.js";
import { kesFigure } from "@cral/ui/v2";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

/**
 * The sale-listing queue (Phase 6 CS2 - docs/decisions/car-sales.md): cars
 * merchants want to sell, waiting for a logbook and photo check.
 *
 * On the Portal table standard (`console/table/DataTable`, 2026-12-16,
 * after Bookings): a Status filter with counts ("To review" is the
 * default), search over the ref, plate, car, county and merchant, sort on
 * when it was sent and the asking price, 12 rows a page on the API's
 * cursor, everything in the URL. Oldest first by default. Sales money and
 * reported listings keep their own screens, linked from the header.
 */
const FILTERS = ["q"] as const;
type Filter = (typeof FILTERS)[number];
const SORTS = ["submitted", "price"] as const satisfies readonly SaleListSort[];
const TABS = SALE_FILTERS.map((t) => t.key);

const SPEC: TableSpec<Filter, SaleListSort, SaleQueueFilter> = {
  filters: FILTERS,
  sorts: SORTS,
  tabs: TABS,
  defaultTab: "open",
  defaultSort: { key: "submitted", dir: "asc" },
};

const figure = kesFigure;

const plate = "inline-block max-w-[72px] min-[1100px]:max-w-24 truncate rounded bg-[#F1F2F5] px-1.5 py-px align-middle font-mono text-[10px] font-semibold leading-[1.4] tracking-[.02em] text-[#4B5563]";
const sentCell = (r: SaleQueueRow): string => (r.submitted_at ? agoWords(r.submitted_at) : "Not sent");
const flagsCell = (r: SaleQueueRow): string => [!r.merchant_approved && "Account not approved", r.open_reports > 0 && `${r.open_reports} open ${r.open_reports === 1 ? "report" : "reports"}`].filter(Boolean).join(", ");

function Pill({ r }: { r: SaleQueueRow }): JSX.Element {
  const view = SALE_STATUS_VIEW[r.status];
  return <Badge variant={TONE_PILL[view.tone]}>{view.label}</Badge>;
}

const COLUMNS: ColumnDef<SaleQueueRow, unknown>[] = [
  {
    id: "ref",
    header: "Ref",
    cell: ({ row }) => <span className="font-mono text-xs font-semibold tracking-[.01em] text-foreground group-hover:underline group-hover:decoration-primary group-hover:underline-offset-[3px]">{row.original.ref}</span>,
    meta: { width: 11, noClip: true, skel: 75 },
  },
  {
    id: "car",
    header: "Car",
    cell: ({ row }) => (
      <>
        <span className={`${plate} mr-1.5`}>{row.original.registration}</span>
        <span className="align-middle">{row.original.title}</span>
      </>
    ),
    meta: { width: 24, title: (r) => `${r.registration} ${r.title}` },
  },
  { id: "county", header: "County", cell: ({ row }) => row.original.county, meta: { width: 10, quiet: true, title: (r) => r.county } },
  { id: "merchant", header: "Merchant", cell: ({ row }) => row.original.merchant_name, meta: { width: 16, title: (r) => r.merchant_name } },
  {
    id: "flags",
    header: "Flags",
    cell: ({ row }) => (flagsCell(row.original) ? <span className="text-[#B45309]">{flagsCell(row.original)}</span> : <span className="text-muted-foreground">None</span>),
    meta: { width: 14, title: (r) => flagsCell(r) || "None" },
  },
  { id: "price", header: "Asking", cell: ({ row }) => figure(row.original.asking_price.amount), meta: { width: 10, align: "right", strong: true, sortKey: "price", title: (r) => `KES ${figure(r.asking_price.amount)}` } },
  { id: "sent", header: "Sent", cell: ({ row }) => sentCell(row.original), meta: { width: 8, sortKey: "submitted", quiet: true, title: (r) => (r.submitted_at ? nairobiDateTime(r.submitted_at) : "Not sent") } },
  { id: "status", header: "Status", cell: ({ row }) => <Pill r={row.original} />, meta: { width: 11, noClip: true, skel: 70 } },
];

const SORT_OPTIONS: Array<{ key: SaleListSort; dir: "asc" | "desc"; label: string }> = [
  { key: "submitted", dir: "asc", label: "Longest waiting first" },
  { key: "submitted", dir: "desc", label: "Newest first" },
  { key: "price", dir: "desc", label: "Asking: high to low" },
  { key: "price", dir: "asc", label: "Asking: low to high" },
];

const TOGGLEABLE = [
  { id: "car", label: "Car" },
  { id: "county", label: "County" },
  { id: "merchant", label: "Merchant" },
  { id: "flags", label: "Flags" },
  { id: "price", label: "Asking" },
  { id: "sent", label: "Sent" },
];

const phoneRow = (r: SaleQueueRow) => (
  <>
    <span className={`${plate} shrink-0`}>{r.registration}</span>
    <span className="min-w-0 flex-1 truncate font-medium">{r.title}</span>
    <span className="inline-flex min-w-16 shrink-0 items-center justify-end gap-1.5 whitespace-nowrap font-semibold">
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full bg-current ${TONE_DOT[SALE_STATUS_VIEW[r.status].tone]}`} aria-label={SALE_STATUS_VIEW[r.status].label} role="img" />
      {figure(r.asking_price.amount)}
    </span>
  </>
);

export function Queue(): JSX.Element {
  usePageTitle("Car sales");
  const { rows, counts, params, state } = usePagedTable({
    key: ["admin", "sales", "list"],
    spec: SPEC,
    fetchPage: async ({ tab, values, sort, size, after }) => {
      const r = await fetchSaleQueue({ status: tab, ...(values.q ? { q: values.q } : {}), sort: sort.key, dir: sort.dir, ...(after ? { cursor: after } : {}), pageSize: size });
      return { items: r.data, total: r.total, counts: r.counts, next_cursor: r.next_cursor, has_more: r.has_more };
    },
  });
  const v = params.values;
  const [text, setText] = useSearchBox(params, "q");
  const filters: TableFilter[] = [
    {
      key: "status",
      label: "Status",
      value: params.tab === "open" ? null : (SALE_FILTERS.find((t) => t.key === params.tab)?.label ?? null),
      onClear: () => params.setTab("open"),
      panel: () => <ChoicePanel options={SALE_FILTERS} value={params.tab} counts={counts} onChange={params.setTab} />,
    },
  ];
  return (
    <DataTable
      {...state}
      eyebrow="Review"
      title="Car sales"
      lede="Cars merchants list for sale. Compare the logbook with the listing and the account, and check the photos are of this car, before it goes live."
      headerRight={
        <>
          <Button variant="outline" asChild>
            <Link to="/sales/money">Sales money</Link>
          </Button>
          <Button variant="outline" asChild>
            <Link to="/sales/reports">Reported listings</Link>
          </Button>
        </>
      }
      toggleableColumns={TOGGLEABLE}
      defaultHidden={["county"]}
      columnsKey="sales"
      search={{ value: text, onChange: setText, placeholder: "Filter by ref, plate, car or merchant" }}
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
      rowHref={(r) => `/sales/${r.id}`}
      rowLabel={(r) => `${r.ref}, ${r.registration} ${r.title}, ${r.county}, merchant ${r.merchant_name}, ${flagsCell(r) || "no flags"}, asking KES ${figure(r.asking_price.amount)}, sent ${sentCell(r)}, ${SALE_STATUS_VIEW[r.status].label}`}
      phoneRow={phoneRow}
      noun="listings"
      emptyTitle="No listings to review"
      emptyBody="Nothing waits on a reviewer. Other statuses are under Filters."
    />
  );
}
