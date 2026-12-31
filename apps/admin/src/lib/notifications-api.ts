import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiGet, apiPost } from "./api.js";

/** `openapi/admin-notifications.yaml` (2026-12-17): the signed-in admin's own staff notifications. In-app only. */

export type AdminNotificationKind =
  | "booking_requested"
  | "booking_cancelled"
  | "booking_flagged"
  | "pickup_overdue"
  | "return_overdue"
  | "renter_document"
  | "merchant_submitted"
  | "service_requested"
  | "payout_run_cut"
  | "payout_failed";

export interface AdminNotification {
  id: string;
  kind: AdminNotificationKind;
  title: string;
  body: string | null;
  /** A Portal path. */
  href: string;
  read_at: string | null;
  created_at: string;
}

export type NotificationTab = "all" | "unread";

export interface NotificationPage {
  items: AdminNotification[];
  total: number;
  counts: Record<NotificationTab, number>;
  next_cursor: string | null;
  has_more: boolean;
}

export function fetchNotifications(q: { status: NotificationTab; limit: number; cursor?: string; q?: string }): Promise<NotificationPage> {
  const p = new URLSearchParams({ status: q.status, limit: String(q.limit) });
  if (q.cursor) p.set("cursor", q.cursor);
  if (q.q) p.set("q", q.q);
  return apiGet<NotificationPage>(`/admin/notifications?${p.toString()}`);
}

export function markNotificationRead(id: string): Promise<AdminNotification> {
  return apiPost<AdminNotification>(`/admin/notifications/${encodeURIComponent(id)}/read`, {});
}

export function markAllNotificationsRead(): Promise<{ updated: number }> {
  return apiPost<{ updated: number }>("/admin/notifications/read-all", {});
}

export const NOTIFICATIONS_KEY = ["admin", "notifications"] as const;

/**
 * The bell's poll, on the same 30-second cadence as the Bookings list's
 * "new since you opened" count, and only while the tab is visible. The
 * endpoint leaves the session's idle clock alone (`touch: false` on the
 * API), so this poll can't keep an idle console signed in.
 */
export const UNREAD_POLL_MS = 30_000;

export function useUnreadCount() {
  return useQuery({
    queryKey: [...NOTIFICATIONS_KEY, "unread-count"],
    queryFn: () => apiGet<{ count: number }>("/admin/notifications/unread-count"),
    refetchInterval: UNREAD_POLL_MS,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    staleTime: 10_000,
  });
}

/** The bell popover's latest ten, unread first; read only while it is open. */
export function useLatestNotifications(enabled: boolean) {
  return useQuery({
    queryKey: [...NOTIFICATIONS_KEY, "latest"],
    queryFn: () => fetchNotifications({ status: "all", limit: 10 }),
    enabled,
    staleTime: 0,
  });
}

/** Marking read refreshes the count, the popover and the page. */
export function useMarkRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: markNotificationRead,
    onSettled: () => void qc.invalidateQueries({ queryKey: NOTIFICATIONS_KEY }),
  });
}

export function useMarkAllRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: markAllNotificationsRead,
    onSettled: () => void qc.invalidateQueries({ queryKey: NOTIFICATIONS_KEY }),
  });
}
