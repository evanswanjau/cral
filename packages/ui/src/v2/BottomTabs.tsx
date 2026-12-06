import type { ComponentType, ReactNode } from "react";
import { Icon, type IconName } from "./icons.js";

/**
 * A link component an app passes in (a router `Link` adapter), so these
 * pieces navigate without `@cral/ui` depending on a router. Defaults to a
 * plain `<a>`.
 */
export type LinkLike = ComponentType<{
  href: string;
  className?: string;
  "aria-current"?: "page";
  onClick?: () => void;
  children: ReactNode;
}>;

export const PlainLink: LinkLike = ({ href, children, ...rest }) => (
  <a href={href} {...rest}>
    {children}
  </a>
);

export interface BottomTabItem {
  id: string;
  label: string;
  icon: IconName;
  /** A real count of things waiting (never activity or popularity). */
  badge?: number | undefined;
  /** Navigate here; without one the item is a button calling `onChange`. */
  href?: string | undefined;
  /**
   * Set on a button that opens a dialog (More): it then carries
   * `aria-haspopup="dialog"` and this as `aria-expanded`, and is shown as
   * active without claiming `aria-current`.
   */
  expanded?: boolean | undefined;
}

export interface NavProps {
  items: BottomTabItem[];
  value: string;
  onChange?: ((id: string) => void) | undefined;
  label?: string | undefined;
  linkAs?: LinkLike | undefined;
}

/**
 * The merchant app's phone navigation: five tabs at most, 64 px tall,
 * the active tab's icon sits in a pill that slides in. On desktop the same
 * items render as a slim rail (`Rail`).
 */
export function BottomTabs({ items, value, onChange, label = "Main", linkAs }: NavProps): JSX.Element {
  return (
    <nav className="cr-bottomtabs" aria-label={label}>
      {items.map((t) => (
        <NavButton key={t.id} item={t} on={t.id === value} onClick={() => onChange?.(t.id)} linkAs={linkAs} />
      ))}
    </nav>
  );
}

export function Rail({ items, value, onChange, label = "Main", linkAs }: NavProps): JSX.Element {
  return (
    <nav className="cr-rail" aria-label={label}>
      {items.map((t) => (
        <NavButton key={t.id} item={t} on={t.id === value} onClick={() => onChange?.(t.id)} linkAs={linkAs} />
      ))}
    </nav>
  );
}

function NavButton({
  item,
  on,
  onClick,
  linkAs: L = PlainLink,
}: {
  item: BottomTabItem;
  on: boolean;
  onClick: () => void;
  linkAs?: LinkLike | undefined;
}) {
  const cls = on ? "cr-navbtn is-on" : "cr-navbtn";
  const body = (
    <>
      <span className="cr-navbtn__pill">
        <Icon name={item.icon} size={22} />
        {item.badge != null && item.badge > 0 && (
          <span className="cr-navbtn__badge">
            <span aria-hidden="true">{item.badge > 9 ? "9+" : item.badge}</span>
            <span className="cr-visually-hidden">, {item.badge} waiting</span>
          </span>
        )}
      </span>
      <span className="cr-navbtn__label">{item.label}</span>
    </>
  );
  if (item.href != null) {
    return (
      <L href={item.href} className={cls} {...(on ? { "aria-current": "page" as const } : {})}>
        {body}
      </L>
    );
  }
  if (item.expanded != null) {
    return (
      <button type="button" className={cls} aria-haspopup="dialog" aria-expanded={item.expanded} onClick={onClick}>
        {body}
      </button>
    );
  }
  return (
    <button type="button" className={cls} aria-current={on ? "page" : undefined} onClick={onClick}>
      {body}
    </button>
  );
}
