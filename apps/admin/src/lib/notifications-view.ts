import type { AdminNotification, AdminNotificationKind } from "./notifications-api.js";

/**
 * The bell and the Notifications page's rules (2026-12-17), pure so they
 * are tested without a DOM.
 */

/** What each kind is about, in one or two words (the page's Kind column). */
export const KIND_WORDS: Record<AdminNotificationKind, string> = {
  booking_requested: "New booking",
  booking_cancelled: "Cancelled",
  booking_flagged: "Flagged",
  pickup_overdue: "Pickup overdue",
  return_overdue: "Return overdue",
  renter_document: "Renter papers",
  merchant_submitted: "Merchant sign-up",
  service_requested: "Service request",
  payout_run_cut: "Payout run",
  payout_failed: "Payout failed",
};

/** The kinds that mean something went wrong: drawn in red, with the word, never colour alone. */
export const URGENT_KINDS: ReadonlySet<AdminNotificationKind> = new Set(["pickup_overdue", "return_overdue", "payout_failed"]);

/**
 * Where a notification opens: its Portal path, only when it is one
 * (`/x`, never `//host` or a full URL). Anything else opens the
 * Notifications page instead of leaving the Portal.
 */
export function safeHref(href: string): string {
  return /^\/(?!\/)[\w\-/.?=&]*$/.test(href) ? href : "/notifications";
}

/** The path that marks a notification read, then opens its page. */
export function openPath(n: Pick<AdminNotification, "id">): string {
  return `/notifications/${encodeURIComponent(n.id)}/open`;
}

/** The bell's badge: the count, capped so it fits ("99+"). */
export function badgeText(n: number): string | null {
  if (n <= 0) return null;
  return n > 99 ? "99+" : String(n);
}

/** What a screen reader hears for a row: "Unread. Return overdue: CB-1 return overdue. Due back ...". */
export function rowWords(n: AdminNotification): string {
  return [n.read_at ? null : "Unread.", `${KIND_WORDS[n.kind] ?? "Notice"}: ${n.title}.`, n.body].filter(Boolean).join(" ");
}
