import { fetchPayoutRuns, type PayoutListSort, type PayoutRunItem, type PayoutRunStatus } from "../../lib/payouts-api.js";
import { destinationText, runStatusView, type PayoutFilter } from "../../lib/payouts-view.js";
import { agoWords } from "../../lib/orders-view.js";
import { TONE_DOT, TONE_PILL } from "../../lib/queue-view.js";
import { nairobiDate, nairobiDateTime } from "../../lib/review-cases.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { ChoicePanel, DataTable, type ColumnDef, type TableFilter } from "../../components/console/table/DataTable.js";
import { dateRangeFilter, pastPresets, useSearchBox } from "../../components/console/table/filters.js";
import { usePagedTable, type TableSpec } from "../../components/console/table/usePagedTable.js";
import { kesFigure } from "@cral/ui/v2";
import { Badge } from "@/components/ui/badge";

/**
 * Finance's payout queue (owner's call, 2026-10-11): runs are cut on each
 * merchant's schedule and wait here until someone presses Pay.
 *
 * On the Portal table standard (`console/table/DataTable`, 2026-12-16,
 * after Bookings): a Status filter with the API's whole-set counts ("Needs
 * action" is the default: scheduled and failed), search over the ref and
 * the merchant, a payout-day filter, sort on when the run was cut, the
 * payout day and the amount, 12 rows a page on the API's cursor,
 * everything in the URL. The figure is `sendable`, what Pay would send;
 * never a commission percentage.
 */
type Tab = PayoutFilter | "scheduled" | "failed";
const FILTERS = ["q", "runFrom", "runTo"] as const;
type Filter = (typeof FILTERS)[number];
const SORTS = ["cut", "run_date", "amount"] as const satisfies readonly PayoutListSort[];
const TAB_OPTIONS: ReadonlyArray<{ key: Tab; label: string }> = [
  { key: "open", label: "Needs action" },
  { key: "scheduled", label: "To pay" },
  { key: "failed", label: "Failed" },
  { key: "processing", label: "Sending" },
  { key: "paid", label: "Paid" },
  { key: "all", label: "All" },
];
const TABS = TAB_OPTIONS.map((t) => t.key);

const SPEC: TableSpec<Filter, PayoutListSort, Tab> = {
  filters: FILTERS,
  sorts: SORTS,
  tabs: TABS,
  defaultTab: "open",
  defaultSort: { key: "cut", dir: "asc" },
};

const figure = kesFigure;

const jobsWords = (n: number) => `${n} ${n === 1 ? "job" : "jobs"}`;

function Pill({ r }: { r: PayoutRunItem }): JSX.Element {
  const view = runStatusView(r.status);
  return <Badge variant={TONE_PILL[view.tone]}>{view.label}</Badge>;
}

const COLUMNS: ColumnDef<PayoutRunItem, unknown>[] = [
  {
    id: "ref",
    header: "Ref",
    cell: ({ row }) => <span className="font-mono text-xs font-semibold tracking-[.01em] text-foreground group-hover:underline group-hover:decoration-primary group-hover:underline-offset-[3px]">{row.original.ref}</span>,
    meta: { width: 13, noClip: true, skel: 75 },
  },
  { id: "merchant", header: "Merchant", cell: ({ row }) => row.original.merchant.name, meta: { width: 22, title: (r) => r.merchant.name } },
  { id: "destination", header: "Pays to", cell: ({ row }) => destinationText(row.original.destination), meta: { width: 22, quiet: true, title: (r) => destinationText(r.destination) } },
  { id: "jobs", header: "Jobs", cell: ({ row }) => jobsWords(row.original.hires), meta: { width: 8, align: "right", quiet: true, title: (r) => jobsWords(r.hires) } },
  { id: "run_date", header: "Payout day", cell: ({ row }) => nairobiDate(row.original.run_date), meta: { width: 12, sortKey: "run_date", title: (r) => nairobiDate(r.run_date) } },
  { id: "cut", header: "Cut", cell: ({ row }) => agoWords(row.original.created_at), meta: { width: 10, sortKey: "cut", quiet: true, title: (r) => nairobiDateTime(r.created_at) } },
  { id: "amount", header: "To send", cell: ({ row }) => figure(row.original.sendable.amount), meta: { width: 11, align: "right", strong: true, sortKey: "amount", title: (r) => `KES ${figure(r.sendable.amount)}` } },
  { id: "status", header: "Status", cell: ({ row }) => <Pill r={row.original} />, meta: { width: 12, noClip: true, skel: 70 } },
];

