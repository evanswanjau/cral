import { fetchStoreOrders, type AdminStoreOrder, type StoreListSort } from "../../lib/parts-api.js";
import { STORE_FILTERS, itemTitle, shopAnswer, storeStatusView, type StoreFilter } from "../../lib/parts-orders-view.js";
import { agoWords } from "../../lib/orders-view.js";
import { TONE_DOT, TONE_PILL } from "../../lib/queue-view.js";
import { nairobiDateTime } from "../../lib/review-cases.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { ChoicePanel, DataTable, type ColumnDef, type TableFilter } from "../../components/console/table/DataTable.js";
import { useSearchBox } from "../../components/console/table/filters.js";
import { usePagedTable, type TableSpec } from "../../components/console/table/usePagedTable.js";
import { kesFigure } from "@cral/ui/v2";
import { Badge } from "@/components/ui/badge";

/**
 * Parts store orders (Phase 5 PT8, docs/decisions/parts.md, "Problems,
 * refunds and Ops"): problems first. A problem waits for the shop for 48 h
 * unless it disputes; Ops can still decide sooner.
 *
 * On the Portal table standard (`console/table/DataTable`, 2026-12-16,
 * after Bookings): a Status filter with counts ("Problems" is the
 * default), search over the ref, customer and shop, sort on when it was
 * ordered and the total, 12 rows a page on the API's cursor, everything in
 * the URL. Newest first. The total is the order's figure; no commission
 * percentage anywhere.
 */
const FILTERS = ["q"] as const;
type Filter = (typeof FILTERS)[number];
const SORTS = ["ordered", "total"] as const satisfies readonly StoreListSort[];
const TABS = STORE_FILTERS.map((t) => t.key);

const SPEC: TableSpec<Filter, StoreListSort, StoreFilter> = {
  filters: FILTERS,
  sorts: SORTS,
  tabs: TABS,
  defaultTab: "problem",
  defaultSort: { key: "ordered", dir: "desc" },
};

const figure = kesFigure;

const itemsWords = (o: AdminStoreOrder): string => o.items.map(itemTitle).join(", ");
const shopWords = (o: AdminStoreOrder): string => o.shop?.name ?? "Shop not on file";
const customerWords = (o: AdminStoreOrder): string => o.customer.name ?? o.customer.phone ?? "Customer";
const fulfilmentWords = (o: AdminStoreOrder): string => (o.fulfilment === "delivery" ? "Delivery" : "Pickup");

function Pill({ o }: { o: AdminStoreOrder }): JSX.Element {
  const view = storeStatusView(o);
  return <Badge variant={TONE_PILL[view.tone]}>{view.label}</Badge>;
}

const COLUMNS: ColumnDef<AdminStoreOrder, unknown>[] = [
  {
    id: "ref",
    header: "Ref",
    cell: ({ row }) => <span className="font-mono text-xs font-semibold tracking-[.01em] text-foreground group-hover:underline group-hover:decoration-primary group-hover:underline-offset-[3px]">{row.original.ref}</span>,
    meta: { width: 12, noClip: true, skel: 75 },
  },
  { id: "items", header: "Items", cell: ({ row }) => <span className="font-semibold">{itemsWords(row.original)}</span>, meta: { width: 24, title: itemsWords } },
  { id: "shop", header: "Shop", cell: ({ row }) => shopWords(row.original), meta: { width: 15, title: shopWords } },
  { id: "customer", header: "Customer", cell: ({ row }) => customerWords(row.original), meta: { width: 13, quiet: true, title: customerWords } },
  { id: "fulfilment", header: "Fulfilment", cell: ({ row }) => fulfilmentWords(row.original), meta: { width: 9, quiet: true, title: fulfilmentWords } },
  {
    id: "answer",
    header: "Shop's answer",
    cell: ({ row }) => {
      const a = shopAnswer(row.original);
      return a ? <span className={a.tone === "rejected" ? "font-semibold text-[#B42318]" : "text-[#B45309]"}>{a.words}</span> : <span className="text-muted-foreground">None needed</span>;
    },
    meta: { width: 14, title: (o) => shopAnswer(o)?.words ?? "No answer needed" },
  },
  { id: "ordered", header: "Ordered", cell: ({ row }) => agoWords(row.original.created_at), meta: { width: 9, sortKey: "ordered", quiet: true, title: (o) => nairobiDateTime(o.created_at) } },
  { id: "total", header: "Total", cell: ({ row }) => figure(row.original.total.amount), meta: { width: 8, align: "right", strong: true, sortKey: "total", title: (o) => `KES ${figure(o.total.amount)}` } },
  { id: "status", header: "Status", cell: ({ row }) => <Pill o={row.original} />, meta: { width: 12, noClip: true, skel: 70 } },
];

