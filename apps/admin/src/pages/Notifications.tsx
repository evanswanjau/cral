import { useEffect, useRef } from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import { CheckCheck } from "lucide-react";
import { fetchNotifications, markNotificationRead, useMarkAllRead, type AdminNotification, type NotificationTab } from "../lib/notifications-api.js";
import { KIND_WORDS, URGENT_KINDS, openPath, rowWords, safeHref } from "../lib/notifications-view.js";
import { agoWords } from "../lib/orders-view.js";
import { nairobiDateTime } from "../lib/review-cases.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { DataTable, type ColumnDef } from "../components/console/table/DataTable.js";
import { useSearchBox } from "../components/console/table/filters.js";
import { usePagedTable, type TableSpec } from "../components/console/table/usePagedTable.js";
import { Button } from "@/components/ui/button";
import { useQueryClient } from "@tanstack/react-query";
import { cn } from "@/lib/utils";

/**
 * Notifications (2026-12-17): the signed-in admin's own staff
 * notifications, on the Portal table standard (`console/table/DataTable`).
 * Not from a canvas (none exists). Unread first, then newest (the API's
 * own order); an "Unread" tab; search over the words. Opening a row goes
 * through `/notifications/:id/open`, which marks it read and then opens
 * its page, so DataTable's own row link does the marking. "Mark all read"
 * marks every unread one.
 */
const FILTERS = ["q"] as const;
type Filter = (typeof FILTERS)[number];
type Sort = "newest";

const SPEC: TableSpec<Filter, Sort, NotificationTab> = {
  filters: FILTERS,
  sorts: ["newest"],
  tabs: ["all", "unread"],
  defaultTab: "all",
  defaultSort: { key: "newest", dir: "desc" },
};

const TABS = [
  { key: "all" as const, label: "All" },
  { key: "unread" as const, label: "Unread" },
];

function Dot({ n }: { n: AdminNotification }): JSX.Element | null {
  if (n.read_at) return null;
  return <span className="mr-2 inline-block h-2 w-2 shrink-0 rounded-full bg-[#2C46D8]" aria-label="Unread" role="img" />;
}

function Kind({ n }: { n: AdminNotification }): JSX.Element {
  const urgent = URGENT_KINDS.has(n.kind);
  return <span className={cn("text-[12.5px]", urgent ? "font-semibold text-[#B42318]" : "text-muted-foreground")}>{KIND_WORDS[n.kind] ?? "Notice"}</span>;
}

const COLUMNS: ColumnDef<AdminNotification, unknown>[] = [
  {
    id: "title",
    header: "Notification",
    cell: ({ row }) => (
      <span className="inline-flex min-w-0 items-center">
        <Dot n={row.original} />
        <span className={cn("truncate", row.original.read_at ? "font-medium text-muted-foreground" : "font-semibold")}>{row.original.title}</span>
      </span>
    ),
    meta: { width: 34, title: (r) => r.title, skel: 70 },
  },
  { id: "body", header: "Detail", cell: ({ row }) => row.original.body ?? "", meta: { width: 34, quiet: true, title: (r) => r.body ?? "" } },
  { id: "kind", header: "Kind", cell: ({ row }) => <Kind n={row.original} />, meta: { width: 14, title: (r) => KIND_WORDS[r.kind] ?? "Notice" } },
  { id: "when", header: "When", cell: ({ row }) => agoWords(row.original.created_at), meta: { width: 18, quiet: true, align: "right", title: (r) => nairobiDateTime(r.created_at) } },
];

const phoneRow = (n: AdminNotification) => (
  <>
    <Dot n={n} />
    <span className={cn("min-w-0 flex-1 truncate", n.read_at ? "text-muted-foreground" : "font-medium")}>{n.title}</span>
    <span className="shrink-0 whitespace-nowrap text-[13px] text-muted-foreground">{agoWords(n.created_at)}</span>
  </>
);

export function Notifications(): JSX.Element {
  usePageTitle("Notifications");
  const { rows, counts, params, state } = usePagedTable({
    key: ["admin", "notifications", "list"],
    spec: SPEC,
    fetchPage: async ({ tab, values, size, after }) =>
      fetchNotifications({ status: tab, limit: size, ...(after ? { cursor: after } : {}), ...(values.q ? { q: values.q } : {}) }),
  });
  const [text, setText] = useSearchBox(params, "q");
  const readAll = useMarkAllRead();
  const unread = counts?.unread ?? 0;
  return (
    <DataTable
      {...state}
      eyebrow="Portal"
      title="Notifications"
      lede="What happened in the queues you work: new and cancelled bookings, overdue handovers, sign-ups, service requests and payouts. Only in the Portal: none of these is emailed or texted."
      headerRight={
        <Button variant="outline" size="sm" onClick={() => readAll.mutate()} disabled={unread === 0 || readAll.isPending}>
          <CheckCheck aria-hidden="true" />
          Mark all read
        </Button>
      }
      tabs={{ options: TABS, value: params.tab, counts, onChange: params.setTab }}
      search={{ value: text, onChange: setText, placeholder: "Filter by words" }}
      filters={[]}
      narrowed={params.tab !== "all" || !!params.values.q}
      onClearAll={() => {
        setText("");
        params.clear();
      }}
      columns={COLUMNS}
      sort={params.sort}
      onSort={() => undefined}
      rows={rows}
      rowKey={(n) => n.id}
      rowHref={(n) => openPath(n)}
      rowLabel={rowWords}
      phoneRow={phoneRow}
      noun="notifications"
      emptyTitle={params.tab === "unread" ? "Nothing unread" : "No notifications yet"}
      emptyBody={params.tab === "unread" ? "You have read everything. The All tab keeps the rest." : "New bookings, overdue handovers, sign-ups and payouts in your queues will show here."}
    />
  );
}

/**
 * `/notifications/:id/open`: marks the notification read, then replaces
 * this entry with its page, so Back returns to where the admin was. If
 * the mark fails (gone, or not this admin's), it opens the list instead.
 */
export function OpenNotification(): JSX.Element | null {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const once = useRef(false);
  useEffect(() => {
    if (!id || once.current) return;
    once.current = true;
    markNotificationRead(id)
      .then((n) => navigate(safeHref(n.href), { replace: true }))
      .catch(() => navigate("/notifications", { replace: true }))
      .finally(() => void qc.invalidateQueries({ queryKey: ["admin", "notifications"] }));
  }, [id, navigate, qc]);
  if (!id) return <Navigate to="/notifications" replace />;
  return <p className="px-1 py-6 font-mono text-[12px] text-muted-foreground">Opening</p>;
}
