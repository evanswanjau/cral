import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Icon, type IconName } from "./icons.js";

export interface ChipProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  selected?: boolean;
  /** Shown in the leading slot while not selected; an empty ring otherwise. */
  icon?: IconName | undefined;
  children: ReactNode;
}

/**
 * A filter chip: a toggle button (`aria-pressed`). The leading slot is
 * always there - the icon (or an empty ring) turns into a check when
 * selected - so the chip never changes width and the row never jitters,
 * and the state never rests on colour alone.
 */
export function Chip({ selected = false, icon, children, className, type = "button", ...rest }: ChipProps): JSX.Element {
  return (
    <button
      type={type}
      aria-pressed={selected}
      className={["cr-chip", selected && "is-selected", className].filter(Boolean).join(" ")}
      {...rest}
    >
      <span className="cr-chip__slot" aria-hidden="true">
        <span className="cr-chip__idle">{icon ? <Icon name={icon} size={16} /> : <span className="cr-chip__ring" />}</span>
        <span className="cr-chip__on">
          <Icon name="check" size={16} />
        </span>
      </span>
      <span>{children}</span>
    </button>
  );
}

/** A row of chips that scrolls sideways on a phone, with faded edges. */
export function ChipRow({ label, children }: { label: string; children: ReactNode }): JSX.Element {
  return (
    <div className="cr-chiprow" role="group" aria-label={label}>
      <div className="cr-chiprow__track">{children}</div>
    </div>
  );
}
