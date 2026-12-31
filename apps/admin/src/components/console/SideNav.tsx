import { Fragment, useEffect, useState, type ReactNode } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronsLeft, Search, Settings, X } from "lucide-react";
import { Icon } from "@cral/ui/v2";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { INBOX_QUERY_KEY, useInbox } from "../../lib/inbox-api.js";
import { navCounts } from "../../lib/needs-view.js";
import { ROLE_LABEL } from "./styles.js";
import { opsMenu, reviewTarget, rowCount, type OpsGroup, type OpsLink, type OpsMe } from "./ops-menu.js";

/**
 * The Portal's side menu (2026-12-14, flattened 2026-12-17; shadcn/ui on
 * Tailwind): black #0A0A0B (the merchant portal has the navy), 248px wide, or a 64px icon rail with tooltips;
 * a drawer under 900px. Not from a canvas (none exists for this frame).
 *
 *   brand     logo, the "Portal" wordmark with the one skewed red rule,
 *             a DEV chip outside production
 *   search    one button that opens Ctrl-K (only for a role with results)
 *   main      flat rows, one click each (`ops-menu.ts`): Dashboard, Review,
 *             Bookings, Services, Payouts, Merchants, Renters. The open page
 *             is white on a raised tint with a 3px red marker. Counts are
 *             mono pills; the Dashboard's total is the one red one.
 *   review    one row with the review queues' total; a click goes to the
 *             first queue with work waiting and unfolds the queues under
 *             it on a hairline (the chevron folds them without moving)
 *   more      a small "More" label over flat rows: Garage jobs and parts,
 *             Parts orders, My merchants, Comms
 *   foot      Settings (owner), the signed-in person, and the collapse
 *             toggle
 *
 * Each person sees only what their role and queues can open.
 */

const isActive = (pathname: string, l: OpsLink) => (l.end ? pathname === l.to : pathname === l.to || pathname.startsWith(`${l.to}/`));

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

const ROW = "group/row relative flex h-10 w-full items-center gap-3 rounded-lg max-[899px]:h-11 px-3 text-[13.5px] font-medium text-[#B4B4BB] outline-none transition-colors hover:bg-white/[.06] hover:text-white focus-visible:ring-2 focus-visible:ring-[#5B6FE0]";
const ROW_ON = "bg-white/[.09] text-white before:absolute before:bottom-2 before:left-0 before:top-2 before:w-[3px] before:rounded-r before:bg-[#E5383B]";