const SORT_OPTIONS: Array<{ key: StoreListSort; dir: "asc" | "desc"; label: string }> = [
  { key: "ordered", dir: "desc", label: "Newest first" },
  { key: "ordered", dir: "asc", label: "Oldest first" },
  { key: "total", dir: "desc", label: "Total: high to low" },
  { key: "total", dir: "asc", label: "Total: low to high" },
];

const TOGGLEABLE = [
  { id: "items", label: "Items" },
  { id: "shop", label: "Shop" },
  { id: "customer", label: "Customer" },
  { id: "fulfilment", label: "Fulfilment" },
  { id: "answer", label: "Shop's answer" },
  { id: "ordered", label: "Ordered" },
  { id: "total", label: "Total" },
];

const phoneRow = (o: AdminStoreOrder) => (
  <>
    <span className="shrink-0 font-mono text-[11px] font-semibold text-muted-foreground">{o.ref}</span>
    <span className="min-w-0 flex-1 truncate font-medium">{itemsWords(o)}</span>
    <span className="inline-flex min-w-16 shrink-0 items-center justify-end gap-1.5 whitespace-nowrap font-semibold">
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full bg-current ${TONE_DOT[storeStatusView(o).tone]}`} aria-label={storeStatusView(o).label} role="img" />
      {figure(o.total.amount)}
    </span>
  </>
);

export function Queue(): JSX.Element {
  usePageTitle("Parts orders");
  const { rows, counts, params, state } = usePagedTable({
    key: ["admin", "parts-orders", "list"],
    spec: SPEC,
    fetchPage: async ({ tab, values, sort, size, after }) => {
      const r = await fetchStoreOrders({ status: tab, ...(values.q ? { q: values.q } : {}), sort: sort.key, dir: sort.dir, ...(after ? { cursor: after } : {}), pageSize: size });
      const counts = Object.fromEntries(TABS.map((t) => [t, r.counts[t] ?? 0])) as Record<StoreFilter, number>;
      return { items: r.data, total: r.total, counts, next_cursor: r.next_cursor, has_more: r.has_more };
    },
  });
  const v = params.values;
  const [text, setText] = useSearchBox(params, "q");
  const filters: TableFilter[] = [
    {
      key: "status",
      label: "Status",
      value: params.tab === "problem" ? null : (STORE_FILTERS.find((t) => t.key === params.tab)?.label ?? null),
      onClear: () => params.setTab("problem"),
      panel: () => <ChoicePanel options={STORE_FILTERS} value={params.tab} counts={counts} onChange={params.setTab} />,
    },
  ];
  return (
    <DataTable
      {...state}
      eyebrow="Operations"
      title="Parts orders"
      lede="Orders from the parts store. A reported problem gives the shop 48 hours to refund or dispute it; then it's yours. CRAL holds the money until it's settled."
      toggleableColumns={TOGGLEABLE}
      defaultHidden={["customer", "fulfilment"]}
      columnsKey="parts-orders"
      search={{ value: text, onChange: setText, placeholder: "Filter by ref, customer or shop" }}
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
      rowHref={(o) => `/parts-orders/${o.id}`}
      rowLabel={(o) => `${o.ref} ${itemsWords(o)}, ${shopWords(o)}, ${customerWords(o)}, ${fulfilmentWords(o)}, ${shopAnswer(o)?.words ?? "no answer needed"}, ordered ${agoWords(o.created_at)}, KES ${figure(o.total.amount)}, ${storeStatusView(o).label}`}
      phoneRow={phoneRow}
      noun="parts orders"
      emptyTitle="No problems waiting"
      emptyBody="Nothing to settle. Every other order is under Filters."
    />
  );
}
