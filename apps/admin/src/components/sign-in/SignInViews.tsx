import { useEffect, useRef, type ReactNode } from "react";
import { CodeInput } from "@cral/ui";
import { Button, Field, Icon } from "@cral/ui/v2";
import { OFFLINE_WORDS, codeSentWords } from "../../lib/sign-in-view.js";

/**
 * Ops sign-in on v2 (Phase 7 O4b): the password step and the code step.
 * Props only; `pages/SignIn.tsx` holds the state and the calls. Not from
 * a canvas or preview screen: v2 components and tokens, classes
 * `ops-signin*` in `apps/admin/src/index.css`.
 */

/** Mounts with each failure (the page clears the last one first), and takes focus then unless told not to. */
function Alert({ takeFocus, children }: { takeFocus: boolean; children: string }): JSX.Element {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (takeFocus) ref.current?.focus();
    // On mount only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
  focusHeading = false,
  focusAlert = true,
  onSubmit,
  children,
}: {
  heading: string;
  sub: string;
  /** Why the last session ended. */
  note?: string | null;
  error: string | null;
  online: boolean;
  /** Back from the code step: focus the heading, unless an alert takes it. Never on a first load. */
  focusHeading?: boolean;
  /** Off when something else takes focus (a wrong code: the code boxes). */
  focusAlert?: boolean;
  onSubmit: () => void;
  children: ReactNode;
}): JSX.Element {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focusHeading && !error) headingRef.current?.focus();
    // On mount only: each step is its own mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="cr-app ops-signin">
      <main className="ops-signin__card">
        <div className="ops-signin__brand">
          <img src="/logo.png" alt="Cruz Ride Auto Limited" />
          <span>Admin console</span>
        </div>
        <h1 className="cr-title ops-signin__title" ref={headingRef} tabIndex={-1}>
          {heading}
        </h1>
        <p className="ops-signin__sub">{sub}</p>
        {note && !error ? (
          <p className="ops-signin__note" role="status">
            {note}
          </p>
        ) : null}
        {error ? <Alert takeFocus={focusAlert}>{error}</Alert> : null}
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
  returned: boolean;
  onEmail: (v: string) => void;
  onPassword: (v: string) => void;
  onReveal: () => void;
  onSubmit: () => void;
}

export function PasswordStep(p: PasswordStepProps): JSX.Element {
  return (
    <Shell
      heading="Sign in"
      sub="Ops access is staff only. A code is texted to your phone after your password."
      note={p.note}
      error={p.error}
      online={p.online}
      focusHeading={p.returned}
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
        Continue
      </Button>
    </Shell>
  );
}

export interface CodeStepProps {
  masked: string;
  code: string;
  wrongCode: boolean;
  busy: boolean;
  online: boolean;
  error: string | null;
  onCode: (v: string) => void;
  onSubmit: () => void;
  onStartOver: () => void;
}

/**
 * The texted code. Focus starts in the first box, as v1's did, and goes
 * back there after a wrong code (the alert is read out). There is no resend call for Ops: starting over is what texts a new code.
 */
export function CodeStep(p: CodeStepProps): JSX.Element {
  const boxes = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (p.wrongCode) boxes.current?.querySelector("input")?.focus();
  }, [p.wrongCode]);
  return (
    <Shell
      heading="Enter your code"
      sub={codeSentWords(p.masked)}
      error={p.error}
      online={p.online}
      focusAlert={!p.wrongCode}
      onSubmit={p.onSubmit}
    >
      <div className="cr-field">
        <label className="cr-field__label" htmlFor="ops-code">
          Sign-in code
        </label>
        <div className="ops-signin__code" ref={boxes}>
          <CodeInput id="ops-code" label="Sign-in code" value={p.code} onChange={p.onCode} invalid={p.wrongCode} autoFocus />
        </div>
      </div>
      <Button type="submit" size="lg" block loading={p.busy} disabled={p.code.length !== 6}>
        Sign in
      </Button>
      <div className="ops-signin__again">
        <span>No text? Start over to get a new code.</span>
        <Button variant="ghost" onClick={p.onStartOver}>
          Start over
        </Button>
      </div>
    </Shell>
  );
}
