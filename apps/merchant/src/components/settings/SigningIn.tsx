import { Link } from "react-router-dom";
import { Button, ErrorState, Field, Skeleton } from "@cral/ui/v2";
import type { TwoFactorState } from "../../lib/auth-api.js";
import { PASSWORD_HINT, canToggleTwoFactor, passwordReady, twoFactorWords } from "../../lib/security-view.js";
import { Switch } from "./Switch.js";
import "../vehicles/vehicles.css";
import "./settings.css";

export interface PasswordForm {
  open: boolean;
  current: string;
  next: string;
  /** The API's words for the field it names (`current_password` on a wrong password, else the new one). */
  error: { field: "current" | "next"; message: string } | null;
  saving: boolean;
}

/**
 * Settings -> Security's "Signing in" card (Phase 7 M9b), props only: the
 * password change (`POST /auth/password/change`, the API's 10-character
 * minimum) and the SMS code at sign-in switch. The 2FA line names only
 * `GET /auth/2fa`'s masked number. Without a verified phone the switch is
 * off and links to the profile tab. Not from a canvas file: v2 tokens.
 */
export function SigningIn({
  password,
  twoFactor,
  twoFactorLoading,
  twoFactorFailed,
  twoFactorBusy,
  phoneVerified,
  profileTab,
  online,
  onPasswordOpen,
  onPasswordCancel,
  onCurrent,
  onNext,
  onPasswordSubmit,
  onTwoFactorToggle,
  onTwoFactorRetry,
}: {
  password: PasswordForm;
  twoFactor: TwoFactorState | undefined;
  twoFactorLoading: boolean;
  twoFactorFailed: boolean;
  twoFactorBusy: boolean;
  phoneVerified: boolean;
  /** "My profile" or "Business": where the phone is verified. */
  profileTab: string;
  online: boolean;
  onPasswordOpen: () => void;
  onPasswordCancel: () => void;
  onCurrent: (v: string) => void;
  onNext: (v: string) => void;
  onPasswordSubmit: () => void;
  onTwoFactorToggle: () => void;
  onTwoFactorRetry: () => void;
}): JSX.Element {
  const ready = passwordReady(password.current, password.next);
  let twoFa: JSX.Element;
  if (!twoFactor) {
    if (twoFactorFailed && online) {
      twoFa = <ErrorState title="This setting didn't load" onRetry={onTwoFactorRetry} />;
    } else if (twoFactorLoading) {
      twoFa = <Skeleton h={44} r={10} />;
    } else {
      twoFa = <p className="m-vh__muted">You're offline. This setting loads when you're back.</p>;
    }
  } else {
    const words = twoFactorWords(twoFactor, phoneVerified);
    twoFa = (
      <div className="m-set-line">
        <div className="m-set-line__main">
          <p className="m-set-line__title" id="m-set-2fa-title">
            SMS code at sign-in
          </p>
          <p className="m-set-line__sub" id="m-set-2fa-words">
            {words.line}{" "}
            {words.verifyFirst && (
              <Link className="m-set-link" to="/settings?tab=business">
                Verify it on the {profileTab} tab
              </Link>
            )}
          </p>
        </div>
        <Switch
          checked={twoFactor.enabled}
          label="SMS code at sign-in"
          describedBy="m-set-2fa-words"
          busy={twoFactorBusy}
          disabled={!online || twoFactorBusy || !canToggleTwoFactor(twoFactor.enabled, phoneVerified)}
          onChange={() => onTwoFactorToggle()}
        />
      </div>
    );
  }

  return (
    <section className="m-vh-card" aria-labelledby="m-set-signin">
      <h2 className="m-vh-card__title" id="m-set-signin">
        Signing in
      </h2>
      <div className="m-set-line">
        <div className="m-set-line__main">
          <p className="m-set-line__title">Password</p>
          {/* Once: here while closed, under the new-password field while open. */}
          {!password.open && <p className="m-set-line__sub">{PASSWORD_HINT}</p>}
        </div>
        {!password.open && (
          <Button variant="secondary" size="sm" onClick={onPasswordOpen}>
            Change password
          </Button>
        )}
      </div>
      {password.open && (
        <form
          className="m-set-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (ready && online && !password.saving) onPasswordSubmit();
          }}
        >
          <Field
            label="Current password"
            type="password"
            autoComplete="current-password"
            value={password.current}
            error={password.error?.field === "current" ? password.error.message : undefined}
            onChange={(e) => onCurrent(e.target.value)}
          />
          <Field
            label="New password"
            type="password"
            autoComplete="new-password"
            value={password.next}
            hint={PASSWORD_HINT}
            error={password.error?.field === "next" ? password.error.message : undefined}
            onChange={(e) => onNext(e.target.value)}
          />
          <div className="m-vh__foot">
            <Button type="submit" loading={password.saving} disabled={!ready || !online}>
              Update password
            </Button>
            <Button variant="ghost" disabled={password.saving} onClick={onPasswordCancel}>
              Cancel
            </Button>
          </div>
          {!online && <p className="m-vh__muted">You're offline. You can change it when you're back.</p>}
        </form>
      )}
      <div className="m-set-divider" />
      {twoFa}
    </section>
  );
}

/**
 * The 2FA-off sheet's body: the password only (`DELETE /auth/2fa
 * {password}`, never a code), a form so Enter submits with the same
 * guards as the button. On a failure the page keeps the sheet open,
 * puts the API's words here and clears the password.
 */
export function TwoFactorOffForm({
  password,
  error,
  canSubmit,
  onPassword,
  onSubmit,
}: {
  password: string;
  error: string | null;
  /** The sheet's own guards: online, a password typed, no call running. */
  canSubmit: boolean;
  onPassword: (v: string) => void;
  onSubmit: () => void;
}): JSX.Element {
  return (
    <form
      className="m-vh-sheet"
      onSubmit={(e) => {
        e.preventDefault();
        if (canSubmit) onSubmit();
      }}
    >
      <p>Sign-in will ask for your password only. Enter it to turn the code off.</p>
      <Field
        label="Password"
        type="password"
        autoComplete="current-password"
        value={password}
        error={error ?? undefined}
        onChange={(e) => onPassword(e.target.value)}
      />
    </form>
  );
}
