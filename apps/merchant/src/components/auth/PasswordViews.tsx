import { Link } from "react-router-dom";
import { Button, Field } from "@cral/ui/v2";
import { customerLegalUrl } from "../../lib/customer-site.js";
import { revokedWords } from "../../lib/auth-view.js";
import { AuthShell } from "./AuthShell.js";
import { AuthNote, PasswordField } from "./AuthFields.js";

/**
 * Forgot and reset password on v2 (Phase 7 M10d). No canvas file exists
 * for these screens. Props only; `pages/ForgotPassword.tsx` and
 * `pages/ResetPassword.tsx` hold the state and the calls.
 */

const BACK = { text: "Remembered it?", linkLabel: "Back to sign in", to: "/sign-in" };

export function ForgotForm({
  email,
  busy,
  online,
  error = null,
  returned = false,
  onEmail,
  onSubmit,
}: {
  email: string;
  busy: boolean;
  online: boolean;
  /** Only when the request never reached CRAL (`forgotOutcome`). */
  error?: string | null;
  /** Back from "Check your email": focus the heading. */
  returned?: boolean;
  onEmail: (v: string) => void;
  onSubmit: () => void;
}): JSX.Element {
  return (
    <AuthShell
      heading="Forgot your password?"
      subheading="Give us the email on your merchant account and we'll send you a way back in."
      error={error}
      offline={!online}
      focusHeading={returned}
      footer={BACK}
    >
      <form
        className="m-auth__stack"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        <Field
          id="email"
          label="Email address"
          hint="We'll email you a link."
          type="email"
          value={email}
          onChange={(e) => onEmail(e.target.value)}
          placeholder="you@company.co.ke"
          autoComplete="email"
          autoFocus
        />
        <Button type="submit" size="lg" block loading={busy} disabled={!online}>
          Send me a way back in
        </Button>
      </form>
    </AuthShell>
  );
}

/** The same whether or not the account exists (the API never says). */
export function ForgotSent({ email, onAnother }: { email: string; onAnother: () => void }): JSX.Element {
  return (
    <AuthShell
      heading="Check your email"
      subheading="If that account exists, we've sent it a way back in."
      footer={BACK}
      focusHeading
    >
      <div className="m-auth__stack">
        <AuthNote>Sent to {email} if it has a CRAL account</AuthNote>
        <p className="m-auth__text">Open the link in that email to choose a new password. It expires in thirty minutes.</p>
        <div className="m-auth__row">
          <span className="m-auth__small">Nothing arrived?</span>
          <Button variant="ghost" size="sm" onClick={onAnother}>
            Try another email
          </Button>
        </div>
      </div>
    </AuthShell>
  );
}

export function ResetChecking(): JSX.Element {
  return (
    <AuthShell heading="Checking your link" subheading="One moment.">
      <div className="m-auth__stack" aria-busy="true">
        <AuthNote>Making sure this link is still good</AuthNote>
      </div>
    </AuthShell>
  );
}

/**
 * The link check couldn't reach CRAL (no network, or a 5xx), or hasn't
 * run because the device is offline. Says nothing about the link itself.
 */
export function ResetRetry({ online, onRetry }: { online: boolean; onRetry: () => void }): JSX.Element {
  return (
    <AuthShell
      heading="Couldn't check this link"
      subheading="CRAL couldn't be reached to check your link. It may still be good."
      offline={!online}
      footer={BACK}
      focusHeading
    >
      <div className="m-auth__stack">
        <Button size="lg" block disabled={!online} onClick={onRetry}>
          Try again
        </Button>
      </div>
    </AuthShell>
  );
}

export function ResetExpired({ focusHeading = false }: { focusHeading?: boolean }): JSX.Element {
  return (
    <AuthShell
      heading="This link has expired"
      subheading="Reset links are short-lived on purpose. Ask for a new one and you'll be straight back in."
      footer={BACK}
      focusHeading={focusHeading}
    >
      <div className="m-auth__stack">
        <Link to="/forgot-password" className="cr-btn cr-btn--primary cr-btn--lg cr-btn--block">
          <span className="cr-btn__face">
            <span className="cr-btn__label">Send me a new one</span>
          </span>
        </Link>
      </div>
    </AuthShell>
  );
}

export interface ResetFormProps {
  invite: boolean;
  masked: string | null;
  pw: string;
  reveal: boolean;
  busy: boolean;
  online: boolean;
  error: string | null;
  onPw: (v: string) => void;
  onReveal: () => void;
  onSubmit: () => void;
}

export function ResetForm(p: ResetFormProps): JSX.Element {
  const subheading = p.invite
    ? `A CRAL agent started your merchant account${p.masked ? ` for ${p.masked}` : ""}. Choose a password to finish setting up.`
    : p.masked
      ? `Setting a new password for ${p.masked}.`
      : "Pick something new.";
  return (
    <AuthShell
      heading={p.invite ? "Set your password" : "Choose a new password"}
      subheading={subheading}
      error={p.error}
      offline={!p.online}
      footer={p.invite ? { text: "Already set one?", linkLabel: "Sign in", to: "/sign-in" } : BACK}
    >
      <form
        className="m-auth__stack"
        onSubmit={(e) => {
          e.preventDefault();
          p.onSubmit();
        }}
      >
        <PasswordField
          id="new-pw"
          label={p.invite ? "Password" : "New password"}
          hint="Ten characters or more, and not one you've used on a site that's been breached."
          value={p.pw}
          reveal={p.reveal}
          placeholder="At least 10 characters"
          autoComplete="new-password"
          onChange={p.onPw}
          onToggle={p.onReveal}
        />
        <Button type="submit" size="lg" block loading={p.busy} disabled={!p.online}>
          {p.invite ? "Set password" : "Save new password"}
        </Button>
        {p.invite ? (
          <p className="m-auth__small">
            Only you know this password - nobody from CRAL will ever ask for it. By setting it you agree to the CRAL
            merchant{" "}
            <a href={customerLegalUrl()} target="_blank" rel="noreferrer">
              terms
            </a>{" "}
            and{" "}
            <a href={customerLegalUrl()} target="_blank" rel="noreferrer">
              privacy notice
            </a>
            .
          </p>
        ) : (
          <p className="m-auth__small">Setting a new password signs you out on every other device.</p>
        )}
      </form>
    </AuthShell>
  );
}

export function ResetDone({
  invite,
  revoked,
  onSignIn,
}: {
  invite: boolean;
  revoked: number;
  onSignIn: () => void;
}): JSX.Element {
  if (invite) {
    return (
      <AuthShell
        heading="Your password is set"
        subheading="Sign in with your email and new password to finish setting up your account."
        focusHeading
      >
        <div className="m-auth__stack">
          <Button size="lg" block onClick={onSignIn}>
            Sign in
          </Button>
        </div>
      </AuthShell>
    );
  }
  return (
    <AuthShell
      heading="Password changed"
      subheading="You're all set. Use your new password to sign in."
      footer={{ text: "Ready?", linkLabel: "Go to sign in", to: "/sign-in" }}
      focusHeading
    >
      <div className="m-auth__stack">
        <AuthNote>{revokedWords(revoked)}</AuthNote>
        <p className="m-auth__text">
          Anyone still signed in on another phone or laptop has been signed out, so a stolen session can't outlive the
          reset.
        </p>
        <Button size="lg" block onClick={onSignIn}>
          Sign in
        </Button>
      </div>
    </AuthShell>
  );
}
