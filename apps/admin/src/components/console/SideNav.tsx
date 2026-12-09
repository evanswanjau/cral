import { useEffect, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Icon } from "@cral/ui/v2";
import { INBOX_QUERY_KEY, useInbox } from "../../lib/inbox-api.js";
import { navCounts } from "../../lib/inbox-view.js";
import { opsMenu, type OpsGroup, type OpsLink, type OpsMe } from "./ops-menu.js";
import { C } from "./styles.js";

/**
 * The console's left nav, Phase 7 R6 (spec 5.3): the six groups from
 * `ops-menu.ts` (Inbox, Review, Orders, Money, People, Comms) with
 * Settings pinned at the bottom. Each person sees only the groups and
 * links their role and queues can open. A group opens when one of its
 * pages is active, and can be opened or closed by hand. Follows the R5
 * preview, which the owner has not approved yet.
 */

/** A group that is one page of the same name (Inbox) draws as a plain item, as in the preview. */
const plainLink = (g: OpsGroup): OpsLink | undefined => (g.links.length === 1 && g.links[0]!.label === g.label ? g.links[0] : undefined);

const isActive = (pathname: string, l: OpsLink) => (l.end ? pathname === l.to : pathname === l.to || pathname.startsWith(`${l.to}/`));

export function SideNav({ me }: { me: OpsMe }): JSX.Element {
  const { pathname } = useLocation();
  const [openOverride, setOpenOverride] = useState<Record<string, boolean>>({});
  const { groups, pinned } = opsMenu(me);
  // A page reached another way (search, a link) opens its group again.
  useEffect(() => setOpenOverride({}), [pathname]);
  // The Inbox total sits on Inbox; renters waiting (H5: a renter can't pay
  // until Ops clears them) sit on Renters. Both from `GET /admin/inbox`,
  // which counts only what this person can open. Refreshed on a page
  // change once 30 s old (no polling, see lib/inbox-api.ts).
  const queryClient = useQueryClient();
  const { data: inbox } = useInbox();
  useEffect(() => {
    // `cancelRefetch: false`: a fetch already running (the first load) is joined, not restarted.
    void queryClient.refetchQueries({ queryKey: INBOX_QUERY_KEY, stale: true }, { cancelRefetch: false });
  }, [pathname, queryClient]);
  const counts = navCounts(inbox);
  // With one group to open (Inbox aside), it starts open.
  const folding = groups.filter((g) => !plainLink(g)).length;

  const link = (l: OpsLink) => (
    <NavLink
      key={l.to}
      to={l.to}
      end={l.end ?? false}
      style={({ isActive: on }) => ({ ...C.navKidItem, minHeight: 44, background: on ? "#F1F3F6" : "transparent", color: on ? "#0F23A8" : "#333B4A", fontWeight: on ? 600 : 500 })}
    >
      <span style={C.navLabel}>{me.role === "admin_super" && l.superLabel ? l.superLabel : l.label}</span>
      {l.to === "/renters" && counts.renters > 0 && (
        <span style={C.navCount} aria-label={`${counts.renters} waiting`}>
          {counts.renters}
        </span>
      )}
    </NavLink>
  );

  return (
    <nav style={{ ...C.nav, alignContent: "start" }} aria-label="Console">
      {groups.map((g) => {
        const only = plainLink(g);
        if (only) {
          return (
            <NavLink
              key={g.id}
              to={only.to}
              end={only.end ?? false}
              style={({ isActive: on }) => ({ ...C.navItem, minHeight: 44, background: on ? "#F1F3F6" : "transparent", color: on ? "#0F23A8" : "#1A1F2B" })}
            >
              <Icon name={g.icon} size={18} />
              <span style={C.navLabel}>{g.label}</span>
              {only.to === "/inbox" && counts.total > 0 && (
                <span style={C.navCount} aria-label={`${counts.total} waiting`}>
                  {counts.total}
                </span>
              )}
            </NavLink>
          );
        }
        const childActive = g.links.some((l) => isActive(pathname, l));
        const isOpen = openOverride[g.id] ?? (childActive || folding === 1);
        const kidsId = `ops-nav-${g.id}`;
        return (
          <div key={g.id} style={{ display: "grid", gap: 2 }}>
            <button
              type="button"
              aria-expanded={isOpen}
              aria-controls={isOpen ? kidsId : undefined}
              onClick={() => setOpenOverride((cur) => ({ ...cur, [g.id]: !isOpen }))}
              style={{
                ...C.navItem,
                minHeight: 44,
                background: childActive && !isOpen ? "#F1F3F6" : "transparent",
                color: childActive ? "#0B0F1A" : "#1A1F2B",
              }}
            >
              <Icon name={g.icon} size={18} />
              <span style={C.navLabel}>{g.label}</span>
              <span style={{ ...C.navCaret, transform: isOpen ? "rotate(0deg)" : "rotate(-90deg)" }}>
                <svg width="9" height="6" viewBox="0 0 10 6" aria-hidden="true">
                  <path d="M1 1.2 5 4.8 9 1.2" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
            </button>
            {isOpen && (
              <div id={kidsId} style={C.navKids}>
                {g.links.map(link)}
              </div>
            )}
          </div>
        );
      })}
      {pinned.length > 0 && (
        <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid #E4E7EC", display: "grid", gap: 2 }}>
          {pinned.map((l) => (
            <NavLink
              key={l.to}
              to={l.to}
              style={({ isActive: on }) => ({ ...C.navItem, minHeight: 44, background: on ? "#F1F3F6" : "transparent", color: on ? "#0F23A8" : "#333B4A" })}
            >
              <Icon name="settings" size={18} />
              <span style={C.navLabel}>{l.label}</span>
            </NavLink>
          ))}
        </div>
      )}
    </nav>
  );
}
