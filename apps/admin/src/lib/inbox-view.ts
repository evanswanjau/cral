import { INBOX_QUEUES, type AdminRole, type InboxGroup, type InboxQueueKey } from "@cral/types/src/ops-access";

/**
 * The Inbox screen's rules (Phase 7 O1), pure so they are tested without a
 * DOM. The API (`openapi/admin-inbox.yaml`) sends keys, counts and times;
 * labels, groups and routes come from the shared `INBOX_QUEUES` table.
 */

export interface InboxApiRow {
  key: InboxQueueKey;
  count: number;
  oldest_at: string | null;
}

export interface InboxResponse {
  data: InboxApiRow[];
  total: number;
}

export interface InboxRowView {
  key: InboxQueueKey;
  group: string;
  label: string;
  to: string;
  count: number;
  oldestAt: string | null;
}

export type InboxView = { kind: "unassigned" } | { kind: "clear" } | { kind: "rows"; rows: InboxRowView[] };

const GROUP_LABEL: Record<InboxGroup, string> = {
  review: "Review",
  orders: "Orders",
  money: "Money",
  people: "People",
};

/**
 * No queues at all (a reviewer with none assigned) is "nothing assigned",
 * not "all clear". Otherwise only queues with something waiting show,
 * longest wait first; a queue with no time goes last, in menu order.
 */
export function inboxView(res: InboxResponse, role: AdminRole): InboxView {
  if (res.data.length === 0) return { kind: "unassigned" };
  const order = new Map(INBOX_QUEUES.map((q, i) => [q.key, i]));
  const rows: InboxRowView[] = [];
  for (const r of res.data) {
    const def = INBOX_QUEUES.find((q) => q.key === r.key);
    if (!def || r.count <= 0) continue;
    rows.push({
      key: r.key,
      group: GROUP_LABEL[def.group],
      label: role === "admin_super" && def.superLabel ? def.superLabel : def.label,
      to: def.to,
      count: r.count,
      oldestAt: r.oldest_at,
    });
  }
  if (rows.length === 0) return { kind: "clear" };
  rows.sort((a, b) => {
    if (a.oldestAt && b.oldestAt && a.oldestAt !== b.oldestAt) return a.oldestAt < b.oldestAt ? -1 : 1;
    if (a.oldestAt && !b.oldestAt) return -1;
    if (!a.oldestAt && b.oldestAt) return 1;
    return (order.get(a.key) ?? 0) - (order.get(b.key) ?? 0);
  });
  return { kind: "rows", rows };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** How long since `iso`, in the largest whole unit: "40 minutes", "5 hours", "2 days". */
export function waited(iso: string, now: Date = new Date()): string {
  const ms = Math.max(0, now.getTime() - new Date(iso).getTime());
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) return plural(Math.max(1, minutes), "minute");
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return plural(hours, "hour");
  return plural(Math.floor(hours / 24), "day");
}

/** The row link's whole name for a screen reader: "Vehicles to review, 7 waiting, oldest 2 days". */
export function rowName(r: InboxRowView, now: Date = new Date()): string {
  return `${r.label}, ${r.count} waiting${r.oldestAt ? `, oldest ${waited(r.oldestAt, now)}` : ""}`;
}

/** The nav's counts: the Inbox total, and the renters waiting beside Renters (H5). */
export function navCounts(res: InboxResponse | undefined): { total: number; renters: number } {
  if (!res) return { total: 0, renters: 0 };
  return { total: res.total, renters: res.data.find((r) => r.key === "renters")?.count ?? 0 };
}
