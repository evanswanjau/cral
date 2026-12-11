import { Suspense, useEffect } from "react";
import { Outlet, useLocation, useNavigationType } from "react-router-dom";
import { ErrorBoundary } from "../ErrorBoundary.js";
import { Masthead } from "./Masthead.js";
import { Footer } from "./Footer.js";

/**
 * The public site frame: masthead, routed page, footer. The inner error
 * boundary is keyed on the pathname so a broken page keeps the masthead
 * and clears on navigation (the outer one in main.tsx catches what breaks
 * outside the shell).
 *
 * Pages load on demand (routes.tsx). The Suspense fallback is an empty
 * block a screen tall, so the footer stays below the fold while a page's
 * code arrives (only on a deep link: App.tsx keeps the old page up during
 * a navigation). It sits inside the error boundary, so a chunk that won't
 * load keeps the masthead too.
 */
export function SiteShell(): JSX.Element {
  const { pathname } = useLocation();
  const how = useNavigationType();
  // A new page starts at its top. Home is long, so a link near its end used
  // to open the next page part-way down. Back and forward keep their place,
  // and so does a page that swaps its own address (a filter, a parts category).
  useEffect(() => {
    if (how === "PUSH") window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    // Only a new path: `how` changes on every filter too.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);
  return (
    <div
      style={{
        fontFamily: "'Instrument Sans',sans-serif",
        color: "#1A1F2B",
        background: "#FAFBFC",
        display: "flex",
        flexDirection: "column",
        flex: 1,
        minHeight: "100vh",
      }}
    >
      <Masthead />
      <ErrorBoundary compact resetKey={pathname}>
        <Suspense fallback={<div aria-busy="true" style={{ minHeight: "100vh" }} />}>
          <Outlet />
        </Suspense>
      </ErrorBoundary>
      <Footer />
    </div>
  );
}
