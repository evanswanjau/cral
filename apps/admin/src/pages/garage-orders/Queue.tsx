import { fetchGarageOrders, orderTitle, type AdminGarageOrder, type GarageListSort, type OrderKind } from "../../lib/garage-orders-api.js";
import { GARAGE_FILTERS, businessWord, garageStatusView, type GarageFilter } from "../../lib/garage-view.js";
import { agoWords } from "../../lib/orders-view.js";
import { TONE_DOT, TONE_PILL } from "../../lib/queue-view.js";
import { nairobiDateTime } from "../../lib/review-cases.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { ChecksPanel, ChoicePanel, DataTable, type ColumnDef, type TableFilter } from "../../components/console/table/DataTable.js";
import { useSearchBox } from "../../components/console/table/filters.js";
import { usePagedTable, type TableSpec } from "../../components/console/table/usePagedTable.js";
import { kesFigure } from "@cral/ui/v2";
import { Badge } from "@/components/ui/badge";

/**
 * Garage jobs and spare parts (Phase 4 GS4, PT1). The problem queue comes
 * first: a customer who raised one is waiting on Ops to release the money
 * or refund it. `admin_support` and `admin_finance` (and `admin_super`).
 *
 * On the Portal table standard (`console/table/DataTable`, 2026-12-16,
 * after Bookings): a Status filter with counts ("Problems" is the
 * default), a Kind filter (garage job or parts order), search over the
 * ref, customer and outlet, sort on when it was opened and the total, 12
 * rows a page on the API's cursor, everything in the URL. Newest first.
 * The total is the order's figure; no commission percentage anywhere.
 */
const FILTERS = ["q", "kind"] as const;
type Filter = (typeof FILTERS)[number];
const SORTS = ["opened", "total"] as const satisfies readonly GarageListSort[];
const TABS = GARAGE_FILTERS.map((t) => t.key);
const KIND_OPTIONS: ReadonlyArray<{ key: OrderKind; label: string }> = [
  { key: "service", label: "Garage job" },
  { key: "part", label: "Parts order" },
];

const SPEC: TableSpec<Filter, GarageListSort, GarageFilter> = {
  filters: FILTERS,
  sorts: SORTS,
  tabs: TABS,
  defaultTab: "problem",
  defaultSort: { key: "opened", dir: "desc" },
};

const figure = kesFigure;

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const whereWords = (o: AdminGarageOrder): string => (o.outlet ? o.outlet.name : cap(businessWord(o.kind)));
const kindWords = (o: AdminGarageOrder): string => (o.kind === "part" ? "Parts order" : "Garage job");
const customerWords = (o: AdminGarageOrder): string => o.customer_first_name ?? "Customer";
const carWords = (o: AdminGarageOrder): string => (o.car ? `${o.car.plate} ${o.car.make} ${o.car.model}` : "");

function Pill({ o }: { o: AdminGarageOrder }): JSX.Element {
  const view = garageStatusView(o);
  return <Badge variant={TONE_PILL[view.tone]}>{view.label}</Badge>;
}

const COLUMNS: ColumnDef<AdminGarageOrder, unknown>[] = [
  {
    id: "ref",
    header: "Ref",
    cell: ({ row }) => <span className="font-mono text-xs font-semibold tracking-[.01em] text-foreground group-hover:underline group-hover:decoration-primary group-hover:underline-offset-[3px]">{row.original.ref}</span>,
    meta: { width: 12, noClip: true, skel: 75 },
  },
  { id: "what", header: "Job", cell: ({ row }) => <span className="font-semibold">{orderTitle(row.original)}</span>, meta: { width: 20, title: orderTitle } },
  { id: "kind", header: "Kind", cell: ({ row }) => kindWords(row.original), meta: { width: 10, quiet: true, title: kindWords } },
  { id: "where", header: "Outlet", cell: ({ row }) => whereWords(row.original), meta: { width: 16, title: (o) => (o.outlet ? `${o.outlet.name}, ${o.outlet.county}` : whereWords(o)) } },
  { id: "customer", header: "Customer", cell: ({ row }) => customerWords(row.original), meta: { width: 11, quiet: true, title: customerWords } },
  { id: "car", header: "Car", cell: ({ row }) => carWords(row.original) || <span className="text-muted-foreground">None</span>, meta: { width: 12, quiet: true, title: (o) => carWords(o) || "No car" } },
  { id: "opened", header: "Opened", cell: ({ row }) => agoWords(row.original.created_at), meta: { width: 9, sortKey: "opened", quiet: true, title: (o) => nairobiDateTime(o.created_at) } },
  { id: "total", header: "Total", cell: ({ row }) => figure(row.original.total.amount), meta: { width: 8, align: "right", strong: true, sortKey: "total", title: (o) => `KES ${figure(o.total.amount)}` } },
  { id: "status", header: "Status", cell: ({ row }) => <Pill o={row.original} />, meta: { width: 14, noClip: true, skel: 70 } },
];

