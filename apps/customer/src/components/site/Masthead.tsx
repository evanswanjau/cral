import { useEffect, useRef } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import logo from "../../assets/cral-logo.png";
import { useIsAuthenticated } from "../../lib/auth.js";
import { merchantLandingUrl } from "../../lib/merchant-app.js";
import { NavTabs, type LinkLike } from "@cral/ui/v2";
import { useServices } from "../../lib/launch.js";
import { activeHeaderTab, headerTabs } from "./header-tabs.js";
import { AccountMenu } from "./AccountMenu.js";

/**
 * The public masthead. Bar, logo, sign-in and CTA styles are reproduced
 * from `docs/brand/canvas/Cruz Ride Auto - Website.dc.html` (`navItems`/
 * `goHome`/`goList` in its `<script data-dc-script>` block), inline
 * styles verbatim.
 *
 * Phase 7 R6 (redesign spec 5.1): the tabs row is the v2 `NavTabs` over
 * `headerTabs()` - Cars, Trucks, Machinery, Drivers, Buy a car, Sell your
 * car, then towing, garage and parts while launched. It follows the R5
 * preview, approved by the owner 2026-12-07.
 *
 * Before R6: UI1a (docs/plans/ui-services-proposal.md 4.4, 5.1, 5.2) replaced the
 * canvas's car-only nav (Find a car / Find parts / Find services) with
 * `ServiceTabs` (removed in R6), one tab per live service. That
 * part is not from a canvas; built from tokens.ts. On a phone the tabs
 * are a second row that scrolls sideways inside itself; from 960px they
 * sit in the one row between logo and account (`.cral-mast` in
 * index.css). "Buy and sell" became the first tab in CS3b, garage a
 * tab in GS4, parts in PT2. The canvas's "List your car" became "Earn
 * with CRAL", since every supplier (trucks, machinery, drivers) earns
 * here, not only car owners.
 *
 * Account, sign-in, notifications and everything else live in the avatar
 * dropdown (see AccountMenu.tsx).
 *
 * The bar is solid and sticky on every page. Until C1 it started
 * transparent over Home's dark hero; the v2 Home hero is light (the
 * approved R5 preview), so that mode went. Its height (two rows on a
 * phone, one from 960px) is published as `--cral-mast-h`, so a sticky
 * block below it (the `/hire` chips) sits right under it.
 */

const RouterLink: LinkLike = ({ href, children, ...rest }) => (
  <Link to={href} {...rest}>
    {children}
  </Link>
);

export function Masthead(): JSX.Element {
  const navigate = useNavigate();
  const location = useLocation();
  const { pathname } = location;
  const isAuthenticated = useIsAuthenticated();
  const { live } = useServices();
  const bar = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = bar.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const publish = () => document.documentElement.style.setProperty("--cral-mast-h", `${el.offsetHeight}px`);
    publish();
    const ro = new ResizeObserver(publish);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div
      ref={bar}
      style={{
        position: "sticky",
        top: 0,
        left: 0,
        right: 0,
        zIndex: 40,
        background: "rgba(255,255,255,.94)",
        backdropFilter: "blur(10px)",
        borderBottom: "1px solid #E4E7EC",
      }}
    >
      <div
        className="cral-mast"
        style={{
          maxWidth: 1320,
          margin: "0 auto",
          padding: "0 clamp(16px,4vw,40px)",
          minHeight: 66,
        }}
      >
        <Link to="/" className="cral-mast-logo" style={{ display: "flex", alignItems: "center", height: 66 }}>
          <img
            src={logo}
            alt="Cruz Ride Auto Limited"
            style={{ display: "block", height: 46, width: "auto" }}
          />
        </Link>

        <div className="cral-mast-tabs">
          <NavTabs
            items={headerTabs(live)}
            value={activeHeaderTab(pathname, location.search)}
            label="Services"
            linkAs={RouterLink}
            tone="light"
          />
        </div>

        <div className="cral-mast-actions" style={{ display: "flex", alignItems: "center", gap: 6 }}>
          {isAuthenticated ? (
            <AccountMenu />
          ) : (
            <button
              type="button"
              onClick={() => {
                // Carry where they are, so signing in returns them here
                // rather than dumping them on the home page.
                const here = `${location.pathname}${location.search}`;
                navigate(here === "/" ? "/sign-in" : `/sign-in?next=${encodeURIComponent(here)}`);
              }}
              style={{
                height: 44,
                padding: "0 10px",
                background: "none",
                color: "#333B4A",
                border: "none",
                borderRadius: 8,
                font: "600 14px/1 'Instrument Sans',sans-serif",
                cursor: "pointer",
                whiteSpace: "nowrap",
              }}
            >
              Sign in
            </button>
          )}
          <a
            href={merchantLandingUrl()}
            style={{
              display: "inline-flex",
              alignItems: "center",
              height: 44,
              padding: "0 14px",
              background: "#0F23A8",
              color: "#FFFFFF",
              border: "none",
              borderRadius: 8,
              font: "600 14px/1 'Instrument Sans',sans-serif",
              textDecoration: "none",
              whiteSpace: "nowrap",
            }}
          >
            Earn with CRAL
          </a>
        </div>
      </div>
    </div>
  );
}
