import type { IconName } from "@cral/ui/v2";
import { BOOKINGS_ACCESS, canOpenOps, type AdminRole, type InboxQueueKey, type OpsAccess, type OpsViewer } from "@cral/types/src/ops-access";

/**
 * The Portal menu (2026-12-17, replaces R6's six folding groups). Pure, so
 * the role scoping is tested.
 *
 *   main    flat rows, one click each: Dashboard, then Review (one row that
 *           opens the review queues, the waiting count on the row itself),
 *           Bookings, Services, Payouts, Merchants, Renters
 *   more    a labelled flat section, still one click: Garage jobs and
 *           parts, Parts orders, My merchants, Comms
 *   pinned  Settings, in the foot
 *
 * Each person sees only what their role and queue open, so each role's
 * first job is the first row after Dashboard: Review for a reviewer,
 * Bookings for support, Payouts for Finance. A sales agent's My merchants
 * (its whole console) moves up into main.
 *
 * Each link carries the role and queue its page's API route requires
 * (`requireAdmin({ role, queue })` in apps/api/src/modules/<x>/routes.ts),
 * checked by `canOpenOps` (`packages/types/src/ops-access.ts`, the table
 * the API's Inbox scopes by too), so a narrow role never sees a link that
 * answers 403. `roles: []` reads as "owner only". Only built pages show.
 */

export type OpsGroupId = "main" | "review" | "more";

export type Access = OpsAccess;

export type OpsMe = OpsViewer;

export interface OpsLink {
  to: string;
  label: string;
  /** What `admin_super` reads instead, where the role's own wording would be wrong for an owner. */
  superLabel?: string;
  icon: IconName;
  /** Match the path exactly, so a parent doesn't light up on its child's page. */
  end?: boolean;
  access: Access;
  built: boolean;
  /** The Inbox queues whose waiting counts sit on this row (`GET /admin/inbox`). */
  counts?: InboxQueueKey[];
}

export interface OpsGroup {
  id: OpsGroupId;
  label: string;
  icon: IconName;
  links: OpsLink[];
}

const ALL: AdminRole[] = ["admin_reviewer", "admin_finance", "admin_support", "admin_sales"];
const OWNER: Access = { roles: [] };

export const DASHBOARD: OpsLink = { to: "/", label: "Dashboard", icon: "home", end: true, access: { roles: ALL }, built: true };

/** Every page in the menu, by section. Order within a section is menu order. */
export const OPS_MENU: OpsGroup[] = [
  {
    id: "main",
    label: "Main",
    icon: "home",
    links: [
      DASHBOARD,
      { to: "/bookings", label: "Bookings", icon: "calendar", access: BOOKINGS_ACCESS, built: true },
      { to: "/services", label: "Services", icon: "tow", access: { roles: ["admin_support", "admin_reviewer"], queue: "services" }, built: true, counts: ["services"] },
      { to: "/payouts", label: "Payouts", icon: "wallet", access: { roles: ["admin_finance"] }, built: true, counts: ["payouts"] },
      { to: "/merchants", label: "Merchants", icon: "users", access: { roles: ["admin_reviewer"], queue: "merchants" }, built: true },
      { to: "/renters", label: "Renters", icon: "driver", access: { roles: ["admin_reviewer"], queue: "renters" }, built: true, counts: ["renters"] },
    ],
  },
  {
    id: "review",
    label: "Review",
    icon: "eye",
    links: [
      { to: "/vehicles", label: "Vehicles", icon: "car", access: { roles: ["admin_reviewer"], queue: "vehicles" }, built: true, counts: ["vehicles"] },
      { to: "/drivers", label: "Drivers", icon: "driver", access: { roles: ["admin_reviewer"], queue: "drivers" }, built: true, counts: ["drivers"] },
      { to: "/outlets", label: "Outlets", icon: "wrench", access: { roles: ["admin_reviewer"], queue: "outlets" }, built: true, counts: ["outlets"] },
      { to: "/sales", label: "Car sales", icon: "tag", access: { roles: ["admin_reviewer"], queue: "sales" }, built: true, counts: ["sales", "sale_reports"] },
      { to: "/parts", label: "Parts", icon: "box", access: { roles: ["admin_reviewer"], queue: "parts" }, built: true, counts: ["parts", "parts_reports"] },
    ],
  },
  {
    id: "more",
    label: "More",
    icon: "more",
    links: [
      { to: "/garage-orders", label: "Garage jobs and parts", icon: "wrench", access: { roles: ["admin_support", "admin_finance"] }, built: true, counts: ["garage_orders"] },
      { to: "/parts-orders", label: "Parts orders", icon: "box", access: { roles: ["admin_support", "admin_finance"] }, built: true, counts: ["parts_orders"] },
      // "Add merchant" is the button inside My merchants (spec 5.3).
      { to: "/my-merchants", label: "My merchants", superLabel: "Agent sign-ups", icon: "spark", end: true, access: { roles: ["admin_sales"] }, built: true, counts: ["my_merchants"] },
      // One row: the page's own tabs hold Templates and Logs.
      { to: "/communications", label: "Comms", icon: "megaphone", access: OWNER, built: true },
      { to: "/disputes", label: "Disputes", icon: "alert", access: { roles: ["admin_support"] }, built: false },
      { to: "/invoicing", label: "Invoicing", icon: "receipt", access: { roles: ["admin_finance"] }, built: false },
    ],
  },
];

