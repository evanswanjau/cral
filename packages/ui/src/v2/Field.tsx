import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";
import { Icon, type IconName } from "./icons.js";

interface FieldShellProps {
  label: string;
  icon?: IconName | undefined;
  hint?: string | undefined;
  error?: string | undefined;
  /** The error isn't announced on its own (a form's summary alert is); it stays linked to the control. */
  quietError?: boolean | undefined;
  id: string;
  children: ReactNode;
}

function FieldShell({ label, icon, hint, error, quietError, id, children }: FieldShellProps) {
  return (
    <div className={error ? "cr-field is-invalid" : "cr-field"}>
      <label className="cr-field__label" htmlFor={id}>
        {label}
      </label>
      <div className="cr-field__box">
        {icon && <Icon name={icon} size={18} className="cr-field__icon" />}
        {children}
      </div>
      {error ? (
        <p className="cr-field__msg cr-field__msg--error" id={`${id}-msg`} role={quietError ? undefined : "alert"}>
          <Icon name="alert" size={14} /> {error}
        </p>
      ) : hint ? (
        <p className="cr-field__msg" id={`${id}-msg`}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "id"> {
  label: string;
  icon?: IconName | undefined;
  hint?: string | undefined;
  error?: string | undefined;
  /** See `FieldShell`: the error isn't its own alert (default off, so it is). */
  quietError?: boolean | undefined;
  id?: string;
}

/** A labelled text input, 48 px tall, label above (never placeholder-only). */
export function Field({ label, icon, hint, error, quietError, id, className, ...rest }: FieldProps): JSX.Element {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <FieldShell label={label} icon={icon} hint={hint} error={error} quietError={quietError} id={fid}>
      <input
        id={fid}
        className={["cr-field__input", className].filter(Boolean).join(" ")}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || hint ? `${fid}-msg` : undefined}
        {...rest}
      />
    </FieldShell>
  );
}

/** A native date picker in the same shell: the phone's own picker, no library. */
export function DateField(props: Omit<FieldProps, "type">): JSX.Element {
  return <Field type="date" icon="calendar" {...props} />;
}

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "id"> {
  label: string;
  icon?: IconName | undefined;
  hint?: string | undefined;
  error?: string | undefined;
  /** See `FieldShell`. */
  quietError?: boolean | undefined;
  id?: string;
  options: { value: string; label: string }[];
}

/** A native select in the field shell, with its own chevron. */
export function Select({ label, icon, hint, error, quietError, id, options, className, ...rest }: SelectProps): JSX.Element {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <FieldShell label={label} icon={icon} hint={hint} error={error} quietError={quietError} id={fid}>
      <select
        id={fid}
        className={["cr-field__input cr-field__select", className].filter(Boolean).join(" ")}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || hint ? `${fid}-msg` : undefined}
        {...rest}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <Icon name="chevron-down" size={18} className="cr-field__chev" />
    </FieldShell>
  );
}
