import { useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Icon } from "@cral/ui/v2";
import { fetchRenters } from "../../lib/renters-api.js";
import { opsMenu, type OpsLink, type OpsMe } from "./ops-menu.js";
import { C } from "./styles.js";

/**
 * The console's left nav, Phase 7 R6 (spec 5.3): the six groups from
 * `ops-menu.ts` (Inbox, Review, Orders, Money, People, Comms) with
 * Settings pinned at the bottom. Each person sees only the groups and
 * links their role and queues can open. A group opens when one of its
 * pages is active, and can be opened or closed by hand. Follows the R5
 * preview, which the owner has not approved yet.
 */

/**
 * Renters whose papers are waiting to be read (H5). A renter can't pay
 * until Ops clears them, so this queue now holds up money - the count sits
 * on the nav, in front of Ops on every page including the home.
 */
function useRentersWaiting(enabled: boolean): number | null {
  const { data } = useQuery({
    queryKey: ["admin", "renters", "pending-count"],
    queryFn: () => fetchRenters({ filter: "pending" }),
    enabled,
    retry: false,
    refetchInterval: 60_000,
  });
  return data ? data.total : null;
}

const isActive = (pathname: string, l: OpsLink) => (l.end ? pathname === l.to : pathname === l.to || pathname.startsWith(`${l.to}/`));

export function SideNav({ me }: { me: OpsMe }): JSX.Element {
  const { pathname } = useLocation();
  const [openOverride, setOpenOverride] = useState<Record<string, boolean>>({});
  const { groups, pinned } = opsMenu(me);
  const rentersWaiting = useRentersWaiting(groups.some((g) => g.links.some((l) => l.to === "/renters")));

  const link = (l: OpsLink, kid: boolean) => (
    <NavLink
      key={l.to}
      to={l.to}
      end={l.end ?? false}
      style={({ isActive: on }) =>
        kid
          ? { ...C.navKidItem, minHeight: 44, background: on ? "#F1F3F6" : "transparent", color: on ? "#0F23A8" : "#333B4A", fontWeight: on ? 600 : 500 }
          : { ...C.navItem, minHeight: 44, background: on ? "#F1F3F6" : "transparent", color: on ? "#0F23A8" : "#333B4A" }
      }
    >
      <span style={C.navLabel}>{me.role === "admin_super" && l.superLabel ? l.superLabel : l.label}</span>
      {l.to === "/renters" && rentersWaiting !== null && rentersWaiting > 0 && (
        <span style={C.navCount} aria-label={`${rentersWaiting} waiting`}>
          {rentersWaiting}
        </span>
      )}
    </NavLink>
  );

  return (
    <nav style={{ ...C.nav, alignContent: "start" }} aria-label="Console">
      {groups.map((g) => {
        const childActive = g.links.some((l) => isActive(pathname, l));
        const isOpen = openOverride[g.id] ?? (childActive || groups.length === 1);
        const kidsId = `ops-nav-${g.id}`;
        return (
          <div key={g.id} style={{ display: "grid", gap: 2 }}>
            <button
              type="button"
              aria-expanded={isOpen}
              aria-controls={kidsId}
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
                {g.links.map((l) => link(l, true))}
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
