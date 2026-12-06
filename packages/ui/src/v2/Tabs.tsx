import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { Icon, type IconName } from "./icons.js";

export interface TabItem {
  id: string;
  label: string;
  icon?: IconName;
}

export interface TabsProps {
  items: TabItem[];
  value: string;
  onChange: (id: string) => void;
  /** The tab list's accessible name, e.g. "Services". */
  label: string;
  /** "underline" for service tabs, "pill" for segmented switches. */
  look?: "underline" | "pill";
  /** id prefix tying each tab to its panel (`${idBase}-panel-${id}`). */
  idBase?: string;
  /** Set false when no tabpanel exists (a tab row used as a switch). */
  hasPanels?: boolean;
}

/**
 * Uber/Bolt-style tabs. The indicator is one element that slides between
 * tabs (measured, not re-rendered per tab), so a switch reads as motion
 * rather than a flash. Arrow keys, Home and End move between tabs and
 * select them (automatic activation).
 */
export function Tabs({ items, value, onChange, label, look = "underline", idBase = "cr-tabs", hasPanels = true }: TabsProps): JSX.Element {
  const listRef = useRef<HTMLDivElement>(null);
  const [bar, setBar] = useState<{ x: number; w: number } | null>(null);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const measure = () => {
      const el = list.querySelector<HTMLElement>(`[data-tab="${CSS.escape(value)}"]`);
      if (el) setBar({ x: el.offsetLeft, w: el.offsetWidth });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(list);
    return () => ro.disconnect();
  }, [value, items.length]);

  const move = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = items.findIndex((t) => t.id === value);
    let next = -1;
    if (e.key === "ArrowRight") next = (i + 1) % items.length;
    else if (e.key === "ArrowLeft") next = (i - 1 + items.length) % items.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = items.length - 1;
    if (next < 0) return;
    e.preventDefault();
    const id = items[next]!.id;
    onChange(id);
    listRef.current?.querySelector<HTMLElement>(`[data-tab="${CSS.escape(id)}"]`)?.focus();
  };

  return (
    <div className={`cr-tabs cr-tabs--${look}`}>
      <div ref={listRef} role="tablist" aria-label={label} className="cr-tabs__list" onKeyDown={move}>
        {bar && (
          <span
            className="cr-tabs__bar"
            aria-hidden="true"
            style={{ transform: `translateX(${bar.x}px)`, width: bar.w }}
          />
        )}
        {items.map((t) => {
          const on = t.id === value;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              data-tab={t.id}
              id={`${idBase}-tab-${t.id}`}
              aria-selected={on}
              aria-controls={hasPanels ? `${idBase}-panel-${t.id}` : undefined}
              tabIndex={on ? 0 : -1}
              className={on ? "cr-tab is-on" : "cr-tab"}
              onClick={() => onChange(t.id)}
            >
              {t.icon && <Icon name={t.icon} size={18} />}
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
