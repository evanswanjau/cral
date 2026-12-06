import { useEffect, useState, type ReactNode } from "react";
import { Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { getAdminMe } from "../lib/auth-api.js";
import { setSession } from "../lib/auth.js";
import { ApiClientError } from "../lib/api.js";
import { Masthead } from "../components/console/Masthead.js";
import { SideNav } from "../components/console/SideNav.js";
import { CommandPalette, LookupPanel } from "../components/console/CommandPalette.js";
import { canSearch, firstLink } from "../components/console/ops-menu.js";
import type { SearchHit } from "../lib/search-api.js";
import { ErrorBoundary } from "../components/ErrorBoundary.js";
import { C } from "../components/console/styles.js";

const AGENT_PATHS = ["/my-merchants", "/profile"];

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
          LOADING THE CONSOLE…
        </span>
      </div>
    );
  }

  // A sales agent has two screens. Any other URL (a bookmark, `/`, a typed
  // path) lands on My merchants instead of a page whose API answers 403.
  // The API is what actually enforces this; this only keeps the agent off
  // dead ends.
  if (me.role === "admin_sales" && !AGENT_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return <Navigate to="/my-merchants" replace />;
  }

  // `/` lands on the first page this person can open (R6); with nothing
  // assigned there is nothing to land on, so say so instead of a 403.
  if (pathname === "/") {
    const to = firstLink(me);
    if (to) return <Navigate to={to} replace />;
  }

  return (
    <div style={C.page}>
      <Masthead name={me.full_name} email={me.email} role={me.role} onSearch={searchable ? () => { setLookup(null); setPaletteOpen(true); } : undefined} />
      <div style={C.body}>
        <div style={C.bodyInner}>
          <SideNav me={me} />
          <div style={C.main}>
            {/* Scoped to the page: a screen that throws leaves the nav
                standing. Keyed on the path so navigating away clears it. */}
            <ErrorBoundary resetKey={pathname} compact>
              {pathname === "/" ? <NothingAssigned /> : <Outlet />}
            </ErrorBoundary>
          </div>
        </div>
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
