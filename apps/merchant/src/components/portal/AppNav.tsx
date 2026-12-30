import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { BottomTabs, Icon, Sheet, type BottomTabItem, type LinkLike } from "@cral/ui/v2";
import { customerSiteUrl } from "../../lib/customer-site.js";
import { whatsappLink } from "../../lib/support.js";
import { SideNav } from "./SideNav.js";
import { activeSide, activeTab, LOADING_TABS, merchantTabs, moreBadge, moreItems, type TabCounts, type TabInput } from "./tab-bar.js";

/**
 * The merchant app's navigation: the navy side menu from 900px
 * (`SideNav`), bottom tabs in thumb reach below that, both drawn from
 * `merchantTabs`. More opens a sheet with everything else, Help and
 * "Switch to buying".
 */

const RouterLink: LinkLike = ({ href, children, ...rest }) => (
  <Link to={href} {...rest}>
    {children}
  </Link>
);

export function AppNav({
  input,
  counts,
  ready,
  name,
  company,
  rail,
  onToggleRail,
}: {
  input: TabInput;
  counts: TabCounts;
  ready: boolean;
  name: string;
  company: string | null;
  /** The side menu is folded to icons. */
  rail: boolean;
  onToggleRail: () => void;
}): JSX.Element {
  const { pathname } = useLocation();
  const [moreOpen, setMoreOpen] = useState(false);
  // Until the offering is known, More holds every section, so nothing is
  // out of reach while the tabs wait.
  const offered = merchantTabs(input, counts);
  const tabs = ready ? offered.tabs : LOADING_TABS;
  const more = ready ? offered.more : moreItems(input, counts, LOADING_TABS);
  const active = activeTab(pathname, tabs);

  // A link in More navigates; the sheet goes with it.
  useEffect(() => setMoreOpen(false), [pathname]);

  const waitingInMore = moreBadge(more);
  const items: BottomTabItem[] = tabs.map((t) =>
    t.to
      ? { id: t.id, label: t.label, icon: t.icon, href: t.to, badge: t.badge }
      : { id: t.id, label: t.label, icon: t.icon, badge: waitingInMore, expanded: moreOpen },
  );
  const nav = { items, value: active, onChange: () => setMoreOpen(true), linkAs: RouterLink };

  return (
    <>
      <SideNav
        tabs={tabs}
        more={more}
        active={activeSide(pathname, [...tabs.flatMap((t) => (t.to ? [t.to] : [])), ...more.map((m) => m.to)])}
        name={name}
        company={company}
        rail={rail}
        onToggle={onToggleRail}
      />
      <div className="m-bottomtabs">
        <BottomTabs {...nav} label="Main" />
      </div>
      <Sheet open={moreOpen} onClose={() => setMoreOpen(false)} title="More">
        <ul className="m-more">
          {more.map((m) => (
            <li key={m.key}>
              <Link to={m.to} className="m-more__item" aria-current={pathname === m.to || pathname.startsWith(`${m.to}/`) ? "page" : undefined}>
                <span>{m.label}</span>
                {m.count != null && m.count > 0 && (
                  <span className="m-more__count">
                    {m.count}
                    <span className="cr-visually-hidden"> waiting</span>
                  </span>
                )}
              </Link>
            </li>
          ))}
          <li>
            <a href={whatsappLink()} target="_blank" rel="noreferrer" className="m-more__item">
              <span>Help</span>
              <Icon name="whatsapp" size={18} />
            </a>
          </li>
          <li>
            <a href={customerSiteUrl()} className="m-more__item">
              <span>Switch to buying</span>
              <Icon name="arrow-right" size={18} />
            </a>
          </li>
        </ul>
      </Sheet>
    </>
  );
}
