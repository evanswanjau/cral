import { Icon } from "@cral/ui/v2";
import { C } from "./styles.js";
import { ProfileMenu } from "./ProfileMenu.js";

/**
 * The Portal top bar (2026-12-12): sits right of the dark side menu and
 * holds the menu button (narrow screens), search, the Nairobi clock, an
 * (inert) bell and the account menu, where sign-out lives. The logo and
 * the one skewed rule moved into the side menu.
 *
 * The bell is deliberately dead: it points at a staff notification stream
 * that has no generators yet. A badge that counts nothing is worse than an
 * absent one.
 */
function nowInNairobi(): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Nairobi",
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("weekday")} ${get("day")} ${get("month")} ${get("year")} · ${get("hour")}:${get("minute")} EAT`.toUpperCase();
}

export function Masthead({
  name,
  email,
  role,
  onSearch,
  onMenu,
}: {
  name: string;
  email: string;
  role: string;
  /** Opens Ctrl-K search; absent for a role no search result can open. */
  onSearch?: (() => void) | undefined;
  /** Opens the side menu drawer on narrow screens. */
  onMenu: () => void;
}): JSX.Element {
  return (
    <header className="pt-top">
      <button type="button" className="pt-top__menu" onClick={onMenu} aria-label="Open menu">
        <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
          <path d="M3 5.5h14M3 10h14M3 14.5h14" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      </button>
      <span className="pt-top__title">Portal</span>
      <div className="pt-top__right">
        {onSearch && (
          <button type="button" className="ops-search-btn" onClick={onSearch} aria-keyshortcuts="Control+K Meta+K" aria-label="Search">
            <Icon name="search" size={16} />
            <span className="pt-top__hide-sm">Search</span>
            <kbd className="pt-top__hide-sm">Ctrl K</kbd>
          </button>
        )}
        <span className="pt-top__clock">{nowInNairobi()}</span>
        <span style={C.bellBtn} className="pt-top__hide-sm" title="Notifications (not in this release)" aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true">
            <path
              d="M10 2a5 5 0 0 0-5 5v3.2c0 .5-.16 1-.46 1.4L3.3 13.6c-.5.66-.03 1.6.8 1.6h11.8c.83 0 1.3-.94.8-1.6l-1.24-1.98a2.4 2.4 0 0 1-.46-1.4V7a5 5 0 0 0-5-5Z"
              fill="none"
              stroke="#5A6373"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
            <path d="M7.5 17a2.5 2.5 0 0 0 5 0" fill="none" stroke="#5A6373" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </span>
        <ProfileMenu name={name} email={email} role={role} />
      </div>
    </header>
  );
}