const SORT_OPTIONS: Array<{ key: PayoutListSort; dir: "asc" | "desc"; label: string }> = [
  { key: "cut", dir: "asc", label: "Longest waiting first" },
  { key: "cut", dir: "desc", label: "Newest first" },
  { key: "run_date", dir: "asc", label: "Payout day: soonest" },
  { key: "run_date", dir: "desc", label: "Payout day: latest" },
  { key: "amount", dir: "desc", label: "Amount: high to low" },
  { key: "amount", dir: "asc", label: "Amount: low to high" },
];

const TOGGLEABLE = [
  { id: "merchant", label: "Merchant" },
  { id: "destination", label: "Pays to" },
  { id: "jobs", label: "Jobs" },
  { id: "run_date", label: "Payout day" },
  { id: "cut", label: "Cut" },
  { id: "amount", label: "To send" },
];
const DEFAULT_HIDDEN = ["destination", "cut"];

const phoneRow = (r: PayoutRunItem) => (
  <>
    <span className="shrink-0 font-mono text-[11px] font-semibold text-muted-foreground">{r.ref}</span>
    <span className="min-w-0 flex-1 truncate font-medium">{r.merchant.name}</span>
    <span className="shrink-0 whitespace-nowrap text-[13px] text-muted-foreground">{nairobiDate(r.run_date)}</span>
    <span className="inline-flex min-w-16 shrink-0 items-center justify-end gap-1.5 whitespace-nowrap font-semibold">
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full bg-current ${TONE_DOT[runStatusView(r.status).tone]}`} aria-label={runStatusView(r.status).label} role="img" />
      {figure(r.sendable.amount)}
    </span>
  </>
);

/** The API's whole-set counts per status, folded onto the filter's keys. */
function tabCounts(c: Record<PayoutRunStatus, number>): Record<Tab, number> {
  return {
    open: c.scheduled + c.failed,
    scheduled: c.scheduled,
    failed: c.failed,
    processing: c.processing,
    paid: c.paid,
    all: c.scheduled + c.failed + c.processing + c.paid,
  };
}

export function Queue(): JSX.Element {
  usePageTitle("Payouts");
  const { rows, counts, params, state } = usePagedTable({
    key: ["admin", "payout-runs", "list"],
    spec: SPEC,
    fetchPage: async ({ tab, values, sort, size, after }) => {
      const r = await fetchPayoutRuns({
        status: tab,
        ...(values.q ? { q: values.q } : {}),
        ...(values.runFrom ? { runFrom: values.runFrom } : {}),
        ...(values.runTo ? { runTo: values.runTo } : {}),
        sort: sort.key,
        dir: sort.dir,
        ...(after ? { cursor: after } : {}),
        pageSize: size,
      });
      return { items: r.data, total: r.total, counts: tabCounts(r.counts), next_cursor: r.next_cursor, has_more: r.has_more };
    },
  });
  const v = params.values;
  const [text, setText] = useSearchBox(params, "q");

  const filters: TableFilter[] = [
    {
      key: "status",
      label: "Status",
      value: params.tab === "open" ? null : (TAB_OPTIONS.find((t) => t.key === params.tab)?.label ?? null),
      onClear: () => params.setTab("open"),
      panel: () => <ChoicePanel options={TAB_OPTIONS} value={params.tab} counts={counts} onChange={params.setTab} />,
    },
    dateRangeFilter(params, "run", "Payout day", "runFrom", "runTo", pastPresets()),
  ];

  return (
    <DataTable
      {...state}
      eyebrow="Money"
      title="Payouts"
      lede="Runs are cut on each merchant's payout day. Check one, then pay it: a payment starts only when you press Pay."
      toggleableColumns={TOGGLEABLE}
      defaultHidden={DEFAULT_HIDDEN}
      columnsKey="payouts"
      search={{ value: text, onChange: setText, placeholder: "Filter by ref or merchant" }}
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
      rowHref={(r) => `/payouts/${r.id}`}
      rowLabel={(r) => `${r.ref} ${r.merchant.name}, ${destinationText(r.destination)}, payout day ${nairobiDate(r.run_date)}, ${jobsWords(r.hires)}, KES ${figure(r.sendable.amount)}, ${runStatusView(r.status).label}`}
      phoneRow={phoneRow}
      noun="payouts"
      emptyTitle="No payouts waiting"
      emptyBody="Nothing to pay or retry. Sent and paid runs are under Filters."
    />
  );
}
