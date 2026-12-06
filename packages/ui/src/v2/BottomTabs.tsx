import { Icon, type IconName } from "./icons.js";

export interface BottomTabItem {
  id: string;
  label: string;
  icon: IconName;
  /** A real count of things waiting (never activity or popularity). */
  badge?: number;
}

export interface NavProps {
  items: BottomTabItem[];
  value: string;
  onChange: (id: string) => void;
  label?: string;
}

/**
 * The merchant app's phone navigation: five tabs at most, 64 px tall,
 * the active tab's icon sits in a pill that slides in. On desktop the same
 * items render as a slim rail (`Rail`).
 */
export function BottomTabs({ items, value, onChange, label = "Main" }: NavProps): JSX.Element {
  return (
    <nav className="cr-bottomtabs" aria-label={label}>
      {items.map((t) => (
        <NavButton key={t.id} item={t} on={t.id === value} onClick={() => onChange(t.id)} />
      ))}
    </nav>
  );
}

export function Rail({ items, value, onChange, label = "Main" }: NavProps): JSX.Element {
  return (
    <nav className="cr-rail" aria-label={label}>
      {items.map((t) => (
        <NavButton key={t.id} item={t} on={t.id === value} onClick={() => onChange(t.id)} />
      ))}
    </nav>
  );
}

function NavButton({ item, on, onClick }: { item: BottomTabItem; on: boolean; onClick: () => void }) {
  return (
    <button type="button" className={on ? "cr-navbtn is-on" : "cr-navbtn"} aria-current={on ? "page" : undefined} onClick={onClick}>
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
    </button>
  );
}
