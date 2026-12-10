import type { IconName } from "@cral/ui/v2";
import type { LiveService } from "../../lib/services.js";
import { sellYourCarHref } from "../../lib/merchant-app.js";

/**
 * The site's menu, in the owner's order (2026-12-10): buying and selling,
 * then hire, then drivers, then towing, garage and parts only while the
 * launch switch has them on (R2). Pure, from the live list `useServices()`
 * gives, so a switched-off service never shows.
 *
 * `menuItems` is the masthead: "Buy and sell", "Hire" (Cars, Trucks and
 * Machinery inside it) and "Drivers", each with its icon. `headerTabs` is
 * the same services one by one, for the footer.
 */

export interface HeaderTab {
  id: string;
  label: string;
  href: string;
  /** The merchant portal: a plain link, not a route here. */
  external?: boolean;
}

const LATER: Array<{ key: LiveService["key"]; id: string }> = [
  { key: "towing", id: "towing" },
  { key: "garage", id: "garage" },
  { key: "parts", id: "parts" },
];

export function headerTabs(live: Pick<LiveService, "key" | "tab" | "href">[]): HeaderTab[] {
  const on = (k: LiveService["key"]) => live.find((s) => s.key === k);
  const tabs: HeaderTab[] = [];
  if (on("selling")) {
    tabs.push({ id: "buy", label: "Buy a car", href: "/buy" }, { id: "sell", label: "Sell your car", href: sellYourCarHref(), external: true });
  }
  if (on("hire")) {
    tabs.push(
      { id: "cars", label: "Cars", href: "/hire?type=cars" },
      { id: "trucks", label: "Trucks", href: "/hire?type=trucks" },
      { id: "machinery", label: "Machinery", href: "/hire?type=machinery" },
    );
  }
  if (on("drivers")) tabs.push({ id: "drivers", label: "Drivers", href: "/drivers" });
  for (const { key, id } of LATER) {
    const s = on(key);
    if (s) tabs.push({ id, label: s.tab, href: s.href });
  }
  return tabs;
}

export interface MenuItem {
  id: string;
  label: string;
  href: string;
  icon: IconName;
  /** Opens a list in place of going straight there. */
  children?: MenuItem[];
}

const LATER_ICON: Record<string, IconName> = { towing: "tow", garage: "wrench", parts: "box" };

export function menuItems(live: Pick<LiveService, "key" | "tab" | "href">[]): MenuItem[] {
  const on = (k: LiveService["key"]) => live.some((s) => s.key === k);
  const items: MenuItem[] = [];
  if (on("selling")) items.push({ id: "buy", label: "Buy and sell", href: "/buy", icon: "tag" });
  if (on("hire")) {
    items.push({
      id: "hire",
      label: "Hire",
      href: "/hire",
      icon: "car",
      children: [
        { id: "cars", label: "Cars", href: "/hire?type=cars", icon: "car" },
        { id: "trucks", label: "Trucks", href: "/hire?type=trucks", icon: "truck" },
        { id: "machinery", label: "Machinery", href: "/hire?type=machinery", icon: "machinery" },
      ],
    });
  }
  if (on("drivers")) items.push({ id: "drivers", label: "Drivers", href: "/drivers", icon: "driver" });
  return [...items, ...launchedItems(live)];
}

/** Towing, garage and parts, those the launch switch has on. */
export function launchedItems(live: Pick<LiveService, "key" | "tab" | "href">[]): MenuItem[] {
  return LATER.flatMap(({ key, id }) => {
    const s = live.find((x) => x.key === key);
    return s ? [{ id, label: s.tab, href: s.href, icon: LATER_ICON[id] ?? "car" }] : [];
  });
}

/** The masthead item the page belongs to: every hire page is "Hire". */
export function activeMenuItem(pathname: string, search: string): string | null {
  if (pathname === "/hire") return "hire";
  const tab = activeHeaderTab(pathname, search);
  return tab === "cars" || tab === "trucks" || tab === "machinery" ? "hire" : tab;
}

const under = (pathname: string, prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`);

/**
 * Which tab the page belongs to, or null (home, help pages, and `/hire`
 * with no type, which lists every kind of vehicle).
 */
export function activeHeaderTab(pathname: string, search: string): string | null {
  if (pathname === "/hire") {
    const type = new URLSearchParams(search).get("type");
    return type === "cars" || type === "trucks" || type === "machinery" ? type : null;
  }
  for (const t of ["cars", "trucks", "machinery", "drivers", "towing", "garage"]) if (under(pathname, `/${t}`)) return t;
  if (under(pathname, "/buy") || under(pathname, "/viewings")) return "buy";
  if (["/parts", "/my-parts", "/cart", "/checkout", "/parts-orders"].some((p) => under(pathname, p))) return "parts";
  return null;
}
