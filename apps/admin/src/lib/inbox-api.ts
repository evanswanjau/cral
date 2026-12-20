import { useQuery } from "@tanstack/react-query";
import { apiGet } from "./api.js";
import type { InboxResponse } from "./needs-view.js";

/** `openapi/admin-inbox.yaml` (Phase 7 O1). */
export function fetchInbox(): Promise<InboxResponse> {
  return apiGet<InboxResponse>("/admin/inbox");
}

export const INBOX_QUERY_KEY = ["admin", "inbox"] as const;

/**
 * One query for the Dashboard's "Needs you" strip and the menu's counts
 * (the Inbox page it was named for gave way to the Dashboard, 2026-12-17;
 * the key keeps its name because queue pages refresh it after a decision).
 * No polling: every
 * call bumps the admin session's idle clock, so a poll would keep an idle
 * console signed in. It refreshes when the window regains focus and, once
 * 30 s old, on the next page change (`SideNav`). The Dashboard itself
 * always refetches when it opens (`refetchOnMount: "always"`), so a count
 * is fresh after a decision made on a queue page. The decision mutations
 * have no shared invalidation helper to hook, so they don't invalidate it,
 * except on the three pages where the work is done in the list itself with
 * no page change (car sale reports, disputed sales, parts reports; O2e).
 */
export function useInbox(opts: { refetchOnMount?: boolean | "always" } = {}) {
  return useQuery({
    queryKey: INBOX_QUERY_KEY,
    queryFn: fetchInbox,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
    ...opts,
  });
}
