import type { ReactNode, TextareaHTMLAttributes } from "react";
import { Icon } from "@cral/ui/v2";
import "./form.css";

/**
 * The v2 field shell (`cr-field` classes) for a control v2's `Field` and
 * `Select` don't cover: a text area or a group of toggles (Phase 7 M10a).
 * The label is linked to the control, the message has its own id, and a
 * required row shows a mark the screen reader skips. A required text area
 * carries `aria-required`; a required group (where `aria-required` isn't
 * allowed) says "(required)" in its label, visually hidden. Not from a
 * preview screen: v2 tokens.
 */

/** The ids and ARIA a control inside a `FormRow` needs, so label and message are linked. */
export function rowAria(
  id: string,
  o: { required?: boolean | undefined; error?: string | undefined; hint?: string | undefined },
): { id: string; "aria-required"?: true; "aria-invalid"?: true; "aria-describedby"?: string } {
  return {
    id,
    ...(o.required ? { "aria-required": true as const } : {}),
    ...(o.error ? { "aria-invalid": true as const } : {}),
    ...(o.error || o.hint ? { "aria-describedby": `${id}-msg` } : {}),
  };
}

export function FormRow({
  id,
  label,
  required = false,
  hint,
  error,
  group = false,
  full = false,
  quietError = false,
  children,
}: {
  id: string;
  label: string;
  required?: boolean;
  hint?: string | undefined;
  error?: string | undefined;
  /** A set of toggles: the label names a `role="group"`, which the message describes. */
  group?: boolean;
  /** Spans the whole form row. */
  full?: boolean;
  /** The error isn't its own alert (a form's summary alert is); it stays linked by id. */
  quietError?: boolean;
  children: ReactNode;
}): JSX.Element {
  const cls = ["cr-field", error && "is-invalid", full && "m-form__full"].filter(Boolean).join(" ");
  const mark = required ? (
    <>
      <span className="m-form__req" aria-hidden="true">
        {" *"}
      </span>
      {group && <span className="cr-visually-hidden"> (required)</span>}
    </>
  ) : null;
  const msgId = error || hint ? `${id}-msg` : undefined;
  return (
    <div className={cls}>
      {group ? (
        <span className="cr-field__label" id={`${id}-label`}>
          {label}
          {mark}
        </span>
      ) : (
        <label className="cr-field__label" htmlFor={id} id={`${id}-label`}>
          {label}
          {mark}
        </label>
      )}
      {group ? (
        <div className="m-form__chips" role="group" id={id} aria-labelledby={`${id}-label`} aria-describedby={msgId}>
          {children}
        </div>
      ) : (
        children
      )}
      {error ? (
        <p className="cr-field__msg cr-field__msg--error" id={msgId} role={quietError ? undefined : "alert"}>
          <Icon name="alert" size={14} /> {error}
        </p>
      ) : hint ? (
        <p className="cr-field__msg" id={msgId}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** A labelled text area in the v2 shell. */
export function TextArea({
  id,
  label,
  required = false,
  hint,
  error,
  full = true,
  ...rest
}: Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "id" | "required"> & {
  id: string;
  label: string;
  required?: boolean;
  hint?: string | undefined;
  error?: string | undefined;
  full?: boolean;
}): JSX.Element {
  return (
    <FormRow id={id} label={label} required={required} hint={hint} error={error} full={full}>
      <textarea className="m-form__area" {...rest} {...rowAria(id, { required, error, hint })} />
    </FormRow>
  );
}
