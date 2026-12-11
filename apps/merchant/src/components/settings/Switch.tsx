import "./settings.css";

/**
 * An on/off switch for Settings (Phase 7 M9b), props only: a native
 * checkbox with `role="switch"`, so the keyboard, the checked state and
 * the disabled state come from the browser. Each switch carries its own
 * accessible name ("Payout sent, SMS"); a locked one is disabled and
 * described by the words that say why. 44 px target, visible focus. Not
 * from a canvas file: v2 tokens.
 */
export function Switch({
  checked,
  label,
  onChange,
  disabled,
  describedBy,
  busy,
}: {
  checked: boolean;
  /** The accessible name, e.g. "Payout sent, SMS". */
  label: string;
  onChange: (next: boolean) => void;
  disabled?: boolean | undefined;
  /** Id of the words that explain a locked or unavailable switch. */
  describedBy?: string | undefined;
  busy?: boolean | undefined;
}): JSX.Element {
  return (
    <label className="m-set-switch">
      <input
        type="checkbox"
        role="switch"
        className="m-set-switch__input"
        checked={checked}
        disabled={disabled}
        aria-label={label}
        aria-describedby={describedBy}
        aria-busy={busy || undefined}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="m-set-switch__track" aria-hidden="true">
        <span className="m-set-switch__knob" />
      </span>
    </label>
  );
}
