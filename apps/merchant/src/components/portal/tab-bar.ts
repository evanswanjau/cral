import type { IconName } from "@cral/ui/v2";
import { FLEET_WORDS, fleetKind, isDriverOnly, navSections, type NavCounts, type NavItem, type NavKey, type OfferingInput } from "./nav-sections.js";

/**
 * The merchant app's bottom tabs (phone) and slim rail (desktop), Phase 7
 * R6, spec 5.2: Today, the merchant's top two offerings' screens, Payouts
 * (Fees for a seller), More. Pure, from the same facts `navSections` uses.
 *
 * The order is the sign-up order of the offerings (`OFFER_ORDER` in
 * lib/onboarding-offer.ts, cars/trucks/machinery folded into "fleet"),
 * never a count, so tabs don't move as numbers arrive or change. They
 * change only when the merchant adds an offering that sorts earlier.
 */

export type Offering = "fleet" | "drivers" | "garage" | "parts" | "selling";

export const OFFERING_ORDER: Offering[] = ["fleet", "drivers", "garage", "parts", "selling"];

export interface TabInput extends OfferingInput {
  /** Has a garage (not only a parts shop), or picked garage services while launched. Falls back to "premises without a parts shop". */
  showGarage?: boolean;
}

export interface TabCounts extends NavCounts {
  /** Booking requests waiting for this merchant's answer (`counts.requests`). */
  bookingRequestCount?: number;
}

export interface Tab {
  id: string;
  label: string;
  /** Absent only on More, which opens a sheet. */
  to?: string;
  icon: IconName;
  /** Things waiting on the merchant; never a total. */
  badge?: number;
}

export function offerings(input: TabInput): Offering[] {
  const driverOnly = isDriverOnly(input);
  const garageOnly = input.garageOnly && input.vehicleCount === 0;
  const sellsOnly = input.sellsOnly && input.vehicleCount === 0;
  const has: Record<Offering, boolean> = {
    // navSections' default branch is the fleet.
    fleet: input.vehicleCount > 0 || (!driverOnly && !garageOnly && !sellsOnly),
    drivers: driverOnly,
    garage: input.showGarage ?? (input.showPremises && !input.showProducts),
    parts: Boolean(input.showProducts),
    selling: input.showSales,
  };
  return OFFERING_ORDER.filter((o) => has[o]);
}

const waiting = (n: number | undefined): { badge?: number } => (n && n > 0 ? { badge: n } : {});

function candidates(o: Offering, input: TabInput, c: TabCounts): Tab[] {
  switch (o) {
    case "fleet":
      return [
        { id: "bookings", label: "Bookings", to: "/bookings", icon: "calendar", ...waiting(c.bookingRequestCount) },
        { id: "vehicles", label: FLEET_WORDS[fleetKind(input)].label, to: "/vehicles", icon: "car" },
      ];
    case "drivers":
      return [
        { id: "bookings", label: "Jobs", to: "/bookings", icon: "calendar", ...waiting(c.bookingRequestCount) },
        { id: "drivers", label: "Profile", to: "/drivers", icon: "driver", ...waiting(c.driverActionCount) },
      ];
    case "garage":
      return [
        { id: "quotes", label: "Quotes", to: "/garage/requests", icon: "doc", ...waiting(c.quoteRequestCount) },
        { id: "garage-jobs", label: "Jobs", to: "/garage/orders", icon: "wrench", ...waiting(c.garageJobCount) },
      ];
    case "parts":
      return [
        { id: "parts-orders", label: "Orders", to: "/parts-orders", icon: "box", ...waiting(c.partsOrderCount) },
        { id: "products", label: "Products", to: "/products", icon: "tag", ...waiting(c.productActionCount) },
      ];
    case "selling":
      return [{ id: "sales", label: "For sale", to: "/sales", icon: "key", ...waiting(c.saleActionCount) }];
  }
}

