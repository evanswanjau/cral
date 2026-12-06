import { Suspense } from "react";
import { Outlet, useLocation } from "react-router-dom";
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
