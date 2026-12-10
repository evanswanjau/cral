import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import logo from "../../assets/cral-logo.png";
import { useIsAuthenticated } from "../../lib/auth.js";
import { merchantLandingUrl } from "../../lib/merchant-app.js";
import { Icon, NavTabs, type LinkLike } from "@cral/ui/v2";
import { useServices } from "../../lib/launch.js";
import { activeMenuItem, menuItems, type MenuItem } from "./header-tabs.js";
import { AccountMenu } from "./AccountMenu.js";

/**
 * The public masthead, from the approved Home v3 preview (owner,
 * 2026-12-10): Buy and sell, Hire (Cars, Trucks and Machinery inside it)
 * and Drivers, each with its icon, then any launched service; "Earn with
 * CRAL" and "Sign in" are text links, so a page's own button is the only
 * solid blue one. Styles in index.css (`.cral-mast`).
 *
 * On a phone the menu is a second row (v2 `NavTabs`) where Hire goes
 * straight to `/hire`, whose chips pick the kind. Home has no second row:
 * the same three sit under its headline.
 *
 * Signed in, the avatar replaces "Sign in" and opens `AccountMenu`. It is
 * the last thing in the bar, so its menu always fits the screen.
 *
 * The bar is sticky on every page. Its height is published as
 * `--cral-mast-h`, so a sticky block below it (the `/hire` chips) sits
 * right under it.
 */

const RouterLink: LinkLike = ({ href, children, ...rest }) => (
  <Link to={href} {...rest}>
    {children}
  </Link>
);

/** Opens on hover with a mouse, on click or tap, and from the keyboard. */
function DropItem({ item, active }: { item: MenuItem; active: boolean }): JSX.Element {
  const [open, setOpen] = useState(false);
  const hovering = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape" && open) {
      setOpen(false);
      button.current?.focus();
    }
  };
  const onBlur = (e: FocusEvent) => {
    if (!root.current?.contains(e.relatedTarget as Node | null) && !hovering.current) setOpen(false);
  };

  return (
    <div
      ref={root}
      className="cral-mast__drop"
      onKeyDown={onKeyDown}
      onBlur={onBlur}
      onPointerEnter={(e) => {
        if (e.pointerType !== "mouse") return;
        hovering.current = true;
        setOpen(true);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType !== "mouse") return;
        hovering.current = false;
        setOpen(false);
      }}
    >
      <button
        ref={button}
        type="button"
        className="cral-mast__link"
        aria-expanded={open}
        aria-controls={`cral-menu-${item.id}`}
        {...(active ? { "aria-current": true as const } : {})}
        // A mouse is already hovering it open: a click then shouldn't shut it.
        onClick={() => setOpen((v) => hovering.current || !v)}
      >
        <Icon name={item.icon} size={18} />
        {item.label}
        <Icon name="chevron-down" size={14} className="cral-mast__chev" />
      </button>
      <div id={`cral-menu-${item.id}`} className="cral-mast__panel" hidden={!open}>
        {item.children?.map((c) => (
          <Link
            key={c.id}
            to={c.href}
            onClick={() => {
              hovering.current = false;
              setOpen(false);
            }}
          >
            <Icon name={c.icon} size={20} />
            {c.label}
          </Link>
        ))}
      </div>
    </div>
  );
}

export function Masthead(): JSX.Element {
  const { pathname, search } = useLocation();
  const isAuthenticated = useIsAuthenticated();
  const { live } = useServices();
  const bar = useRef<HTMLElement>(null);
  const home = pathname === "/";
  const items = menuItems(live);
  const active = activeMenuItem(pathname, search);

  useEffect(() => {
    const el = bar.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const publish = () => document.documentElement.style.setProperty("--cral-mast-h", `${el.offsetHeight}px`);
    publish();
    const ro = new ResizeObserver(publish);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Carry where they are, so signing in returns them here rather than
  // dumping them on the home page.
  const here = `${pathname}${search}`;

  return (
    <header ref={bar} className="cral-mast">
      <div className="cral-mast__in">
        <Link to="/" className="cral-mast__logo">
          <img src={logo} alt="Cruz Ride Auto Limited" />
        </Link>

        <nav className="cral-mast__menu" aria-label="Services">
          {items.map((item) =>
            item.children ? (
              <DropItem key={item.id} item={item} active={item.id === active} />
            ) : (
              <Link key={item.id} to={item.href} className="cral-mast__link" {...(item.id === active ? { "aria-current": "page" as const } : {})}>
                <Icon name={item.icon} size={18} />
                {item.label}
              </Link>
            ),
          )}
        </nav>

        <div className="cral-mast__actions">
          <a href={home ? "#business" : merchantLandingUrl()} className="cral-mast__link cral-mast__link--quiet">
            Earn with CRAL
          </a>
          {isAuthenticated ? (
            <AccountMenu />
          ) : (
            <Link to={here === "/" ? "/sign-in" : `/sign-in?next=${encodeURIComponent(here)}`} className="cral-mast__link cral-mast__link--blue">
              Sign in
            </Link>
          )}
        </div>

        {!home && (
          <div className="cral-mast__row">
            <NavTabs
              items={items.map(({ id, label, href, icon }) => ({ id, label, href, icon }))}
              value={active}
              label="Services"
              linkAs={RouterLink}
              tone="light"
            />
          </div>
        )}
      </div>
    </header>
  );
}