export function merchantTabs(input: TabInput, counts: TabCounts): { tabs: Tab[]; more: NavItem[] } {
  const offered = offerings(input);
  const seen = new Set<string>();
  const top: Tab[] = [];
  for (const o of offered) {
    for (const t of candidates(o, input, counts)) {
      if (top.length < 2 && t.to && !seen.has(t.to)) {
        seen.add(t.to);
        top.push(t);
      }
    }
  }
  const sellerOnly = offered.length === 1 && offered[0] === "selling";
  const money: Tab = sellerOnly
    ? { id: "fees", label: "Fees", to: "/sales/fees", icon: "receipt" }
    : { id: "payouts", label: "Payouts", to: "/payouts", icon: "wallet" };
  const tabs: Tab[] = [{ id: "today", label: "Today", to: "/", icon: "home" }, ...top, money, { id: "more", label: "More", icon: "more" }];

  return { tabs, more: moreItems(input, counts, tabs) };
}

/**
 * Everything not on a tab, for the More sheet. Badges here are waiting
 * counts only: the vehicle total and the all-bookings total navSections
 * carries are not things to act on. A seller's Fees tab replaces Payouts;
 * Payouts stays reachable here.
 */
export function moreItems(input: TabInput, counts: TabCounts, tabs: Tab[]): NavItem[] {
  const covered = new Set(tabs.map((t) => t.to).filter(Boolean));
  return navSections(input, counts)
    .filter((i) => i.key !== "dashboard" && !covered.has(i.to))
    .map((i): NavItem => {
      if (i.key === "vehicles") return { key: i.key, to: i.to, label: i.label };
      if (i.key === "bookings") return { key: i.key, to: i.to, label: i.label, ...(counts.bookingRequestCount ? { count: counts.bookingRequestCount } : {}) };
      return i;
    });
}

/** The tab whose path the page sits under (longest match; `/` only exactly), else More. */
export function activeTab(pathname: string, tabs: Tab[]): string {
  let best: Tab | null = null;
  for (const t of tabs) {
    if (!t.to) continue;
    const hit = t.to === "/" ? pathname === "/" : pathname === t.to || pathname.startsWith(`${t.to}/`);
    if (hit && (!best || t.to.length > best.to!.length)) best = t;
  }
  return best ? best.id : "more";
}

/**
 * Until the offering queries land, every count reads 0 and a seller or a
 * garage with vehicles would flash the fleet tabs first. The shell shows
 * only these two until `useOffering().ready`.
 */
export const LOADING_TABS: Tab[] = [
  { id: "today", label: "Today", to: "/", icon: "home" },
  { id: "more", label: "More", icon: "more" },
];

/** What waits under More, summed, so moving an item there never hides its count. */
export function moreBadge(more: NavItem[]): number {
  return more.reduce((n, m) => n + (m.count ?? 0), 0);
}

/** One row of the side menu (`SideNav`, 900px and up). */
export interface SideRow {
  to: string;
  label: string;
  icon: IconName;
  count?: number;
}

const SIDE_ICON: Record<NavKey, IconName> = {
  dashboard: "home",
  vehicles: "car",
  drivers: "driver",
  premises: "pin",
  products: "tag",
  "parts-orders": "box",
  quotes: "doc",
  "garage-jobs": "wrench",
  sales: "key",
  bookings: "calendar",
  payouts: "wallet",
  notifications: "bell",
  settings: "settings",
};

/**
 * The side menu's rows from the same tabs and More items the phone draws,
 * so the two never disagree: the tabs first, the rest under "More", and
 * Settings at the foot.
 */
export function sideRows(tabs: Tab[], more: NavItem[]): { main: SideRow[]; rest: SideRow[]; foot: SideRow[] } {
  const main = tabs.flatMap((t): SideRow[] => (t.to ? [{ to: t.to, label: t.label, icon: t.icon, ...(t.badge ? { count: t.badge } : {}) }] : []));
  const items = more.map((m) => ({ key: m.key, row: { to: m.to, label: m.label, icon: SIDE_ICON[m.key], ...(m.count ? { count: m.count } : {}) } satisfies SideRow }));
  return { main, rest: items.filter((i) => i.key !== "settings").map((i) => i.row), foot: items.filter((i) => i.key === "settings").map((i) => i.row) };
}

/** The menu path the page sits under: the longest match, `/` only exactly. */
export function activeSide(pathname: string, paths: string[]): string | null {
  const hits = paths.filter((p) => (p === "/" ? pathname === "/" : pathname === p || pathname.startsWith(`${p}/`)));
  return hits.sort((a, b) => b.length - a.length)[0] ?? null;
}
