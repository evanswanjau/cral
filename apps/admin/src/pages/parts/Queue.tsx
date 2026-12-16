import { Link } from "react-router-dom";
import { CONDITION_LABELS, fetchPartsQueue, type PartsListSort, type PartsQueueFilter, type PartsQueueRow } from "../../lib/parts-api.js";
import { agoWords } from "../../lib/orders-view.js";
import { PART_FILTERS, PRODUCT_STATUS_VIEW, TONE_DOT, TONE_PILL } from "../../lib/queue-view.js";
import { nairobiDateTime } from "../../lib/review-cases.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { ChoicePanel, DataTable, type ColumnDef, type TableFilter } from "../../components/console/table/DataTable.js";
import { useSearchBox } from "../../components/console/table/filters.js";
import { usePagedTable, type TableSpec } from "../../components/console/table/usePagedTable.js";
import { kesFigure } from "@cral/ui/v2";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

/**
 * The parts product queue (Phase 5 PT5 - docs/decisions/parts.md): a new
 * seller's first 20 products, waiting for a photo and listing check, plus
 * every product by status.
 *
 * On the Portal table standard (`console/table/DataTable`, 2026-12-16,
 * after Bookings): a Status filter with counts ("To review" is the
 * default), search over the title, brand, SKU and seller, sort on when it
 * was sent, the price and the title, 12 rows a page on the API's cursor,
 * everything in the URL. Oldest first by default. Reviews and reported
 * products keep their own screens, linked from the header.
 */
const FILTERS = ["q"] as const;
type Filter = (typeof FILTERS)[number];
const SORTS = ["submitted", "price", "title"] as const satisfies readonly PartsListSort[];
const TABS = PART_FILTERS.map((t) => t.key);

const SPEC: TableSpec<Filter, PartsListSort, PartsQueueFilter> = {
  filters: FILTERS,
  sorts: SORTS,
  tabs: TABS,
  defaultTab: "open",
  defaultSort: { key: "submitted", dir: "asc" },
};

const figure = kesFigure;

const sentCell = (r: PartsQueueRow): string => (r.submitted_at ? agoWords(r.submitted_at) : "Not sent");
const conditionWords = (r: PartsQueueRow): string => CONDITION_LABELS[r.condition] ?? r.condition;

function Pill({ r }: { r: PartsQueueRow }): JSX.Element {
  const view = PRODUCT_STATUS_VIEW[r.status];
  return <Badge variant={TONE_PILL[view.tone]}>{view.label}</Badge>;
}

const COLUMNS: ColumnDef<PartsQueueRow, unknown>[] = [
  { id: "title", header: "Product", cell: ({ row }) => <span className="font-semibold">{row.original.title}</span>, meta: { width: 24, sortKey: "title", title: (r) => r.title, skel: 70 } },
  { id: "category", header: "Category", cell: ({ row }) => row.original.category, meta: { width: 16, quiet: true, title: (r) => r.category } },
  { id: "condition", header: "Condition", cell: ({ row }) => conditionWords(row.original), meta: { width: 11, quiet: true, title: conditionWords } },
  { id: "seller", header: "Seller", cell: ({ row }) => row.original.merchant_name, meta: { width: 16, title: (r) => `${r.merchant_name}, ${r.merchant_approved_products} approved so far` } },
  {
    id: "reports",
    header: "Reports",
    cell: ({ row }) => (row.original.open_reports > 0 ? <span className="font-semibold text-[#B45309]">{row.original.open_reports}</span> : <span className="text-muted-foreground">0</span>),
    meta: { width: 8, align: "right", title: (r) => `${r.open_reports} open reports` },
  },
  { id: "price", header: "Price", cell: ({ row }) => figure(row.original.price.amount), meta: { width: 9, align: "right", strong: true, sortKey: "price", title: (r) => `KES ${figure(r.price.amount)}` } },
  { id: "sent", header: "Sent", cell: ({ row }) => sentCell(row.original), meta: { width: 8, sortKey: "submitted", quiet: true, title: (r) => (r.submitted_at ? nairobiDateTime(r.submitted_at) : "Not sent") } },
  { id: "status", header: "Status", cell: ({ row }) => <Pill r={row.original} />, meta: { width: 12, noClip: true, skel: 70 } },
];

