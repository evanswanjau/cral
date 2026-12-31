import { fetchServiceRequests, type ServiceListSort, type ServiceListTab, type ServiceRequestQueueRow, type ServiceRequestReason } from "../../lib/services-api.js";
import { agoWords, SERVICE_STATUS_VIEW, serviceReasonWords } from "../../lib/orders-view.js";
import { TONE_DOT, TONE_PILL } from "../../lib/queue-view.js";
import { nairobiDateTime } from "../../lib/review-cases.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { ChecksPanel, ChoicePanel, DataTable, type ColumnDef, type TableFilter } from "../../components/console/table/DataTable.js";
import { datePresets, dateRangeFilter, useSearchBox } from "../../components/console/table/filters.js";
import { usePagedTable, type TableSpec } from "../../components/console/table/usePagedTable.js";
import { kesFigure } from "@cral/ui/v2";
import { Badge } from "@/components/ui/badge";

/**
 * The towing/recovery queue - the first offering under "Services" (owner's
 * call, 2026-09-23). CRAL-run dispatch, so there's no merchant here - a
 * request goes straight from a renter to Ops.
 *
 * On the Portal table standard (`console/table/DataTable`, 2026-12-16,
 * after Bookings): a Status filter with the API's counts ("Open" is the
 * default: requested, quoted and accepted), search over where and who,
 * Reason and Requested-day filters, sort on Requested and Quote, 12 rows a
 * page on the API's cursor, everything in the URL. Oldest first by default,
 * so the longest wait is at the top. Quote is a bare figure; a request
 * with no figure yet shows a dash in words.
 */
const FILTERS = ["q", "reason", "requestedFrom", "requestedTo"] as const;
type Filter = (typeof FILTERS)[number];
const SORTS = ["requested", "quoted"] as const satisfies readonly ServiceListSort[];
const TAB_OPTIONS: ReadonlyArray<{ key: ServiceListTab; label: string }> = [
  { key: "open", label: "Open" },
  { key: "requested", label: "Needs a quote" },
  { key: "quoted", label: "Quoted" },
  { key: "accepted", label: "Accepted" },
  { key: "completed", label: "Completed" },
  { key: "declined", label: "Declined" },
  { key: "cancelled", label: "Cancelled" },
  { key: "all", label: "All" },
];
const TABS = TAB_OPTIONS.map((t) => t.key);
const REASON_OPTIONS: ReadonlyArray<{ key: ServiceRequestReason; label: string }> = [
  { key: "mechanical_breakdown", label: "Mechanical breakdown" },
  { key: "accident", label: "Accident" },
];

const SPEC: TableSpec<Filter, ServiceListSort, ServiceListTab> = {
  filters: FILTERS,
  sorts: SORTS,
  tabs: TABS,
  defaultTab: "open",
  defaultSort: { key: "requested", dir: "asc" },
};

const quoteWords = (r: ServiceRequestQueueRow): string => (r.quoted_amount ? kesFigure(r.quoted_amount.amount) : r.status === "quoted" ? "To discuss" : "");
const whoWords = (r: ServiceRequestQueueRow): string => r.requester_name ?? r.requester_email;
const routeWords = (r: ServiceRequestQueueRow): string => (r.destination_location ? `${r.pickup_location} to ${r.destination_location}` : r.pickup_location);
const kmWords = (r: ServiceRequestQueueRow): string => (r.distance_km === null ? "" : `${r.distance_km} km`);

function Pill({ r }: { r: ServiceRequestQueueRow }): JSX.Element {
  const view = SERVICE_STATUS_VIEW[r.status];
  return <Badge variant={TONE_PILL[view.tone]}>{view.label}</Badge>;
}

const COLUMNS: ColumnDef<ServiceRequestQueueRow, unknown>[] = [
  { id: "reason", header: "Reason", cell: ({ row }) => serviceReasonWords(row.original.reason), meta: { width: 16, title: (r) => serviceReasonWords(r.reason), skel: 70 } },
  { id: "where", header: "Pickup", cell: ({ row }) => row.original.pickup_location, meta: { width: 22, title: routeWords } },
  { id: "to", header: "Destination", cell: ({ row }) => row.original.destination_location ?? <span className="text-muted-foreground">Not given</span>, meta: { width: 18, title: (r) => r.destination_location ?? "Not given" } },
  { id: "who", header: "Renter", cell: ({ row }) => whoWords(row.original), meta: { width: 16, title: whoWords } },
  { id: "km", header: "Distance", cell: ({ row }) => kmWords(row.original), meta: { width: 9, align: "right", quiet: true, title: kmWords } },
  { id: "requested", header: "Requested", cell: ({ row }) => agoWords(row.original.created_at), meta: { width: 10, sortKey: "requested", quiet: true, title: (r) => nairobiDateTime(r.created_at) } },
  { id: "quote", header: "Quote", cell: ({ row }) => quoteWords(row.original), meta: { width: 9, align: "right", strong: true, sortKey: "quoted", title: (r) => (r.quoted_amount ? `KES ${quoteWords(r)}` : quoteWords(r)) } },
  { id: "status", header: "Status", cell: ({ row }) => <Pill r={row.original} />, meta: { width: 12, noClip: true, skel: 70 } },
];

