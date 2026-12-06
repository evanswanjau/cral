import { useLayoutEffect, useRef, useState } from "react";
import { Icon, type IconName } from "./icons.js";
import { PlainLink, type LinkLike } from "./BottomTabs.js";

export interface NavTabItem {
  id: string;
  label: string;
  href: string;
  icon?: IconName | undefined;
  /** Another site (the merchant portal): always a plain `<a>`. */
  external?: boolean | undefined;
}

export interface NavTabsProps {
  items: NavTabItem[];
  /** The active item's id, or null when the page belongs to none. */
  value: string | null;
  /** The nav's accessible name, e.g. "Services". */
  label: string;
  linkAs?: LinkLike | undefined;
  /** "dark" for a transparent bar over a dark hero: white text and bar. */
  tone?: "light" | "dark" | undefined;
}

/**
 * The `Tabs` look for navigation: links (not a tablist), the active one
 * marked by `aria-current="page"`, weight and the sliding underline. The
 * row scrolls sideways inside itself on a phone; the page never does.
 */
export function NavTabs({ items, value, label, linkAs: L = PlainLink, tone = "light" }: NavTabsProps): JSX.Element {
  const listRef = useRef<HTMLDivElement>(null);
  const [bar, setBar] = useState<{ x: number; w: number } | null>(null);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const measure = () => {
      // The marker sits inside the link (a LinkLike takes no data props);
      // the link itself is what the bar spans.
      const inner = value == null ? null : list.querySelector<HTMLElement>(`[data-tab="${CSS.escape(value)}"]`);
      const el = inner?.parentElement ?? null;
      setBar(el ? { x: el.offsetLeft, w: el.offsetWidth } : null);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(list);
    return () => ro.disconnect();
  }, [value, items.length]);

  return (
    <nav aria-label={label} className={`cr-tabs cr-tabs--underline cr-navtabs cr-navtabs--${tone}`}>
      <div ref={listRef} className="cr-tabs__list">
        {bar && (
          <span className="cr-tabs__bar" aria-hidden="true" style={{ transform: `translateX(${bar.x}px)`, width: bar.w }} />
        )}
        {items.map((t) => {
          const on = t.id === value;
          const body = (
            <span className="cr-navtabs__in" data-tab={t.id}>
              {t.icon && <Icon name={t.icon} size={18} />}
              <span>{t.label}</span>
            </span>
          );
          const cls = on ? "cr-tab is-on" : "cr-tab";
          return t.external ? (
            <a key={t.id} href={t.href} className={cls}>
              {body}
            </a>
          ) : (
            <L key={t.id} href={t.href} className={cls} {...(on ? { "aria-current": "page" as const } : {})}>
              {body}
            </L>
          );
        })}
      </div>
    </nav>
  );
}
