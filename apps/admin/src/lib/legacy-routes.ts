/**
 * Old console paths that still resolve, for bookmarks: the Dashboard was
 * replaced by the Inbox (Phase 7 O1), and Team moved into Settings.
 * Pure, so the redirects are tested.
 */
export const LEGACY_REDIRECTS: ReadonlyArray<{ path: string; to: string }> = [
  { path: "dashboard", to: "/inbox" },
  { path: "team", to: "/settings?tab=team" },
];
