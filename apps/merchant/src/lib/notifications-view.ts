import type { IconName } from "@cral/ui/v2";
import { clean, nairobiDayKey, runDate } from "./payout-view.js";
import type {
  NotificationCategory,
  NotificationFilter,
  NotificationListResult,
  NotificationPreferenceRow,
  NotificationRow,
} from "./notifications-api.js";

/**
 * The words and rules of the Notifications feed and Settings ->
 * Notifications (Phase 7 M9b), kept pure so they are tested. Backed by
 * `apps/api/src/modules/notifications/service.ts` (the feed, its counts
 * and urgent row over the whole feed, preferences, 422 `channel_locked`),
 * `lib/notifications.ts` (categories, locked SMS) and
 * `jobs/notification-delivery.ts` (SMS needs `users.phone_verified`).
 * Merchant copy is "-" only.
 */

// ---------------------------------------------------------------------
// The feed
// ---------------------------------------------------------------------

/** 30 a page (the API takes 1-100). */
export const NOTIFICATIONS_PAGE = 30;

/** Under the `["notifications"]` prefix, so mark read and mark all refresh it. */
export function feedKey(filter: NotificationFilter): readonly ["notifications", NotificationFilter, "pages"] {
  return ["notifications", filter, "pages"] as const;
}

export function notificationNextPage(last: Pick<NotificationListResult, "has_more" | "next_cursor">): string | undefined {
  return last.has_more && last.next_cursor ? last.next_cursor : undefined;
}

/** Counts, unread and the urgent row are over the whole feed: read them from page one only. */
export function firstPage(pages: NotificationListResult[] | undefined): NotificationListResult | null {
  return pages?.[0] ?? null;
}

/**
 * The API's urgent row (the newest unread booking row), hidden once the
 * same row reads as read in the loaded pages (a later page can be fresher
 * than page one after a mark read).
 */
export function urgentRow(first: NotificationListResult | null, rows: NotificationRow[]): NotificationRow | null {
  const urgent = first?.urgent ?? null;
  if (!urgent || urgent.read) return null;
  if (rows.some((r) => r.id === urgent.id && r.read)) return null;
  return urgent;
}

/** The newest unread booking row, not proof the request still waits: no "waiting" or "request" claim. */
export function urgentWords(row: Pick<NotificationRow, "title" | "body">): { title: string; body: string } {
  return { title: `Unread: ${clean(row.title).trim()}`, body: clean(row.body).trim() };
}

/** The row's icon and word, so the kind never rests on colour alone. */
export function kindIcon(kind: string): { icon: IconName; word: string } {
  switch (kind) {
    case "hire":
      return { icon: "car", word: "Booking" };
    case "money":
      return { icon: "wallet", word: "Money" };
    case "doc":
      return { icon: "doc", word: "Document" };
    case "rate":
      return { icon: "spark", word: "Rating" };
    default:
      return { icon: "bell", word: "Notice" };
  }
}

export type DayGroup = "Today" | "Yesterday" | "Earlier";
const GROUP_ORDER: DayGroup[] = ["Today", "Yesterday", "Earlier"];

/** The Nairobi day an instant falls in, against now. */
export function dayGroup(iso: string, now: Date = new Date()): DayGroup {
  const day = nairobiDayKey(iso);
  if (day === nairobiDayKey(now)) return "Today";
  if (day === nairobiDayKey(new Date(now.getTime() - 24 * 60 * 60 * 1000))) return "Yesterday";
  return "Earlier";
}

/** Every loaded row, grouped by Nairobi day, newest group first; empty groups dropped. */
export function dayGroups(rows: NotificationRow[], now: Date = new Date()): Array<{ label: DayGroup; rows: NotificationRow[] }> {
  return GROUP_ORDER.map((label) => ({ label, rows: rows.filter((r) => dayGroup(r.occurred_at, now) === label) })).filter(
    (g) => g.rows.length > 0,
  );
}

/** "9 December 2026, 07:12", Nairobi. */
export function whenWords(iso: string): string {
  const hhmm = new Date(Date.parse(iso) + 3 * 60 * 60 * 1000).toISOString().slice(11, 16);
  return `${runDate(nairobiDayKey(iso))}, ${hhmm}`;
}

