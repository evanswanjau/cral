import { useId, type TextareaHTMLAttributes } from "react";
import { Icon } from "@cral/ui/v2";
import "./garage.css";

/**
 * A labelled textarea in the v2 field shell (`cr-field`), which has no
 * multi-line field of its own (Phase 7 C7a). Label above, error under it
 * with its glyph, as `Field` does.
 */
export function TextArea({
  label,
  hint,
  error,
  id,
  ...rest
}: Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "id"> & { label: string; hint?: string | undefined; error?: string | undefined; id?: string }): JSX.Element {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <div className={`cral-gar-area ${error ? "cr-field is-invalid" : "cr-field"}`}>
      <label className="cr-field__label" htmlFor={fid}>
        {label}
      </label>
      <div className="cr-field__box">
        <textarea id={fid} className="cr-field__input" aria-invalid={error ? true : undefined} aria-describedby={error || hint ? `${fid}-msg` : undefined} {...rest} />
      </div>
      {error ? (
        <p className="cr-field__msg cr-field__msg--error" id={`${fid}-msg`} role="alert">
          <Icon name="alert" size={14} /> {error}
        </p>
      ) : hint ? (
        <p className="cr-field__msg" id={`${fid}-msg`}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}
