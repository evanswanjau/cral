import type { IconName } from "@cral/ui/v2";
import { canOpenOps, type AdminRole, type OpsAccess, type OpsViewer } from "@cral/types/src/ops-access";

/**
 * The Ops console menu (Phase 7 R6, spec 5.3): six groups and a pinned
 * Settings. Pure, so the role scoping is tested (redesign Review focus 5).
 *
 * Each link carries the role and queue its page's API route requires
 * (`requireAdmin({ role, queue })` in apps/api/src/modules/<x>/routes.ts),
 * so a narrow role never sees a link that answers 403. `roles: []` reads
 * as "owner only": `admin_super` passes every check.
 *
 * The role and queue check itself is `canOpenOps` in
 * `packages/types/src/ops-access.ts`, the table the API's Inbox scopes by
 * too (Phase 7 O1). Only built pages show; Disputes and Invoicing later.
 */

export type OpsGroupId = "inbox" | "review" | "orders" | "money" | "people" | "comms";

export type Access = OpsAccess;

export type OpsMe = OpsViewer;

export interface OpsLink {
  to: string;
  label: string;
  /** What `admin_super` reads instead, where the role's own wording would be wrong for an owner. */
  superLabel?: string;
  /** Match the path exactly, so a parent doesn't light up on its child's page. */
  end?: boolean;
  access: Access;
  built: boolean;
}

export interface OpsGroup {
  id: OpsGroupId;
  label: string;
  icon: IconName;
  links: OpsLink[];
}

const ALL: AdminRole[] = ["admin_reviewer", "admin_finance", "admin_support", "admin_sales"];
const OWNER: Access = { roles: [] };

export const OPS_MENU: OpsGroup[] = [
  {
    id: "inbox",
    label: "Inbox",
    icon: "inbox",
    links: [{ to: "/inbox", label: "Inbox", access: { roles: ALL }, built: true }],
  },
  {
    id: "review",
    label: "Review",
    icon: "eye",
    links: [
      { to: "/vehicles", label: "Vehicles", access: { roles: ["admin_reviewer"], queue: "vehicles" }, built: true },
      { to: "/drivers", label: "Drivers", access: { roles: ["admin_reviewer"], queue: "drivers" }, built: true },
      { to: "/outlets", label: "Outlets", access: { roles: ["admin_reviewer"], queue: "outlets" }, built: true },
      { to: "/sales", label: "Car sales", access: { roles: ["admin_reviewer"], queue: "sales" }, built: true },
      { to: "/parts", label: "Parts", access: { roles: ["admin_reviewer"], queue: "parts" }, built: true },
      { to: "/renters", label: "Renters", access: { roles: ["admin_reviewer"], queue: "renters" }, built: true },
    ],
  },
  {
    id: "orders",
    label: "Orders",
    icon: "receipt",
    links: [
      { to: "/bookings", label: "Bookings", access: { roles: ["admin_support"], queue: "bookings" }, built: true },
      { to: "/services", label: "Services", access: { roles: ["admin_support", "admin_reviewer"], queue: "services" }, built: true },
      { to: "/garage-orders", label: "Garage jobs and parts", access: { roles: ["admin_support", "admin_finance"] }, built: true },
      { to: "/parts-orders", label: "Parts orders", access: { roles: ["admin_support", "admin_finance"] }, built: true },
      { to: "/disputes", label: "Disputes", access: { roles: ["admin_support"] }, built: false },
    ],
  },
  {
    id: "money",
    label: "Money",
    icon: "wallet",
    links: [
      { to: "/payouts", label: "Payouts", access: { roles: ["admin_finance"] }, built: true },
      { to: "/invoicing", label: "Invoicing", access: { roles: ["admin_finance"] }, built: false },
    ],
  },
  {
    id: "people",
    label: "People",
    icon: "users",
    links: [
      { to: "/merchants", label: "Merchants", access: { roles: ["admin_reviewer"], queue: "merchants" }, built: true },
      // "Add merchant" is the button inside My merchants (spec 5.3).
      { to: "/my-merchants", label: "My merchants", superLabel: "Agent sign-ups", end: true, access: { roles: ["admin_sales"] }, built: true },
    ],
  },
  {
    id: "comms",
    label: "Comms",
    icon: "megaphone",
    links: [
      { to: "/communications", label: "Bulk email and SMS", end: true, access: OWNER, built: true },
      { to: "/communications/templates", label: "Templates", access: OWNER, built: true },
      { to: "/communications/logs", label: "Logs", access: OWNER, built: true },
    ],
  },
];

export const OPS_PINNED: OpsLink[] = [{ to: "/settings", label: "Settings", access: OWNER, built: true }];

export function canOpen(me: OpsMe, a: Access): boolean {
  return canOpenOps(me, a);
}

export function opsMenu(me: OpsMe): { groups: OpsGroup[]; pinned: OpsLink[] } {
  const open = (l: OpsLink) => l.built && canOpen(me, l.access);
  const groups = OPS_MENU.map((g) => ({ ...g, links: g.links.filter(open) })).filter((g) => g.links.length > 0);
  return { groups, pinned: OPS_PINNED.filter(open) };
}

/** The first page this person can open, or null. Inbox is first and open to every role (O1). */
export function firstLink(me: OpsMe): string | null {
  const { groups, pinned } = opsMenu(me);
  return groups[0]?.links[0]?.to ?? pinned[0]?.to ?? null;
}

/**
 * Where `/` lands. A sales agent keeps landing on My merchants (their
 * whole console; Inbox is one click away); everyone else on the first
 * page they can open, which is the Inbox.
 */
export function landingFor(me: OpsMe): string | null {
  if (me.role === "admin_sales") return "/my-merchants";
  return firstLink(me);
}

/** The paths a sales agent may stay on; any other URL sends them to My merchants. */
export const AGENT_PATHS = ["/my-merchants", "/inbox", "/profile"];

export function agentMayStay(pathname: string): boolean {
  return AGENT_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/**
 * Whether Ctrl-K is offered at all: some search kind is open to this
 * person (mirrors SEARCH_ACCESS in apps/api/src/modules/admin-search).
 */
export const SEARCH_KINDS: Access[] = [
  { roles: ["admin_support"], queue: "bookings" },
  { roles: ["admin_reviewer"], queue: "vehicles" },
  { roles: ["admin_reviewer"], queue: "sales" },
  { roles: ["admin_reviewer"], queue: "merchants" },
  { roles: ["admin_reviewer"], queue: "renters" },
];

export function canSearch(me: OpsMe): boolean {
  return SEARCH_KINDS.some((a) => canOpen(me, a));
}
