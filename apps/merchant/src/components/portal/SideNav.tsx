import { Fragment, type ReactNode } from "react";
import { NavLink } from "react-router-dom";
import { ChevronsLeft } from "lucide-react";
import { Icon } from "@cral/ui/v2";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { sideRows, type SideRow, type Tab } from "./tab-bar.js";
import type { NavItem } from "./nav-sections.js";

/**
 * The merchant side menu from 900px up (2026-12-24), the admin Portal's
 * `SideNav` in navy #0F1420, the colour that menu had before it went
 * black. 248px wide, or a 64px icon rail with tooltips. Under 900px the
 * bottom tabs take over (`AppNav`). Not from a canvas (none exists): built
 * from the admin Portal.
 *
 *   brand   logo, "Merchant" and the one skewed red rule
 *   main    the same rows as the phone's tabs (`merchantTabs`)
 *   more    everything else under a small "More" label
 *   foot    Settings, the signed-in person, the collapse toggle
 *
 * Counts are things waiting on the merchant, never totals.
 */

const ROW =
  "relative flex h-10 w-full items-center gap-3 rounded-lg px-3 text-[13.5px] font-medium text-[#A9B2C3] no-underline outline-none transition-colors hover:bg-white/[.06] hover:text-white focus-visible:ring-2 focus-visible:ring-[#5B6FE0]";
const ROW_ON = "bg-white/[.09] text-white before:absolute before:bottom-2 before:left-0 before:top-2 before:w-[3px] before:rounded-r before:bg-[#E5383B]";
const TOGGLE = "h-8 w-8 shrink-0 place-items-center rounded-lg text-[#8C97A8] outline-none transition-colors hover:bg-white/[.06] hover:text-white focus-visible:ring-2 focus-visible:ring-[#5B6FE0]";

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return parts.length === 0 ? "?" : (parts[0]![0]! + (parts[1]?.[0] ?? "")).toUpperCase();
}

export function SideNav({
  tabs,
  more,
  active,
  name,
  company,
  rail,
  onToggle,
}: {
  tabs: Tab[];
  more: NavItem[];
  /** The row the page sits under (`activeSide`). */
  active: string | null;
  name: string;
  company: string | null;
  rail: boolean;
  onToggle: () => void;
}): JSX.Element {
  const { main, rest, foot } = sideRows(tabs, more);

  /** In the rail, a row's label becomes its tooltip. */
  const tip = (label: string, node: ReactNode) =>
    rail ? (
      <Tooltip>
        <TooltipTrigger asChild>{node}</TooltipTrigger>
        <TooltipContent side="right">{label}</TooltipContent>
      </Tooltip>
    ) : (
      node
    );

  const row = (r: SideRow) => {
    const on = r.to === active;
    return (
      <Fragment key={r.to}>
        {tip(
          r.label,
          <NavLink to={r.to} end className={cn(ROW, on && ROW_ON, rail && "justify-center px-0")} aria-current={on ? "page" : undefined}>
            <Icon name={r.icon} size={18} />
            <span className={rail ? "sr-only" : "min-w-0 flex-1 truncate"}>{r.label}</span>
            {r.count != null && r.count > 0 && (
              <span
                className={cn(
                  "ml-auto grid h-5 min-w-5 place-items-center rounded-full bg-[#2C46D8] px-1.5 font-mono text-[11px] font-semibold text-white",
                  rail && "absolute -right-0.5 -top-0.5 h-4 min-w-4 px-1 text-[10px]",
                )}
              >
                {r.count > 99 ? "99+" : r.count}
                <span className="sr-only"> waiting</span>
              </span>
            )}
          </NavLink>,
        )}
      </Fragment>
    );
  };

  return (
    <TooltipProvider delayDuration={200}>
      <aside
        className="fixed inset-y-0 left-0 z-50 flex w-[var(--mp-side)] flex-col border-r border-[#1F2637] bg-[#0F1420] font-sans text-[#F2F5F9] transition-[width] duration-200 motion-reduce:transition-none max-[899px]:hidden"
        aria-label="Merchant menu"
      >
        <div className={cn("flex h-16 shrink-0 items-center gap-3 border-b border-[#1F2637] px-4", rail && "justify-center px-0")}>
          {!rail && (
            <NavLink to="/" className="block shrink-0" title="Today">
              <img src="/logo-white.png" alt="Cruz Ride Auto Limited" className="block h-8 w-auto max-w-[140px] object-contain" />
            </NavLink>
          )}
          <span className={cn("flex items-center gap-2 font-display text-[12px] font-semibold uppercase tracking-[.16em] text-white", rail && "text-[10px] tracking-[.1em]")}>
            {rail ? "MP" : "Merchant"}
            <span className="block h-[5px] w-[18px] -skew-x-[14deg] bg-[#E5383B]" aria-hidden="true" />
          </span>
        </div>

        <nav className={cn("flex-1 space-y-0.5 overflow-y-auto px-3 py-3 [scrollbar-width:thin]", rail && "px-2")} aria-label="Main">
          {main.map(row)}
          {rest.length > 0 && (
            <>
              {rail ? (
                <div className="mx-2 my-3 h-px bg-[#1F2637]" aria-hidden="true" />
              ) : (
                <p className="m-0 px-3 pb-1 pt-4 font-mono text-[10.5px] font-semibold uppercase tracking-[.14em] text-[#8C97A8]">More</p>
              )}
              {rest.map(row)}
            </>
          )}
        </nav>

        <div className={cn("shrink-0 space-y-1 border-t border-[#1F2637] p-3", rail && "p-2")}>
          {foot.map(row)}
          <div className={cn("flex items-center gap-3 rounded-lg px-2 py-2", rail && "justify-center px-0")}>
            {tip(
              company ? `${name}, ${company}` : name,
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#2C46D8] font-display text-[11px] font-semibold text-white" aria-hidden="true">
                {initialsOf(name)}
              </span>,
            )}
            {!rail && (
              <>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-semibold text-white">{name}</span>
                  {company && <span className="block truncate text-[11px] text-[#8C97A8]">{company}</span>}
                </span>
                <button type="button" onClick={onToggle} aria-label="Collapse menu" className={cn("grid", TOGGLE)}>
                  <ChevronsLeft className="h-4 w-4" aria-hidden="true" />
                </button>
              </>
            )}
          </div>
          {rail && (
            <button type="button" onClick={onToggle} aria-label="Expand menu" className={cn("mx-auto grid", TOGGLE)}>
              <ChevronsLeft className="h-4 w-4 rotate-180" aria-hidden="true" />
            </button>
          )}
        </div>
      </aside>
    </TooltipProvider>
  );
}