const SORT_OPTIONS: Array<{ key: PartsListSort; dir: "asc" | "desc"; label: string }> = [
  { key: "submitted", dir: "asc", label: "Longest waiting first" },
  { key: "submitted", dir: "desc", label: "Newest first" },
  { key: "price", dir: "desc", label: "Price: high to low" },
  { key: "price", dir: "asc", label: "Price: low to high" },
  { key: "title", dir: "asc", label: "Title A to Z" },
];

const TOGGLEABLE = [
  { id: "category", label: "Category" },
  { id: "condition", label: "Condition" },
  { id: "seller", label: "Seller" },
  { id: "reports", label: "Reports" },
  { id: "price", label: "Price" },
  { id: "sent", label: "Sent" },
];

const phoneRow = (r: PartsQueueRow) => (
  <>
    <span className="min-w-0 flex-1 truncate font-medium">{r.title}</span>
    <span className="min-w-0 max-w-[8rem] truncate text-[13px] text-muted-foreground">{r.merchant_name}</span>
    <span className="inline-flex min-w-16 shrink-0 items-center justify-end gap-1.5 whitespace-nowrap font-semibold">
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full bg-current ${TONE_DOT[PRODUCT_STATUS_VIEW[r.status].tone]}`} aria-label={PRODUCT_STATUS_VIEW[r.status].label} role="img" />
      {figure(r.price.amount)}
    </span>
  </>
);

export function Queue(): JSX.Element {
  usePageTitle("Parts");
  const { rows, counts, params, state } = usePagedTable({
    key: ["admin", "parts", "list"],
    spec: SPEC,
    fetchPage: async ({ tab, values, sort, size, after }) => {
      const r = await fetchPartsQueue({ status: tab, ...(values.q ? { q: values.q } : {}), sort: sort.key, dir: sort.dir, ...(after ? { cursor: after } : {}), pageSize: size });
      return { items: r.data, total: r.total, counts: r.counts, next_cursor: r.next_cursor, has_more: r.has_more };
    },
  });
  const v = params.values;
  const [text, setText] = useSearchBox(params, "q");
  const filters: TableFilter[] = [
    {
      key: "status",
      label: "Status",
      value: params.tab === "open" ? null : (PART_FILTERS.find((t) => t.key === params.tab)?.label ?? null),
      onClear: () => params.setTab("open"),
      panel: () => <ChoicePanel options={PART_FILTERS} value={params.tab} counts={counts} onChange={params.setTab} />,
    },
  ];
  return (
    <DataTable
      {...state}
      eyebrow="Review"
      title="Parts"
      lede="A new seller's first 20 products wait here for a check of the photos and the listing. After that their products go on sale at once, and customers' reports come to the reports screen."
      headerRight={
        <>
          <Button variant="outline" asChild>
            <Link to="/parts/reviews">Reviews</Link>
          </Button>
          <Button variant="outline" asChild>
            <Link to="/parts/reports">Reported products</Link>
          </Button>
        </>
      }
      toggleableColumns={TOGGLEABLE}
      defaultHidden={["condition", "reports"]}
      columnsKey="parts"
      search={{ value: text, onChange: setText, placeholder: "Filter by title, brand, SKU or seller" }}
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
      rowHref={(r) => `/parts/${r.id}`}
      rowLabel={(r) => `${r.title}, ${r.category}, ${conditionWords(r)}, seller ${r.merchant_name}, ${r.open_reports} open reports, KES ${figure(r.price.amount)}, sent ${sentCell(r)}, ${PRODUCT_STATUS_VIEW[r.status].label}`}
      phoneRow={phoneRow}
      noun="products"
      emptyTitle="No products to review"
      emptyBody="Nothing waits on a reviewer. Other statuses are under Filters."
    />
  );
}