const SORT_OPTIONS: Array<{ key: GarageListSort; dir: "asc" | "desc"; label: string }> = [
  { key: "opened", dir: "desc", label: "Newest first" },
  { key: "opened", dir: "asc", label: "Oldest first" },
  { key: "total", dir: "desc", label: "Total: high to low" },
  { key: "total", dir: "asc", label: "Total: low to high" },
];

const TOGGLEABLE = [
  { id: "what", label: "Job" },
  { id: "kind", label: "Kind" },
  { id: "where", label: "Outlet" },
  { id: "customer", label: "Customer" },
  { id: "car", label: "Car" },
  { id: "opened", label: "Opened" },
  { id: "total", label: "Total" },
];

const phoneRow = (o: AdminGarageOrder) => (
  <>
    <span className="shrink-0 font-mono text-[11px] font-semibold text-muted-foreground">{o.ref}</span>
    <span className="min-w-0 flex-1 truncate font-medium">{orderTitle(o)}</span>
    <span className="inline-flex min-w-16 shrink-0 items-center justify-end gap-1.5 whitespace-nowrap font-semibold">
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full bg-current ${TONE_DOT[garageStatusView(o).tone]}`} aria-label={garageStatusView(o).label} role="img" />
      {figure(o.total.amount)}
    </span>
  </>
);

export function Queue(): JSX.Element {
  usePageTitle("Garage jobs and parts");
  const { rows, counts, params, state } = usePagedTable({
    key: ["admin", "garage-orders", "list"],
    spec: SPEC,
    fetchPage: async ({ tab, values, sort, size, after }) => {
      const r = await fetchGarageOrders({
        status: tab,
        ...(values.kind === "service" || values.kind === "part" ? { kind: values.kind } : {}),
        ...(values.q ? { q: values.q } : {}),
        sort: sort.key,
        dir: sort.dir,
        ...(after ? { cursor: after } : {}),
        pageSize: size,
      });
      const counts = Object.fromEntries(TABS.map((t) => [t, r.counts[t] ?? 0])) as Record<GarageFilter, number>;
      return { items: r.data, total: r.total, counts, next_cursor: r.next_cursor, has_more: r.has_more };
    },
  });
  const v = params.values;
  const [text, setText] = useSearchBox(params, "q");
  const kinds = v.kind ? v.kind.split(",") : [];
  const filters: TableFilter[] = [
    {
      key: "status",
      label: "Status",
      value: params.tab === "problem" ? null : (GARAGE_FILTERS.find((t) => t.key === params.tab)?.label ?? null),
      onClear: () => params.setTab("problem"),
      panel: () => <ChoicePanel options={GARAGE_FILTERS} value={params.tab} counts={counts} onChange={params.setTab} />,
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
      eyebrow="Operations"
      title="Garage jobs and parts"
      lede="Garage jobs and spare parts customers buy through CRAL. A raised problem or a wrong-part dispute holds the money until you settle it here: release it to the garage or dealer, or refund the customer."
      toggleableColumns={TOGGLEABLE}
      defaultHidden={["kind", "car"]}
      columnsKey="garage-orders"
      search={{ value: text, onChange: setText, placeholder: "Filter by ref, customer or outlet" }}
      filters={filters}
      narrowed={params.tab !== "problem" || FILTERS.some((f) => !!v[f])}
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
      rowKey={(o) => o.id}
      rowHref={(o) => `/garage-orders/${o.id}`}
      rowLabel={(o) => `${o.ref} ${orderTitle(o)}, ${kindWords(o)}, ${whereWords(o)}, ${customerWords(o)}, ${carWords(o) || "no car"}, opened ${agoWords(o.created_at)}, KES ${figure(o.total.amount)}, ${garageStatusView(o).label}`}
      phoneRow={phoneRow}
      noun="jobs and orders"
      emptyTitle="No problems waiting"
      emptyBody="Nothing to settle. Every other job and order is under Filters."
    />
  );
}
