import { Button, Field } from "@cral/ui/v2";
import { customerLegalUrl } from "../../lib/customer-site.js";
import { AuthShell } from "./AuthShell.js";
import { AuthNote, CodeField, PasswordField } from "./AuthFields.js";

/**
 * Create account on v2 (Phase 7 M10d): email and a password, then the
 * emailed code. Props only; `pages/CreateAccount.tsx` holds the state and
 * the calls.
 */

const FOOTER = { text: "Already have an account?", linkLabel: "Sign in", to: "/sign-in" };

export interface CreateAccountFormProps {
  email: string;
  pw: string;
  reveal: boolean;
  busy: boolean;
  online: boolean;
  error: string | null;
  onEmail: (v: string) => void;
  onPw: (v: string) => void;
  onReveal: () => void;
  onSubmit: () => void;
}

export function CreateAccountForm(p: CreateAccountFormProps): JSX.Element {
  return (
    <AuthShell
      panel="register"
      heading="Create your account"
      subheading="Email and a password to start. Your details and what you offer come next."
      error={p.error}
      offline={!p.online}
      footer={FOOTER}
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
          id="reg-pw"
          label="Password"
          value={p.pw}
          reveal={p.reveal}
          placeholder="At least 10 characters"
          autoComplete="new-password"
          onChange={p.onPw}
          onToggle={p.onReveal}
        />
        <Button type="submit" size="lg" block loading={p.busy} disabled={!p.online}>
          Create account
        </Button>
        <p className="m-auth__small">
          By creating an account you agree to the CRAL merchant{" "}
          <a href={customerLegalUrl()} target="_blank" rel="noreferrer">
            terms
          </a>{" "}
          and{" "}
          <a href={customerLegalUrl()} target="_blank" rel="noreferrer">
            privacy notice
          </a>
          .
        </p>
      </form>
    </AuthShell>
  );
}

export interface ConfirmEmailFormProps {
  email: string;
  code: string;
  busy: boolean;
  online: boolean;
  error: string | null;
  onCode: (v: string) => void;
  onSubmit: () => void;
  onResend: () => void;
  onChange: () => void;
}

export function ConfirmEmailForm(p: ConfirmEmailFormProps): JSX.Element {
  return (
    <AuthShell
      panel="register"
      heading="Confirm your email"
      subheading="Enter the six-digit code we sent. Then we'll start on your details."
      error={p.error}
      offline={!p.online}
      focusHeading
      footer={FOOTER}
    >
      <form
        className="m-auth__stack"
        onSubmit={(e) => {
          e.preventDefault();
          p.onSubmit();
        }}
      >
        <AuthNote
          action={
            <Button variant="ghost" size="sm" onClick={p.onChange}>
              Change
            </Button>
          }
        >
          Code sent to {p.email}
        </AuthNote>
        <CodeField id="reg-code" label="Six-digit code" value={p.code} onChange={p.onCode} />
        <Button type="submit" size="lg" block loading={p.busy} disabled={!p.online}>
          Verify and start setup
        </Button>
        <div className="m-auth__row">
          <span className="m-auth__small">It expires in ten minutes.</span>
          <Button variant="ghost" size="sm" disabled={!p.online || p.busy} onClick={p.onResend}>
            Resend code
          </Button>
        </div>
      </form>
    </AuthShell>
  );
}
