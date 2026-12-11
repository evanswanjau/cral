import type { ReactNode } from "react";
import { CodeInput } from "@cral/ui";
import "./auth.css";

/**
 * The auth pages' own fields on v2 (Phase 7 M10d), in the v2 `cr-field`
 * shell. Props only. The plain email field is v2's `Field`.
 */

/** A password with Show / Hide inside the box. `autoComplete` is the page's (current or new password). */
export function PasswordField({
  id,
  label,
  value,
  reveal,
  hint,
  placeholder,
  autoComplete,
  onChange,
  onToggle,
}: {
  id: string;
  label: string;
  value: string;
  reveal: boolean;
  hint?: string | undefined;
  placeholder: string;
  autoComplete: "current-password" | "new-password";
  onChange: (v: string) => void;
  onToggle: () => void;
}): JSX.Element {
  return (
    <div className="cr-field">
      <label className="cr-field__label" htmlFor={id}>
        {label}
      </label>
      <div className="cr-field__box">
        <input
          id={id}
          className="cr-field__input"
          type={reveal ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          autoComplete={autoComplete}
          aria-describedby={hint ? `${id}-msg` : undefined}
        />
        <button
          type="button"
          className="m-auth__toggle"
          onClick={onToggle}
          aria-controls={id}
          aria-label={reveal ? "Hide password" : "Show password"}
        >
          {reveal ? "Hide" : "Show"}
        </button>
      </div>
      {hint ? (
        <p className="cr-field__msg" id={`${id}-msg`}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/**
 * A six-digit code: v1's shared `CodeInput` (one box per digit, the
 * first `autocomplete="one-time-code"`, every box `inputMode="numeric"`),
 * with a real label on the first box. No autofocus: the view's heading
 * takes focus on the step change, and the code box is next.
 */
export function CodeField({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
}): JSX.Element {
  return (
    <div className="cr-field">
      <label className="cr-field__label" htmlFor={id}>
        {label}
      </label>
      <div className="m-auth__code">
        <CodeInput id={id} label={label} value={value} onChange={onChange} />
      </div>
    </div>
  );
}

/** "Keep me signed in": a real checkbox, sent as `remember` with the sign-in. */
export function RememberCheck({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }): JSX.Element {
  return (
    <label className="m-auth__check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>Keep me signed in</span>
    </label>
  );
}

/** A blue note ("Code sent to ..."), with an optional action on the right. */
export function AuthNote({ children, action }: { children: ReactNode; action?: ReactNode }): JSX.Element {
  return (
    <div className="m-auth__note">
      <span>{children}</span>
      {action}
    </div>
  );
}