export const OPS_PINNED: OpsLink[] = [{ to: "/settings", label: "Settings", icon: "settings", access: OWNER, built: true }];

/** Pages a role keeps in main although they sit under More for everyone else: its whole job. */
const PROMOTED: Partial<Record<AdminRole, string[]>> = { admin_sales: ["/my-merchants"] };

export function canOpen(me: OpsMe, a: Access): boolean {
  return canOpenOps(me, a);
}

/** A main row: a page, or the Review row that opens the review queues. */
export type OpsEntry = { kind: "link"; link: OpsLink } | { kind: "review"; group: OpsGroup };

export interface OpsMenuView {
  main: OpsEntry[];
  more: OpsLink[];
  pinned: OpsLink[];
}

const section = (id: OpsGroupId) => OPS_MENU.find((g) => g.id === id)!;

export function opsMenu(me: OpsMe): OpsMenuView {
  const open = (l: OpsLink) => l.built && canOpen(me, l.access);
  const promoted = new Set(PROMOTED[me.role] ?? []);
  const [dashboard, ...rest] = section("main").links.filter(open);
  const review = section("review").links.filter(open);
  const moreAll = section("more").links.filter(open);
  const main: OpsEntry[] = [];
  if (dashboard) main.push({ kind: "link", link: dashboard });
  for (const l of moreAll) if (promoted.has(l.to)) main.push({ kind: "link", link: l });
  if (review.length > 0) main.push({ kind: "review", group: { ...section("review"), links: review } });
  for (const l of rest) main.push({ kind: "link", link: l });
  return { main, more: moreAll.filter((l) => !promoted.has(l.to)), pinned: OPS_PINNED.filter(open) };
}

/** Every link this person can open, in menu order (main, the review queues, more, pinned). */
export function openLinks(me: OpsMe): OpsLink[] {
  const { main, more, pinned } = opsMenu(me);
  return [...main.flatMap((e) => (e.kind === "link" ? [e.link] : e.group.links)), ...more, ...pinned];
}

/** A row's waiting count: the sum of its queues' counts. */
export function rowCount(l: Pick<OpsLink, "counts">, counts: Partial<Record<InboxQueueKey, number>>): number {
  return (l.counts ?? []).reduce((n, k) => n + (counts[k] ?? 0), 0);
}

/**
 * Where the Review row goes: the first queue (menu order) with something
 * waiting, else the first queue. One click lands on work, not on a list of
 * lists.
 */
export function reviewTarget(links: OpsLink[], counts: Partial<Record<InboxQueueKey, number>>): string | null {
  return (links.find((l) => rowCount(l, counts) > 0) ?? links[0])?.to ?? null;
}

/** Where `/` lands: the Dashboard, for every role (2026-12-17). */
export function firstPage(): string {
  return DASHBOARD.to;
}

/** The paths a sales agent may stay on; any other URL sends them to My merchants. */
export const AGENT_PATHS = ["/my-merchants", "/notifications", "/profile"];

export function agentMayStay(pathname: string): boolean {
  if (pathname === "/") return true;
  return AGENT_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/**
 * Whether Ctrl-K is offered at all: some search kind is open to this
 * person (mirrors SEARCH_ACCESS in apps/api/src/modules/admin-search).
 */
export const SEARCH_KINDS: Access[] = [
  BOOKINGS_ACCESS,
  { roles: ["admin_reviewer"], queue: "vehicles" },
  { roles: ["admin_reviewer"], queue: "sales" },
  { roles: ["admin_reviewer"], queue: "merchants" },
  { roles: ["admin_reviewer"], queue: "renters" },
];

export function canSearch(me: OpsMe): boolean {
  return SEARCH_KINDS.some((a) => canOpen(me, a));
}