const SORT_OPTIONS: Array<{ key: ServiceListSort; dir: "asc" | "desc"; label: string }> = [
  { key: "requested", dir: "asc", label: "Longest waiting first" },
  { key: "requested", dir: "desc", label: "Newest first" },
  { key: "quoted", dir: "desc", label: "Quote: high to low" },
  { key: "quoted", dir: "asc", label: "Quote: low to high" },
];

const TOGGLEABLE = [
  { id: "reason", label: "Reason" },
  { id: "where", label: "Pickup" },
  { id: "to", label: "Destination" },
  { id: "who", label: "Renter" },
  { id: "km", label: "Distance" },
  { id: "requested", label: "Requested" },
  { id: "quote", label: "Quote" },
];
const DEFAULT_HIDDEN = ["to", "km"];

const phoneRow = (r: ServiceRequestQueueRow) => (
  <>
    <span className="min-w-0 flex-1 truncate font-medium">{serviceReasonWords(r.reason)}</span>
    <span className="min-w-0 max-w-[10rem] truncate text-[13px] text-muted-foreground">{r.pickup_location}</span>
    <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[13px] text-muted-foreground">
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full bg-current ${TONE_DOT[SERVICE_STATUS_VIEW[r.status].tone]}`} aria-label={SERVICE_STATUS_VIEW[r.status].label} role="img" />
      {agoWords(r.created_at)}
    </span>
  </>
);

export function Queue(): JSX.Element {
  usePageTitle("Services");
  const { rows, counts, params, state } = usePagedTable({
    key: ["admin", "service-requests", "list"],
    spec: SPEC,
    fetchPage: async ({ tab, values, sort, size, after }) => {
      const r = await fetchServiceRequests({
        status: tab,
        ...(values.q ? { q: values.q } : {}),
        ...(values.reason ? { reason: values.reason as ServiceRequestReason } : {}),
        ...(values.requestedFrom ? { requestedFrom: values.requestedFrom } : {}),
        ...(values.requestedTo ? { requestedTo: values.requestedTo } : {}),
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
  const reasons = v.reason ? v.reason.split(",") : [];

  const filters: TableFilter[] = [
    {
      key: "status",
      label: "Status",
      value: params.tab === "open" ? null : (TAB_OPTIONS.find((t) => t.key === params.tab)?.label ?? null),
      onClear: () => params.setTab("open"),
      panel: () => <ChoicePanel options={TAB_OPTIONS} value={params.tab} counts={counts} onChange={params.setTab} />,
    },
    {
      key: "reason",
      label: "Reason",
      value: reasons.length ? reasons.map((k) => REASON_OPTIONS.find((o) => o.key === k)?.label ?? k).join(", ") : null,
      onClear: () => params.set("reason", ""),
      // The API takes one reason; two ticked means no narrowing, as "any".
      panel: () => <ChecksPanel options={REASON_OPTIONS} values={reasons} onChange={(next) => params.set("reason", next.length === 1 ? next[0]! : "")} />,
    },
    dateRangeFilter(params, "requested", "Requested", "requestedFrom", "requestedTo", datePresets()),
  ];

  return (
    <DataTable
      {...state}
      eyebrow="Operations"
      title="Services"
      lede="Towing and recovery requests. Quote them per km, or note it's subject to discussion - the renter accepts before anything is dispatched."
      toggleableColumns={TOGGLEABLE}
      defaultHidden={DEFAULT_HIDDEN}
      columnsKey="services"
      search={{ value: text, onChange: setText, placeholder: "Filter by place, renter or phone" }}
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
      rowHref={(r) => `/services/${r.id}`}
      rowLabel={(r) => `${serviceReasonWords(r.reason)} at ${routeWords(r)}, ${whoWords(r)}, requested ${agoWords(r.created_at)}, ${quoteWords(r) ? `quote KES ${quoteWords(r)}, ` : ""}${SERVICE_STATUS_VIEW[r.status].label}`}
      phoneRow={phoneRow}
      noun="towing requests"
      emptyTitle="No open towing requests"
      emptyBody="Nothing needs a quote, a follow-up or dispatch. Closed requests are under Filters."
    />
  );
}
