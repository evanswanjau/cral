import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AlertTriangle, Check } from "lucide-react";
import { fetchQueue, type QueueRow, type ReviewBucket } from "../../lib/vehicles-api.js";
import { agoWords } from "../../lib/orders-view.js";
import { TONE_DOT, TONE_PILL, VEHICLE_BUCKET_LABEL, overdueView, reviewNext, vehicleStatusView } from "../../lib/queue-view.js";
import { nairobiDateTime } from "../../lib/review-cases.js";
import { caseOpen, waitingLine } from "../../lib/review-view.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { BUCKET_ORDER } from "../../components/console/status.js";
import { ChoicePanel, DataTable, type ColumnDef, type TableFilter } from "../../components/console/table/DataTable.js";
import { useSearchBox } from "../../components/console/table/filters.js";
import { usePagedTable, type TableSpec } from "../../components/console/table/usePagedTable.js";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

/**
 * Vehicle review on the Portal table standard (`console/table/DataTable`,
 * 2026-12-16, after Bookings): the buckets as the Status filter with the
 * API's whole-set counts, "Only mine", search over the plate, car and
 * merchant, newest or oldest first, 12 rows a page on the API's cursor,
 * everything in the URL (`status` is the bucket; the older `?bucket=` is
 * read once). "Review next" opens the longest-waiting open case shown
 * (`reviewNext`), and the overdue line names the oldest overdue case.
 */
type Bucket = ReviewBucket | "all";
type Sort = "submitted";
const FILTERS = ["q", "mine"] as const;
type Filter = (typeof FILTERS)[number];
const TAB_OPTIONS = BUCKET_ORDER.map((b) => ({ key: b, label: VEHICLE_BUCKET_LABEL[b] }));

const SPEC: TableSpec<Filter, Sort, Bucket> = {
  filters: FILTERS,
  sorts: ["submitted"],
  tabs: BUCKET_ORDER,
  defaultTab: "needs_review",
  defaultSort: { key: "submitted", dir: "desc" },
};

const plate = "inline-block max-w-[72px] min-[1100px]:max-w-24 truncate rounded bg-[#F1F2F5] px-1.5 py-px align-middle font-mono text-[10px] font-semibold leading-[1.4] tracking-[.02em] text-[#4B5563]";
const docsCell = (r: QueueRow): string => `${r.docs_accepted} of ${r.docs_total}`;
const waitCell = (r: QueueRow, slaDays: number): { words: string; state: "overdue" | "due" | "ok" | "closed" } =>
  caseOpen(r.status) ? waitingLine(r.waiting_hours, slaDays) : { words: agoWords(r.submitted_at), state: "closed" };

function Pill({ r }: { r: QueueRow }): JSX.Element {
  const view = vehicleStatusView(r.status, r.assigned_to_me);
  return <Badge variant={TONE_PILL[view.tone]}>{view.label}</Badge>;
}

function columns(slaDays: number): ColumnDef<QueueRow, unknown>[] {
  return [
    {
      id: "car",
      header: "Vehicle",
      cell: ({ row }) => (
        <>
          <span className={`${plate} mr-1.5`}>{row.original.registration}</span>
          <span className="align-middle font-semibold">{row.original.title}</span>
        </>
      ),
      meta: { width: 24, title: (r) => `${r.registration} ${r.title}`, skel: 75 },
    },
    { id: "type", header: "Type", cell: ({ row }) => `${row.original.type}, ${row.original.year}`, meta: { width: 12, quiet: true, title: (r) => `${r.type}, ${r.year}` } },
    { id: "county", header: "County", cell: ({ row }) => row.original.county ?? <span className="text-muted-foreground">Not given</span>, meta: { width: 10, quiet: true, title: (r) => r.county ?? "Not given" } },
    { id: "merchant", header: "Merchant", cell: ({ row }) => row.original.merchant_name, meta: { width: 17, title: (r) => r.merchant_name } },
    {
      id: "docs",
      header: "Documents",
      cell: ({ row }) => <span className={row.original.docs_has_issue ? "font-semibold text-[#B45309]" : undefined}>{docsCell(row.original)}</span>,
      meta: { width: 9, align: "right", quiet: true, title: (r) => `${docsCell(r)} documents accepted${r.docs_has_issue ? ", one needs attention" : ""}` },
    },
    { id: "reviewer", header: "Reviewer", cell: ({ row }) => row.original.assignee_initials ?? <span className="text-muted-foreground">Nobody</span>, meta: { width: 8, quiet: true, title: (r) => r.assignee_initials ?? "Nobody" } },
    {
      id: "waiting",
      header: "Waiting",
      cell: ({ row }) => {
        const w = waitCell(row.original, slaDays);
        return <span className={w.state === "overdue" ? "font-semibold text-[#B42318]" : w.state === "due" ? "font-semibold text-[#B45309]" : undefined}>{w.words}</span>;
      },
      meta: { width: 12, sortKey: "submitted", quiet: true, title: (r) => `Sent ${nairobiDateTime(r.submitted_at)}` },
    },
    { id: "status", header: "Status", cell: ({ row }) => <Pill r={row.original} />, meta: { width: 12, noClip: true, skel: 70 } },
  ];
}

