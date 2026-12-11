import { Link } from "react-router-dom";
import { Button, Field } from "@cral/ui/v2";
import { whatsappLink } from "../../lib/support.js";
import { twoFactorWords, type Challenge } from "../../lib/auth-view.js";
import { AuthShell } from "./AuthShell.js";
import { CodeField, PasswordField, RememberCheck } from "./AuthFields.js";

/**
 * Sign in on v2 (Phase 7 M10d): the password form and the 2FA code step.
 * Props only; `pages/SignIn.tsx` holds the state and the calls.
 */

export interface SignInFormProps {
  email: string;
  pw: string;
  reveal: boolean;
  remember: boolean;
  busy: boolean;
  online: boolean;
  error: string | null;
  /** Back from the 2FA step: focus the heading. */
  returned?: boolean;
  onEmail: (v: string) => void;
  onPw: (v: string) => void;
  onReveal: () => void;
  onRemember: (v: boolean) => void;
  onSubmit: () => void;
}

export function SignInForm(p: SignInFormProps): JSX.Element {
  return (
    <AuthShell
      heading="Sign in"
      subheading="Karibu tena. Use the email and password on your merchant account."
      error={p.error}
      offline={!p.online}
      focusHeading={p.returned}
      footer={{ text: "New to CRAL?", linkLabel: "Register instead", to: "/create-account" }}
    >
      <form
        className="m-auth__stack"
        onSubmit={(e) => {
          e.preventDefault();
          p.onSubmit();
        }}
      >
        <Field
          id="email"
          label="Email address"
          type="email"
          value={p.email}
          onChange={(e) => p.onEmail(e.target.value)}
          placeholder="you@company.co.ke"
          autoComplete="email"
        />
        <PasswordField
          id="pw"
          label="Password"
          value={p.pw}
          reveal={p.reveal}
          placeholder="Your password"
          autoComplete="current-password"
          onChange={p.onPw}
          onToggle={p.onReveal}
        />
        <div className="m-auth__row">
          <RememberCheck checked={p.remember} onChange={p.onRemember} />
          <Link to="/forgot-password" className="m-auth__link">
            Forgot password?
          </Link>
        </div>
        <Button type="submit" size="lg" block loading={p.busy} disabled={!p.online}>
          Sign in
        </Button>
      </form>
    </AuthShell>
  );
}

export interface TwoFactorFormProps {
  challenge: Challenge;
  code: string;
  busy: boolean;
  resending: boolean;
  online: boolean;
  error: string | null;
  resentNote: string | null;
  onCode: (v: string) => void;
  onSubmit: () => void;
  onResend: (channel: "sms" | "email") => void;
  onStartOver: () => void;
}

export function TwoFactorForm(p: TwoFactorFormProps): JSX.Element {
  const words = twoFactorWords(p.challenge);
  return (
    <AuthShell heading={words.heading} subheading={words.subheading} error={p.error} offline={!p.online} focusHeading>
      <form
        className="m-auth__stack"
        onSubmit={(e) => {
          e.preventDefault();
          p.onSubmit();
        }}
      >
        <CodeField id="code" label="Sign-in code" value={p.code} onChange={p.onCode} />
        <Button
          type="submit"
          size="lg"
          block
          loading={p.busy}
          disabled={!p.online || p.code.trim().length !== 6}
        >
          Finish signing in
        </Button>

        {p.resentNote ? <p className="m-auth__small">{p.resentNote}</p> : null}
        <div className="m-auth__actions">
          <Button variant="ghost" size="sm" disabled={!p.online || p.resending || p.busy} onClick={() => p.onResend("sms")}>
            Resend text
          </Button>
          <Button variant="ghost" size="sm" disabled={!p.online || p.resending || p.busy} onClick={() => p.onResend("email")}>
            Email me the code instead
          </Button>
        </div>
        <p className="m-auth__small">
          Still not getting it?{" "}
          <a href={whatsappLink("Hi CRAL - I'm not getting my sign-in code")} target="_blank" rel="noreferrer">
            Chat with CRAL support on WhatsApp
          </a>
          .
        </p>
        <div className="m-auth__actions">
          <Button variant="secondary" size="sm" onClick={p.onStartOver}>
            Start over
          </Button>
        </div>
      </form>
    </AuthShell>
  );
}
