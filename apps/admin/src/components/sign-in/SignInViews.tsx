import { useEffect, useRef, type ReactNode } from "react";
import { Button, Field, Icon } from "@cral/ui/v2";
import { OFFLINE_WORDS } from "../../lib/sign-in-view.js";

/**
 * Portal sign-in on v2 (Phase 7 O4b): email and password, one step.
 * Props only; `pages/SignIn.tsx` holds the state and the call. Not from
 * a canvas or preview screen: v2 components and tokens, classes
 * `ops-signin*` in `apps/admin/src/index.css`.
 */

/** Mounts with each failure (the page clears the last one first), and takes focus then. */
function Alert({ children }: { children: string }): JSX.Element {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return (
    <p className="ops-signin__alert" role="alert" ref={ref} tabIndex={-1}>
      <Icon name="alert" size={18} />
      <span>{children}</span>
    </p>
  );
}

function Shell({
  heading,
  sub,
  note = null,
  error,
  online,
  onSubmit,
  children,
}: {
  heading: string;
  sub: string;
  /** Why the last session ended. */
  note?: string | null;
  error: string | null;
  online: boolean;
  onSubmit: () => void;
  children: ReactNode;
}): JSX.Element {
  return (
    <div className="cr-app ops-signin">
      <main className="ops-signin__card">
        <div className="ops-signin__brand">
          <img src="/logo.png" alt="Cruz Ride Auto Limited" />
          <span>Portal</span>
        </div>
        <h1 className="cr-title ops-signin__title">{heading}</h1>
        <p className="ops-signin__sub">{sub}</p>
        {note && !error ? (
          <p className="ops-signin__note" role="status">
            {note}
          </p>
        ) : null}
        {error ? <Alert>{error}</Alert> : null}
        <form
          className="ops-signin__form"
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit();
          }}
        >
          {children}
        </form>
        {online ? null : (
          <p className="ops-signin__note" role="status">
            {OFFLINE_WORDS}
          </p>
        )}
      </main>
    </div>
  );
}

export interface PasswordStepProps {
  email: string;
  password: string;
  reveal: boolean;
  busy: boolean;
  online: boolean;
  error: string | null;
  note: string | null;
  onEmail: (v: string) => void;
  onPassword: (v: string) => void;
  onReveal: () => void;
  onSubmit: () => void;
}

export function PasswordStep(p: PasswordStepProps): JSX.Element {
  return (
    <Shell
      heading="Sign in"
      sub="Portal access is staff only."
      note={p.note}
      error={p.error}
      online={p.online}
      onSubmit={p.onSubmit}
    >
      <Field
        id="ops-email"
        label="Email"
        type="email"
        autoComplete="username"
        value={p.email}
        onChange={(e) => p.onEmail(e.target.value)}
        placeholder="you@cruzrideauto.co.ke"
      />
      <div className="cr-field">
        <label className="cr-field__label" htmlFor="ops-password">
          Password
        </label>
        <div className="cr-field__box">
          <input
            id="ops-password"
            className="cr-field__input"
            type={p.reveal ? "text" : "password"}
            autoComplete="current-password"
            value={p.password}
            onChange={(e) => p.onPassword(e.target.value)}
            placeholder="Your password"
          />
          <button
            type="button"
            className="ops-signin__toggle"
            onClick={p.onReveal}
            aria-controls="ops-password"
            aria-label={p.reveal ? "Hide password" : "Show password"}
          >
            {p.reveal ? "Hide" : "Show"}
          </button>
        </div>
      </div>
      <Button type="submit" size="lg" block loading={p.busy} disabled={!p.email || !p.password}>
        Sign in
      </Button>
    </Shell>
  );
}
