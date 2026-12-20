/**
 * Ops access: which admin role and queue may open which console page, and
 * the Inbox queues (Phase 7 O1). One table for the API (`GET /admin/inbox`
 * filters on it before counting anything) and the admin app (labels,
 * routes, the menu's own check).
 *
 * Zod-free on purpose: the admin app imports this file directly
 * (`@cral/types/src/ops-access`), not the barrel, so zod stays out of its
 * bundle.
 *
 * Each `access` mirrors the `requireAdmin({ role, queue })` guard on the
 * page's own API route, so a narrow role never sees a queue whose page
 * would answer 403. `admin_super` opens everything.
 */

/**
 * `admin_sales` ("Sales agent", 2026-11-18) adds merchants and tracks the
 * ones it brought in. It reaches nothing else.
 */
export type AdminRole = "admin_reviewer" | "admin_finance" | "admin_support" | "admin_sales" | "admin_super";

/** What a page needs: one of `roles` (empty means owner only) and, when set, an assigned `queue`. */
export interface OpsAccess {
  roles: AdminRole[];
  queue?: string;
}

/** The signed-in admin, named as `GET /admin/me` and `admin_users` name it. */
export interface OpsViewer {
  role: AdminRole;
  assigned_queues: readonly string[];
}

export function canOpenOps(me: OpsViewer, a: OpsAccess): boolean {
  if (me.role === "admin_super") return true;
  if (!a.roles.includes(me.role)) return false;
  return a.queue === undefined || me.assigned_queues.includes(a.queue);
}

export const INBOX_QUEUE_KEYS = [
  "vehicles",
  "drivers",
  "outlets",
  "sales",
  "sale_reports",
  "parts",
  "parts_reports",
  "renters",
  "services",
  "garage_orders",
  "parts_orders",
  "payouts",
  "merchants",
  "my_merchants",
] as const;
export type InboxQueueKey = (typeof INBOX_QUEUE_KEYS)[number];

export type InboxGroup = "review" | "orders" | "money" | "people";

export interface InboxQueueDef {
  key: InboxQueueKey;
  group: InboxGroup;
  label: string;
  /** What `admin_super` reads instead, where the role's own wording would be wrong for an owner. */
  superLabel?: string;
  /**
   * The console page the row opens: its menu link's path (or a sub-page of
   * it, sharing the link's access), plus the waiting filter where the page
   * reads one.
   */
  to: string;
  access: OpsAccess;
}

/** In menu order. The waiting rule for each key lives in its own API module. */
export const INBOX_QUEUES: readonly InboxQueueDef[] = [
  { key: "vehicles", group: "review", label: "Vehicles to review", to: "/vehicles", access: { roles: ["admin_reviewer"], queue: "vehicles" } },
  { key: "drivers", group: "review", label: "Drivers to review", to: "/drivers", access: { roles: ["admin_reviewer"], queue: "drivers" } },
  { key: "outlets", group: "review", label: "Outlets to review", to: "/outlets", access: { roles: ["admin_reviewer"], queue: "outlets" } },
  { key: "sales", group: "review", label: "Cars for sale to review", to: "/sales", access: { roles: ["admin_reviewer"], queue: "sales" } },
  {
    key: "sale_reports",
    group: "review",
    label: "Car sale reports to handle",
    to: "/sales/reports",
    access: { roles: ["admin_reviewer"], queue: "sales" },
  },
  { key: "parts", group: "review", label: "Parts to review", to: "/parts", access: { roles: ["admin_reviewer"], queue: "parts" } },
  { key: "parts_reports", group: "review", label: "Parts reports to handle", to: "/parts/reports", access: { roles: ["admin_reviewer"], queue: "parts" } },
  { key: "renters", group: "review", label: "Renters to review", to: "/renters?filter=pending", access: { roles: ["admin_reviewer"], queue: "renters" } },
  {
    key: "services",
    group: "orders",
    label: "Service requests to handle",
    to: "/services",
    access: { roles: ["admin_support", "admin_reviewer"], queue: "services" },
  },
  { key: "garage_orders", group: "orders", label: "Garage jobs with a problem", to: "/garage-orders", access: { roles: ["admin_support", "admin_finance"] } },
  { key: "parts_orders", group: "orders", label: "Parts orders with a problem", to: "/parts-orders", access: { roles: ["admin_support", "admin_finance"] } },
  { key: "payouts", group: "money", label: "Payouts to send", to: "/payouts", access: { roles: ["admin_finance"] } },
  { key: "merchants", group: "people", label: "Merchants with something waiting", to: "/merchants", access: { roles: ["admin_reviewer"], queue: "merchants" } },
  {
    key: "my_merchants",
    group: "people",
    label: "My merchants still onboarding",
    superLabel: "Agent sign-ups still onboarding",
    to: "/my-merchants",
    access: { roles: ["admin_sales"] },
  },
];

/** The queues this admin may see, in menu order. The API counts only these. */
export function inboxQueuesFor(me: OpsViewer): InboxQueueDef[] {
  return INBOX_QUEUES.filter((q) => canOpenOps(me, q.access));
}

/**
 * Whether a queue's count adds to the Inbox total. `merchants` never does:
 * its waiting work is the same vehicles and drivers already counted. For
 * the owner, agent sign-ups still onboarding are the agents' work, not
 * theirs.
 */
export function countsTowardInboxTotal(me: OpsViewer, key: InboxQueueKey): boolean {
  if (key === "merchants") return false;
  if (key === "my_merchants" && me.role === "admin_super") return false;
  return true;
}

/**
 * The Bookings pages (`requireAdmin({ role: "admin_support", queue: "bookings" })`
 * in apps/api/src/modules/admin-bookings/routes.ts). Bookings has no Inbox
 * queue (nothing "waits" there), so its access lives here on its own.
 */
export const BOOKINGS_ACCESS: OpsAccess = { roles: ["admin_support"], queue: "bookings" };

/** The access of an Inbox queue's page, by key. */
export function queueAccess(key: InboxQueueKey): OpsAccess {
  return INBOX_QUEUES.find((q) => q.key === key)!.access;
}

/**
 * Staff notifications (the Portal bell, 2026-12-17). Each kind goes only
 * to admins who can open the page it links to: the same access as that
 * page's API route, so a notification never points at a 403.
 */
export const ADMIN_NOTIFICATION_KINDS = [
  "booking_requested",
  "booking_cancelled",
  "booking_flagged",
  "pickup_overdue",
  "return_overdue",
  "renter_document",
  "merchant_submitted",
  "service_requested",
  "payout_run_cut",
  "payout_failed",
] as const;
export type AdminNotificationKind = (typeof ADMIN_NOTIFICATION_KINDS)[number];

export const ADMIN_NOTIFICATION_ACCESS: Record<AdminNotificationKind, OpsAccess> = {
  booking_requested: BOOKINGS_ACCESS,
  booking_cancelled: BOOKINGS_ACCESS,
  booking_flagged: BOOKINGS_ACCESS,
  pickup_overdue: BOOKINGS_ACCESS,
  return_overdue: BOOKINGS_ACCESS,
  renter_document: queueAccess("renters"),
  merchant_submitted: queueAccess("merchants"),
  service_requested: queueAccess("services"),
  payout_run_cut: queueAccess("payouts"),
  payout_failed: queueAccess("payouts"),
};
