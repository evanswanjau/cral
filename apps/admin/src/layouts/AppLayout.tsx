import { useEffect, useState, type ReactNode } from "react";
import { Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { getAdminMe } from "../lib/auth-api.js";
import { setSession } from "../lib/auth.js";
import { ApiClientError } from "../lib/api.js";
import { Masthead } from "../components/console/Masthead.js";
import { SideNav } from "../components/console/SideNav.js";
import { CommandPalette, LookupPanel } from "../components/console/CommandPalette.js";
import { agentMayStay, canSearch, landingFor } from "../components/console/ops-menu.js";
import type { SearchHit } from "../lib/search-api.js";
import { ErrorBoundary } from "../components/ErrorBoundary.js";
import { C } from "../components/console/styles.js";

const COLLAPSE_KEY = "cral.portal.menu-collapsed";

export function AppLayout(): ReactNode {
  const navigate = useNavigate();
  const { pathname } = useLocation();

  const { data: me, isLoading, error } = useQuery({
    queryKey: ["admin", "me"],
    queryFn: getAdminMe,
    retry: false,
  });
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [lookup, setLookup] = useState<SearchHit | null>(null);
  // The side menu: collapsed to an icon rail (wide screens, remembered on
  // this device) or a drawer (narrow screens, closed on every page change).
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSE_KEY) === "1");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const narrow = useNarrow();
  const rail = collapsed && !narrow;
  useEffect(() => setDrawerOpen(false), [pathname]);
  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerOpen]);
  const toggleCollapsed = () =>
    setCollapsed((c) => {
      localStorage.setItem(COLLAPSE_KEY, c ? "0" : "1");
      return !c;
    });
  const searchable = me ? canSearch(me) : false;

  // Ctrl-K / Cmd-K opens search anywhere in the console (the browser's own
  // binding is suppressed). Offered only to someone who can open a result.
  useEffect(() => {
    if (!searchable) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setLookup(null);
        setPaletteOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [searchable]);

  // A hard 401 here means the refresh in lib/api.ts already gave up and
  // cleared the session — send the reviewer to sign in rather than showing
  // a broken frame.
  if (error instanceof ApiClientError && error.status === 401) {
    setSession(null);
    navigate("/sign-in", { replace: true });
    return null;
  }

  if (isLoading || !me) {
    return (
      <div style={{ ...C.page, alignItems: "center", justifyContent: "center" }}>
        <span style={{ font: "500 12px/1 'IBM Plex Mono',monospace", letterSpacing: ".08em", color: "#838C9B" }}>
          LOADING THE PORTAL…
        </span>
      </div>
    );
  }

  // A sales agent has My merchants and the Inbox. Any other URL (a
  // bookmark, `/`, a typed path) lands on My merchants instead of a page
  // whose API answers 403. The API is what actually enforces this; this
  // only keeps the agent off dead ends.
  if (me.role === "admin_sales" && !agentMayStay(pathname)) {
    return <Navigate to="/my-merchants" replace />;
  }

  // `/` lands on the Inbox for everyone else (O1; every role can open it,
  // and it says "Nothing assigned yet" itself when there are no queues).
  if (pathname === "/") {
    const to = landingFor(me);
    if (to) return <Navigate to={to} replace />;
  }

  return (
    <div className={rail ? "pt-shell is-collapsed" : "pt-shell"}>
      <SideNav
        me={me}
        collapsed={rail}
        onToggleCollapsed={toggleCollapsed}
        drawerOpen={drawerOpen}
        onCloseDrawer={() => setDrawerOpen(false)}
        onSearch={searchable ? () => { setLookup(null); setPaletteOpen(true); } : undefined}
      />
      <div className="pt-frame">
        <Masthead
          name={me.full_name}
          email={me.email}
          role={me.role}
          onMenu={() => setDrawerOpen(true)}
          onSearch={searchable ? () => { setLookup(null); setPaletteOpen(true); } : undefined}
        />
        <main className="pt-main">
          {/* Scoped to the page: a screen that throws leaves the menu
              standing. Keyed on the path so navigating away clears it. */}
          <ErrorBoundary resetKey={pathname} compact>
            {pathname === "/" ? <NothingAssigned /> : <Outlet context={me} />}
          </ErrorBoundary>
        </main>
      </div>
      {searchable && (
        <>
          <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} onLookup={setLookup} />
          <LookupPanel hit={lookup} onClose={() => setLookup(null)} />
        </>
      )}
    </div>
  );
}

/** Under 900px the side menu is a drawer (matches the `.pt-*` media query in index.css). */
function useNarrow(): boolean {
  const query = "(max-width: 899px)";
  const [narrow, setNarrow] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setNarrow(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return narrow;
}

function NothingAssigned(): JSX.Element {
  return (
    <div style={{ padding: "40px 0", maxWidth: 480 }}>
      <h1 style={{ margin: "0 0 8px", font: "600 24px/1.2 Archivo,sans-serif", color: "#0B0F1A" }}>Nothing assigned yet</h1>
      <p style={{ margin: 0, font: "400 14px/1.55 'Instrument Sans',sans-serif", color: "#5A6373" }}>
        Your account has no queues yet. Ask the owner to assign you one in Settings.
      </p>
    </div>
  );
}