/** The feed's foot: how many of the filter's total are loaded; the 90-day sweep (`RETENTION_DAYS`). */
export function feedFoot(shown: number, total: number | undefined): string {
  const of = total !== undefined && total >= shown ? ` of ${total}` : "";
  return `Showing ${shown}${of}. Notifications are kept for 90 days.`;
}

export function feedEmpty(filter: NotificationFilter): { title: string; body: string } {
  if (filter === "all") return { title: "Nothing here yet", body: "Booking requests, payouts and reviewer notes show here as they happen." };
  if (filter === "unread") return { title: "Nothing unread", body: "You've read every notification." };
  return { title: "Nothing in this filter", body: "Try All to see every notification." };
}

export const FEED_LEDE = "What happened on your account, newest first.";

// ---------------------------------------------------------------------
// Where alerts go
// ---------------------------------------------------------------------

/**
 * The feed's side line. Every alert is in the feed (`notify` writes the
 * row); SMS goes out only to a verified phone, so SMS is claimed only
 * then.
 */
export function channelWords(prefs: Pick<NotificationPreferenceRow, "sms" | "email">[] | undefined, phoneVerified: boolean): string {
  if (!prefs) return "Every alert shows here. SMS and email follow your Notifications settings.";
  const sms = phoneVerified && prefs.some((c) => c.sms);
  const email = prefs.some((c) => c.email);
  const also = sms && email ? "by SMS and email" : sms ? "by SMS" : email ? "by email" : null;
  const head = also ? `Every alert shows here, and some also go out ${also}, as set in Notifications settings.` : "Every alert shows here only.";
  return phoneVerified ? head : `${head} SMS alerts need a verified phone number.`;
}

// ---------------------------------------------------------------------
// Settings -> Notifications
// ---------------------------------------------------------------------

export type ChannelKey = "sms" | "email";
export const CHANNELS: Array<{ key: ChannelKey; label: string }> = [
  { key: "sms", label: "SMS" },
  { key: "email", label: "Email" },
];

export type PrefsDraft = Partial<Record<NotificationCategory, { sms: boolean; email: boolean }>>;

export function prefsDraft(rows: Pick<NotificationPreferenceRow, "category" | "sms" | "email">[]): PrefsDraft {
  const d: PrefsDraft = {};
  for (const r of rows) d[r.category] = { sms: r.sms, email: r.email };
  return d;
}

export function prefsDirty(base: PrefsDraft, draft: PrefsDraft): boolean {
  return (Object.keys(base) as NotificationCategory[]).some(
    (k) => base[k]?.sms !== draft[k]?.sms || base[k]?.email !== draft[k]?.email,
  );
}

const isLocked = (row: Pick<NotificationPreferenceRow, "locked">, ch: ChannelKey) => row.locked.includes(ch);

/**
 * The `PUT /merchant/notification-preferences` body: every category, in
 * the API's order, a locked channel always sent on (the API is 422
 * `channel_locked` for a locked channel sent off).
 */
export function prefsBody(
  draft: PrefsDraft,
  rows: Pick<NotificationPreferenceRow, "category" | "sms" | "email" | "locked">[],
): { categories: Array<{ category: NotificationCategory; sms: boolean; email: boolean }> } {
  return {
    categories: rows.map((row) => {
      const d = draft[row.category] ?? { sms: row.sms, email: row.email };
      return {
        category: row.category,
        sms: isLocked(row, "sms") ? true : d.sms,
        email: isLocked(row, "email") ? true : d.email,
      };
    }),
  };
}

/** A locked SMS row: always texted, but only to a verified phone (`deliverNotification`). */
export function lockedWords(phoneVerified: boolean): string {
  return phoneVerified ? "Always sent by SMS" : "Verify your phone to get this by SMS";
}

/** Each switch's own accessible name: "Payout sent, SMS". */
export function switchName(label: string, channel: ChannelKey): string {
  return `${clean(label).trim()}, ${channel === "sms" ? "SMS" : "email"}`;
}

export const ALERTS_LEDE = "Every alert shows in Notifications. Choose which also go out by SMS or email.";
export const SMS_UNVERIFIED_WORDS = "SMS alerts need a verified phone number. None are texted until it is verified.";
