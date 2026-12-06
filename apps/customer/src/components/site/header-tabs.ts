import type { LiveService } from "../../lib/services.js";
import { sellYourCarHref } from "../../lib/merchant-app.js";

/**
 * The masthead's service tabs (Phase 7 R6, spec 5.1): Cars, Trucks,
 * Machinery, Drivers, Buy a car, Sell your car, then towing, garage and
 * parts only while the launch switch has them on (R2). Pure, from the
 * live list `useServices()` gives, so a switched-off service never shows.
 * Text only: up to nine tabs share one row with the logo from 960px.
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
  if (on("hire")) {
    tabs.push(
      { id: "cars", label: "Cars", href: "/hire?type=cars" },
      { id: "trucks", label: "Trucks", href: "/hire?type=trucks" },
      { id: "machinery", label: "Machinery", href: "/hire?type=machinery" },
    );
  }
  if (on("drivers")) tabs.push({ id: "drivers", label: "Drivers", href: "/drivers" });
  if (on("selling")) {
    tabs.push({ id: "buy", label: "Buy a car", href: "/buy" }, { id: "sell", label: "Sell your car", href: sellYourCarHref(), external: true });
  }
  for (const { key, id } of LATER) {
    const s = on(key);
    if (s) tabs.push({ id, label: s.tab, href: s.href });
  }
  return tabs;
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