const SORT_OPTIONS: Array<{ key: Sort; dir: "asc" | "desc"; label: string }> = [
  { key: "submitted", dir: "desc", label: "Newest first" },
  { key: "submitted", dir: "asc", label: "Longest waiting first" },
];

const TOGGLEABLE = [
  { id: "type", label: "Type" },
  { id: "county", label: "County" },
  { id: "merchant", label: "Merchant" },
  { id: "docs", label: "Documents" },
  { id: "reviewer", label: "Reviewer" },
  { id: "waiting", label: "Waiting" },
];

const phoneRow = (r: QueueRow) => (
  <>
    <span className={`${plate} shrink-0`}>{r.registration}</span>
    <span className="min-w-0 flex-1 truncate font-medium">{r.title}</span>
    <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[13px] text-muted-foreground">
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full bg-current ${TONE_DOT[vehicleStatusView(r.status, r.assigned_to_me).tone]}`} aria-label={vehicleStatusView(r.status, r.assigned_to_me).label} role="img" />
      {agoWords(r.submitted_at)}
    </span>
  </>
);

export function Queue(): JSX.Element {
  usePageTitle("Vehicle review");
  const navigate = useNavigate();
  const [busyNext, setBusyNext] = useState(false);
  const [first, setFirst] = useState<{ slaDays: number; counts: Record<Bucket, number> } | null>(null);

  const { rows, params, state } = usePagedTable({
    key: ["admin", "vehicles", "queue"],
    spec: SPEC,
    fetchPage: async ({ tab, values, sort, size, after }) => {
      const r = await fetchQueue({
        bucket: tab,
        ...(values.mine === "1" ? { mine: true } : {}),
        ...(values.q ? { q: values.q } : {}),
        dir: sort.dir,
        ...(after ? { cursor: after } : {}),
        pageSize: size,
      });
      setFirst({ slaDays: r.sla_days, counts: r.counts });
      return { items: r.data, total: r.total, counts: r.counts, next_cursor: r.next_cursor, has_more: r.has_more };
    },
  });
  const v = params.values;
  const mine = v.mine === "1";
  const slaDays = first?.slaDays ?? 2;
  const [text, setText] = useSearchBox(params, "q");

  // Bucket counts are the whole set (not only yours), so they show only without "Only mine".
  const counts = first && !mine ? first.counts : null;
  const overdue = overdueView(rows, { hasMore: state.hasMore, slaDays });
  const nextCase = reviewNext(rows, params.tab);

  const filters: TableFilter[] = [
    {
      key: "status",
      label: "Bucket",
      value: params.tab === "needs_review" ? null : VEHICLE_BUCKET_LABEL[params.tab],
      onClear: () => params.setTab("needs_review"),
      panel: () => <ChoicePanel options={TAB_OPTIONS} value={params.tab} counts={counts} onChange={params.setTab} />,
    },
  ];

  return (
    <DataTable
      {...state}
      eyebrow="Review"
      title="Vehicles"
      lede={mine ? "Cases assigned to you. Open one to check its documents and decide." : "Every submission from every merchant. Open one to check its documents and decide."}
      headerRight={
        <>
          <Button variant="outline" aria-pressed={mine} className={mine ? "border-primary text-primary" : undefined} onClick={() => params.set("mine", mine ? "" : "1")}>
            {mine && <Check className="!h-4 !w-4" />}
            Only mine
          </Button>
          <Button
            disabled={busyNext || !nextCase}
            onClick={() => {
              if (!nextCase) return;
              setBusyNext(true);
              navigate(`/vehicles/${nextCase.id}`);
            }}
          >
            Review next
          </Button>
        </>
      }
      stats={
        overdue && (
          <div className="flex items-center gap-3 rounded-[10px] border border-[#F3DCA8] bg-[#FFF7E6] px-4 py-2.5 text-[13px] font-medium text-[#7A4B00]" role="status">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span className="min-w-0 flex-1 truncate">{overdue.words}</span>
            <Link to={`/vehicles/${overdue.open.id}`} className="shrink-0 font-semibold text-[#7A4B00] underline underline-offset-2">
              {overdue.open.label}
            </Link>
          </div>
        )
      }
      toggleableColumns={TOGGLEABLE}
      defaultHidden={["county", "reviewer"]}
      columnsKey="vehicles"
      search={{ value: text, onChange: setText, placeholder: "Filter by plate, car or merchant" }}
      filters={filters}
      narrowed={params.tab !== "needs_review" || FILTERS.some((f) => !!v[f])}
      onClearAll={() => {
        setText("");
        params.clear();
      }}
      columns={columns(slaDays)}
      sort={params.sort}
      onSort={params.cycleSort}
      sortOptions={SORT_OPTIONS}
      onSortSet={params.setSort}
      rows={rows}
      rowKey={(r) => r.id}
      rowHref={(r) => `/vehicles/${r.id}`}
      rowLabel={(r) => `${r.registration} ${r.title}, ${r.type} ${r.year}, merchant ${r.merchant_name}, ${docsCell(r)} documents accepted, ${waitCell(r, slaDays).words}, ${vehicleStatusView(r.status, r.assigned_to_me).label}`}
      phoneRow={phoneRow}
      noun="cases"
      emptyTitle="No cases to review"
      emptyBody="Nothing waits on a reviewer. Other buckets are under Filters."
    />
  );
}
