import { INBOX_QUEUES, type AdminRole, type InboxGroup, type InboxQueueKey } from "@cral/types/src/ops-access";

/**
 * The Dashboard's "Needs you" strip and the menu's counts (2026-12-17; the
 * Inbox page's rules, O1, moved here when the Dashboard replaced it). Pure,
 * so they are tested without a DOM. The API (`GET /admin/inbox`,
 * `openapi/admin-inbox.yaml`) sends keys, counts and times; labels, groups
 * and routes come from the shared `INBOX_QUEUES` table.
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

export interface NeedsTile {
  key: InboxQueueKey;
  group: string;
  label: string;
  to: string;
  count: number;
  oldestAt: string | null;
}

export type NeedsView = { kind: "unassigned" } | { kind: "clear" } | { kind: "tiles"; tiles: NeedsTile[] };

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
export function needsView(res: InboxResponse, role: AdminRole): NeedsView {
  if (res.data.length === 0) return { kind: "unassigned" };
  const order = new Map(INBOX_QUEUES.map((q, i) => [q.key, i]));
  const rows: NeedsTile[] = [];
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
  return { kind: "tiles", tiles: rows };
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

/**
 * How long a queue's oldest item has waited, as a screen cue for Ops only
 * (2026-12-18 design brief, the owner's default): amber from 2 days, red
 * from 7. Never a promise to anyone; drawn with a glyph and the words,
 * never colour alone.
 */
export const AGE_AMBER_DAYS = 2;
export const AGE_RED_DAYS = 7;
export type AgeBand = "none" | "amber" | "red";

export function ageBand(iso: string, now: Date = new Date()): AgeBand {
  const days = (now.getTime() - new Date(iso).getTime()) / 86_400_000;
  if (days >= AGE_RED_DAYS) return "red";
  if (days >= AGE_AMBER_DAYS) return "amber";
  return "none";
}

/** The tile link's whole name for a screen reader: "Vehicles to review, 7 waiting, oldest 2 days". */
export function tileName(r: NeedsTile, now: Date = new Date()): string {
  return `${r.label}, ${r.count} waiting${r.oldestAt ? `, oldest ${waited(r.oldestAt, now)}` : ""}`;
}

/** The menu's counts: the total waiting (on Dashboard), and each queue's own count by key (its row's badge). */
export function navCounts(res: InboxResponse | undefined): { total: number; byKey: Partial<Record<InboxQueueKey, number>> } {
  if (!res) return { total: 0, byKey: {} };
  return { total: res.total, byKey: Object.fromEntries(res.data.map((r) => [r.key, r.count])) };
}
