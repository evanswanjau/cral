import "./form.css";

/**
 * An on/off row (Phase 7 M10a2): a native checkbox inside its label, a
 * title and a line under it, 44 px tall at least. The title names the
 * checkbox and the line describes it. A plain checkbox, not
 * `role="switch"`: it is drawn as a checkbox, not a track and thumb. Not from a
 * canvas or preview screen: v2 tokens, the vehicle sheets' toggle idiom.
 */
export function Switch({
  id,
  label,
  sub,
  on,
  onToggle,
  disabled = false,
}: {
  id: string;
  label: string;
  sub: string;
  on: boolean;
  onToggle: () => void;
  disabled?: boolean;
}): JSX.Element {
  return (
    <label className="m-form__switch" htmlFor={id}>
      <span>
        <span className="m-form__switch-title" id={`${id}-title`}>
          {label}
        </span>
        <span className="m-form__switch-sub" id={`${id}-sub`}>
          {sub}
        </span>
      </span>
      <input
        id={id}
        type="checkbox"
        checked={on}
        onChange={onToggle}
        disabled={disabled}
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-sub`}
      />
    </label>
  );
}
