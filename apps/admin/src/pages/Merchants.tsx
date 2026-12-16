import { useQuery } from "@tanstack/react-query";
import { fetchAgents } from "../lib/agents-api.js";
import { getAdminClaims } from "../lib/auth.js";
import { fetchMerchants, type MerchantListSort, type MerchantListTab, type MerchantRow } from "../lib/merchants-api.js";
import { AGENT_ROSTER_KEY, broughtInWords, contactWords, fleetWords, joinedWords, merchantStatusView, waitingWords } from "../lib/people-view.js";
import { TONE_DOT, TONE_PILL } from "../lib/queue-view.js";
import { nairobiDate } from "../lib/review-cases.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { ChoicePanel, DataTable, type ColumnDef, type TableFilter } from "../components/console/table/DataTable.js";
import { useSearchBox } from "../components/console/table/filters.js";
import { usePagedTable, type TableSpec } from "../components/console/table/usePagedTable.js";
import { Badge } from "@/components/ui/badge";

/**
 * Every merchant with a vehicle, driver or document in front of Ops.
 *
 * On the Portal table standard (`console/table/DataTable`, 2026-12-16,
 * after Bookings): a Status filter with counts ("Waiting" is something of
 * theirs in front of Ops; the account badges otherwise), search over the
 * name, contact and county, the owner's Agent filter (B2: who brought a
 * merchant in is the owner's report, so no one else sees the column or the
 * filter), sort on waiting, joined, name and fleet, 12 rows a page on the
 * API's cursor, everything in the URL. Most waiting first by default.
 */
const FILTERS = ["q", "agent"] as const;
type Filter = (typeof FILTERS)[number];
const SORTS = ["waiting", "joined", "name", "fleet"] as const satisfies readonly MerchantListSort[];
const TAB_OPTIONS: ReadonlyArray<{ key: MerchantListTab; label: string }> = [
  { key: "all", label: "All" },
  { key: "waiting", label: "Waiting on Ops" },
  { key: "new_merchant", label: "Not verified yet" },
  { key: "changes_requested", label: "Changes sent" },
  { key: "verified", label: "Verified" },
];
const TABS = TAB_OPTIONS.map((t) => t.key);