export function SideNav({
  me,
  collapsed,
  onToggleCollapsed,
  drawerOpen,
  onCloseDrawer,
  onSearch,
}: {
  me: OpsMe & { full_name: string; email: string };
  collapsed: boolean;
  onToggleCollapsed: () => void;
  drawerOpen: boolean;
  onCloseDrawer: () => void;
  /** Opens Ctrl-K search; absent for a role no search result can open. */
  onSearch?: (() => void) | undefined;
}): JSX.Element {
  const { pathname } = useLocation();
  const { main, more, pinned } = opsMenu(me);
  // The review queues unfold while one of them is open; the chevron folds
  // them by hand. A page reached another way (search, a link) resets it.
  const [reviewOverride, setReviewOverride] = useState<boolean | null>(null);
  useEffect(() => setReviewOverride(null), [pathname]);
  // Every count comes from `GET /admin/inbox`, which counts only what this
  // person can open. Refreshed on a page change once 30 s old (no polling,
  // see lib/inbox-api.ts).
  const queryClient = useQueryClient();
  const { data: inbox } = useInbox();
  useEffect(() => {
    void queryClient.refetchQueries({ queryKey: INBOX_QUERY_KEY, stale: true }, { cancelRefetch: false });
  }, [pathname, queryClient]);
  const counts = navCounts(inbox);
  const rail = collapsed;
  const dev = import.meta.env.MODE !== "production";

  const count = (n: number, red = false) =>
    n > 0 ? (
      <span
        className={cn("ml-auto grid h-5 min-w-5 place-items-center rounded-full px-1.5 font-mono text-[11px] font-semibold text-white", red ? "bg-[#D81E32]" : "bg-[#2C46D8]", rail && "absolute -right-0.5 -top-0.5 h-4 min-w-4 px-1 text-[10px]")}
        aria-label={`${n} waiting`}
      >
        {n}
      </span>
    ) : null;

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

  const labelOf = (l: OpsLink) => (me.role === "admin_super" && l.superLabel ? l.superLabel : l.label);

  /** A top-level row: icon, label, count; in the rail the label is its tooltip. */
  const row = (l: OpsLink) => {
    const label = labelOf(l);
    const n = l.to === "/" ? counts.total : rowCount(l, counts.byKey);
    return (
      <Fragment key={l.to}>
        {tip(
          label,
          <NavLink to={l.to} end={l.end ?? false} className={({ isActive: on }) => cn(ROW, on && ROW_ON, rail && "min-[900px]:justify-center min-[900px]:px-0")}>
            <Icon name={l.icon} size={18} />
            <span className={cn("min-w-0 flex-1 truncate", rail && "min-[900px]:hidden")}>{label}</span>
            {count(n, l.to === "/")}
          </NavLink>,
        )}
      </Fragment>
    );
  };

  /** A review queue under the Review row. */
  const kid = (l: OpsLink) => (
    <NavLink
      key={l.to}
      to={l.to}
      end={l.end ?? false}
      className={({ isActive: on }) =>
        cn(
          "relative flex h-9 items-center gap-2 rounded-lg max-[899px]:h-11 py-0 pl-3 pr-2 text-[13px] font-medium text-[#9A9AA2] outline-none transition-colors hover:text-white focus-visible:ring-2 focus-visible:ring-[#5B6FE0]",
          on && "text-white before:absolute before:-left-[13px] before:bottom-2 before:top-2 before:w-[2px] before:rounded before:bg-[#E5383B]",
        )
      }
    >
      <span className="min-w-0 flex-1 truncate">{labelOf(l)}</span>
      {count(rowCount(l, counts.byKey))}
    </NavLink>
  );

  /** The Review row: one click to the first queue with work waiting; the queues unfold under it. */
  const review = (g: OpsGroup) => {
    const childActive = g.links.some((l) => isActive(pathname, l));
    const total = g.links.reduce((n, l) => n + rowCount(l, counts.byKey), 0);
    const to = reviewTarget(g.links, counts.byKey) ?? g.links[0]!.to;
    const isOpen = reviewOverride ?? childActive;
    const head = tip(
      `${g.label}${total > 0 ? `, ${total} waiting` : ""}`,
      <NavLink to={to} className={cn(ROW, childActive && ROW_ON, rail && "min-[900px]:justify-center min-[900px]:px-0", !rail && "pr-9 max-[899px]:pr-12")}>
        <Icon name={g.icon} size={18} />
        <span className={cn("min-w-0 flex-1 truncate", rail && "min-[900px]:hidden")}>{g.label}</span>
        {count(total)}
      </NavLink>,
    );
    if (rail) return <div key={g.id}>{head}</div>;
    return (
      <Collapsible key={g.id} open={isOpen} onOpenChange={(o) => setReviewOverride(o)}>
        <div className="relative">
          {head}
          <CollapsibleTrigger
            className="absolute right-1 top-1 grid h-8 w-8 place-items-center rounded-md max-[899px]:right-0 max-[899px]:top-0 max-[899px]:h-11 max-[899px]:w-11 text-[#8A8A92] outline-none hover:bg-white/[.06] hover:text-white focus-visible:ring-2 focus-visible:ring-[#5B6FE0]"
            aria-label={isOpen ? "Hide the review queues" : "Show the review queues"}
          >
            <ChevronDown className={cn("h-4 w-4 transition-transform", isOpen && "rotate-180")} />
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent className="data-[state=closed]:animate-out data-[state=open]:animate-in data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0">
          <div className="my-1 ml-[21px] space-y-px border-l border-[#2E2E33] pl-3">{g.links.map(kid)}</div>
        </CollapsibleContent>
      </Collapsible>
    );
  };

  return (
    <TooltipProvider delayDuration={200}>
      {drawerOpen && <div className="fixed inset-0 z-[45] bg-[#0A0A0B]/50 min-[900px]:hidden" onClick={onCloseDrawer} aria-hidden="true" />}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-[var(--pt-side)] flex-col border-r border-[#1F1F22] bg-[#0A0A0B] font-sans text-[#F5F5F6] transition-[width,transform] duration-200 motion-reduce:transition-none",
          "max-[899px]:w-[280px] max-[899px]:max-w-[86vw] max-[899px]:-translate-x-full",
          drawerOpen && "max-[899px]:translate-x-0 max-[899px]:shadow-[0_18px_44px_-14px_rgba(11,15,26,.6)]",
        )}
        aria-label="Portal menu"
      >
        {/* Brand */}
        <div className={cn("flex h-16 shrink-0 items-center gap-3 border-b border-[#1F1F22] px-4", rail && "justify-center px-0 max-[899px]:justify-start max-[899px]:px-4")}>
          <NavLink to="/" className={cn("block shrink-0 max-[899px]:py-1.5", rail && "max-[899px]:block min-[900px]:hidden")} title="Portal home">
            <img src="/logo-white.png" alt="Cruz Ride Auto Limited" className="block h-8 w-auto max-w-[140px] object-contain" />
          </NavLink>
          <span className={cn("flex items-center gap-2 font-display text-[12px] font-semibold uppercase tracking-[.16em] text-white", rail && "min-[900px]:text-[10px] min-[900px]:tracking-[.1em]")}>
            {rail ? "PT" : "Portal"}
            <span className="block h-[5px] w-[18px] -skew-x-[14deg] bg-[#E5383B]" aria-hidden="true" />
          </span>
          {dev && !rail && <span className="rounded border border-[#2E2E33] px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wider text-[#9A9AA2]">DEV</span>}
          <button type="button" className="ml-auto grid h-11 w-11 place-items-center rounded-lg text-[#9A9AA2] hover:bg-white/[.06] hover:text-white min-[900px]:hidden" onClick={onCloseDrawer} aria-label="Close menu">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Search */}
        {onSearch && (
          <div className={cn("px-3 pt-3", rail && "min-[900px]:px-2")}>
            {tip(
              "Search (Ctrl K)",
              <button
                type="button"
                onClick={onSearch}
                aria-keyshortcuts="Control+K Meta+K"
                className={cn(
                  "flex h-9 w-full items-center gap-2.5 rounded-lg max-[899px]:h-11 border border-[#2E2E33] bg-white/[.04] px-3 text-[13px] text-[#9A9AA2] outline-none transition-colors hover:border-[#45454C] hover:text-white focus-visible:ring-2 focus-visible:ring-[#5B6FE0]",
                  rail && "min-[900px]:justify-center min-[900px]:px-0",
                )}
              >
                <Search className="h-4 w-4 shrink-0" />
                <span className={cn("flex-1 text-left", rail && "min-[900px]:hidden")}>Search</span>
                <kbd className={cn("rounded border border-[#2E2E33] px-1.5 py-0.5 font-mono text-[10px] text-[#9A9AA2]", rail && "min-[900px]:hidden")}>Ctrl K</kbd>
              </button>,
            )}
          </div>
        )}

        {/* Main, then More */}
        <nav className={cn("flex-1 space-y-0.5 overflow-y-auto px-3 py-3 [scrollbar-width:thin]", rail && "min-[900px]:px-2")} aria-label="Portal">
          {main.map((e) => (e.kind === "review" ? review(e.group) : row(e.link)))}
          {more.length > 0 && (
            <>
              <p className={cn("m-0 px-3 pb-1 pt-4 font-mono text-[10.5px] font-semibold uppercase tracking-[.14em] text-[#8A8A92]", rail && "min-[900px]:hidden")}>More</p>
              {rail && <div className="mx-2 my-3 hidden h-px bg-[#1F1F22] min-[900px]:block" aria-hidden="true" />}
              {more.map(row)}
            </>
          )}
        </nav>

        {/* Foot */}
        <div className={cn("shrink-0 space-y-1 border-t border-[#1F1F22] p-3", rail && "min-[900px]:p-2")}>
          {pinned.map((l) => (
            <Fragment key={l.to}>
              {tip(
                l.label,
                <NavLink to={l.to} className={({ isActive: on }) => cn(ROW, on && ROW_ON, rail && "min-[900px]:justify-center min-[900px]:px-0")}>
                  <Settings className="h-[18px] w-[18px]" />
                  <span className={cn("min-w-0 flex-1 truncate", rail && "min-[900px]:hidden")}>{l.label}</span>
                </NavLink>,
              )}
            </Fragment>
          ))}
          <div className={cn("flex items-center gap-3 rounded-lg px-2 py-2", rail && "min-[900px]:justify-center min-[900px]:px-0")}>
            {tip(
              `${me.full_name}, ${ROLE_LABEL[me.role] ?? me.role}`,
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#2C46D8] font-display text-[11px] font-semibold text-white" aria-hidden="true">
                {initialsOf(me.full_name || me.email)}
              </span>,
            )}
            <span className={cn("min-w-0 flex-1", rail && "min-[900px]:hidden")}>
              <span className="block truncate text-[13px] font-semibold text-white">{me.full_name}</span>
              <span className="block truncate text-[11px] text-[#9A9AA2]">{ROLE_LABEL[me.role] ?? me.role}</span>
            </span>
            <button
              type="button"
              onClick={onToggleCollapsed}
              aria-label={rail ? "Expand menu" : "Collapse menu"}
              className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[#9A9AA2] outline-none transition-colors hover:bg-white/[.06] hover:text-white focus-visible:ring-2 focus-visible:ring-[#5B6FE0] max-[899px]:hidden", rail && "min-[900px]:hidden")}
            >
              <ChevronsLeft className="h-4 w-4" />
            </button>
          </div>
          {rail && (
            <button
              type="button"
              onClick={onToggleCollapsed}
              aria-label="Expand menu"
              className="mx-auto hidden h-8 w-8 place-items-center rounded-lg text-[#9A9AA2] outline-none transition-colors hover:bg-white/[.06] hover:text-white focus-visible:ring-2 focus-visible:ring-[#5B6FE0] min-[900px]:grid"
            >
              <ChevronsLeft className="h-4 w-4 rotate-180" />
            </button>
          )}
        </div>
      </aside>
    </TooltipProvider>
  );
}