const SPEC: TableSpec<Filter, MerchantListSort, MerchantListTab> = {
  filters: FILTERS,
  sorts: SORTS,
  tabs: TABS,
  defaultTab: "all",
  defaultSort: { key: "waiting", dir: "desc" },
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const fleetCell = (m: MerchantRow): string => [m.fleet > 0 && plural(m.fleet, "vehicle", "vehicles"), m.drivers > 0 && plural(m.drivers, "driver", "drivers")].filter(Boolean).join(", ") || "None yet";
const townsWords = (m: MerchantRow): string => (m.towns.length ? m.towns.join(", ") : "No county on file");
const agentCell = (m: MerchantRow): string => (m.agent === undefined ? "" : m.agent === null ? "Own sign-up" : m.agent.name || "An agent");

function Pill({ m }: { m: MerchantRow }): JSX.Element {
  const view = merchantStatusView({ badge: m.badge });
  return <Badge variant={TONE_PILL[view.tone]}>{view.label}</Badge>;
}

const COLUMNS: ColumnDef<MerchantRow, unknown>[] = [
  { id: "name", header: "Merchant", cell: ({ row }) => <span className="font-semibold">{row.original.name}</span>, meta: { width: 22, title: (m) => m.name, skel: 70 } },
  { id: "contact", header: "Contact", cell: ({ row }) => contactWords(row.original.contact), meta: { width: 20, quiet: true, title: (m) => contactWords(m.contact) } },
  { id: "towns", header: "County", cell: ({ row }) => townsWords(row.original), meta: { width: 13, quiet: true, title: townsWords } },
  { id: "fleet", header: "Fleet", cell: ({ row }) => fleetCell(row.original), meta: { width: 14, sortKey: "fleet", title: fleetWords } },
  { id: "waiting", header: "Waiting", cell: ({ row }) => (row.original.waiting > 0 ? <span className="font-semibold text-[#B45309]">{row.original.waiting}</span> : <span className="text-muted-foreground">0</span>), meta: { width: 9, align: "right", sortKey: "waiting", title: (m) => waitingWords(m) ?? "Nothing waiting" } },
  { id: "agent", header: "Agent", cell: ({ row }) => agentCell(row.original), meta: { width: 12, quiet: true, title: (m) => broughtInWords(m.agent) ?? "" } },
  { id: "joined", header: "Joined", cell: ({ row }) => nairobiDate(row.original.joined), meta: { width: 11, sortKey: "joined", quiet: true, title: (m) => joinedWords(m.joined) } },
  { id: "status", header: "Status", cell: ({ row }) => <Pill m={row.original} />, meta: { width: 13, noClip: true, skel: 70 } },
];

const SORT_OPTIONS: Array<{ key: MerchantListSort; dir: "asc" | "desc"; label: string }> = [
  { key: "waiting", dir: "desc", label: "Most waiting first" },
  { key: "joined", dir: "desc", label: "Newest first" },
  { key: "joined", dir: "asc", label: "Oldest first" },
  { key: "name", dir: "asc", label: "Name A to Z" },
  { key: "fleet", dir: "desc", label: "Biggest fleet first" },
];

const TOGGLEABLE = [
  { id: "contact", label: "Contact" },
  { id: "towns", label: "County" },
  { id: "fleet", label: "Fleet" },
  { id: "waiting", label: "Waiting" },
  { id: "agent", label: "Agent" },
  { id: "joined", label: "Joined" },
];

const phoneRow = (m: MerchantRow) => (
  <>
    <span className="min-w-0 flex-1 truncate font-medium">{m.name}</span>
    <span className="min-w-0 max-w-[9rem] truncate text-[13px] text-muted-foreground">{fleetCell(m)}</span>
    <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[13px]">
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full bg-current ${TONE_DOT[merchantStatusView({ badge: m.badge }).tone]}`} aria-label={merchantStatusView({ badge: m.badge }).label} role="img" />
      {m.waiting > 0 ? <span className="font-semibold text-[#B45309]">{m.waiting} waiting</span> : <span className="text-muted-foreground">0 waiting</span>}
    </span>
  </>
);

export function Merchants(): JSX.Element {
  usePageTitle("Merchants");
  // Who brought a merchant in is the owner's report (B2); a reviewer's directory is unchanged.
  const isOwner = getAdminClaims()?.role === "admin_super";
  const { rows, counts, params, state } = usePagedTable({
    key: ["admin", "merchants", "list"],
    spec: SPEC,
    fetchPage: async ({ tab, values, sort, size, after }) => {
      const r = await fetchMerchants({
        status: tab,
        ...(values.q ? { q: values.q } : {}),
        ...(isOwner && values.agent ? { agent: values.agent } : {}),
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
  const agents = useQuery({ queryKey: AGENT_ROSTER_KEY, queryFn: fetchAgents, enabled: isOwner });

  const agentOptions = [
    { key: "", label: "Everyone" },
    { key: "none", label: "Signed up on their own" },
    ...(agents.data?.data ?? []).map((a) => ({ key: a.id, label: `${a.name}${a.status === "disabled" ? " (disabled)" : ""}` })),
  ];
  const filters: TableFilter[] = [
    {
      key: "status",
      label: "Status",
      value: params.tab === "all" ? null : (TAB_OPTIONS.find((t) => t.key === params.tab)?.label ?? null),
      onClear: () => params.setTab("all"),
      panel: () => <ChoicePanel options={TAB_OPTIONS} value={params.tab} counts={counts} onChange={params.setTab} />,
    },
    ...(isOwner
      ? [
          {
            key: "agent",
            label: "Agent",
            value: v.agent ? (agentOptions.find((o) => o.key === v.agent)?.label ?? v.agent) : null,
            onClear: () => params.set("agent", ""),
            panel: () => <ChoicePanel options={agentOptions} value={v.agent} counts={null} onChange={(k) => params.set("agent", k)} />,
          } satisfies TableFilter,
        ]
      : []),
  ];

  return (
    <DataTable
      {...state}
      eyebrow="People"
      title="Merchants"
      lede="Merchants with a vehicle, driver or document with us. Open one to see their whole fleet in one place before you judge any single car."
      toggleableColumns={TOGGLEABLE}
      defaultHidden={["towns", ...(isOwner ? [] : ["agent"])]}
      hiddenColumns={isOwner ? [] : ["agent"]}
      columnsKey={isOwner ? "merchants-owner" : "merchants"}
      search={{ value: text, onChange: setText, placeholder: "Filter by name, phone or county" }}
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
      rowKey={(m) => m.id}
      rowHref={(m) => `/merchants/${m.id}`}
      rowLabel={(m) => `${m.name}, ${fleetWords(m)}, ${townsWords(m)}, ${contactWords(m.contact)}, ${waitingWords(m) ?? "nothing waiting"}, ${joinedWords(m.joined)}, ${merchantStatusView({ badge: m.badge }).label}`}
      phoneRow={phoneRow}
      noun="merchants"
      emptyTitle="No merchants yet"
      emptyBody="A merchant is listed once they send in a vehicle, a driver or a document."
    />
  );
}
