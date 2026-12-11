import { useState } from "react";
import { CodeInput } from "@cral/ui";
import { Button, Icon } from "@cral/ui/v2";
import { requestOtp, verifySignupOtp } from "../../lib/auth-api.js";
import { errorWords } from "../../lib/onboarding-view.js";
import "./onboarding.css";

/**
 * The "Verify your email" card on Review (PR H6 of
 * `docs/plans/hire-that-works.md`), on v2 since Phase 7 M10c2. Submit is
 * refused with `email_not_verified` until the sign-in email has passed a
 * code check, so nobody goes live on an address nobody has read. Reuses
 * the sign-up code pair (`/auth/otp/request` + `/auth/otp/verify`,
 * purpose `signup`), which flips `users.email_verified` - no new
 * endpoint. Not on the assist allowlist: Review hides this card under an
 * agent's assist. The code box is still v1's `CodeInput` (as Your
 * details' phone code, M10b2). Send, Confirm and Resend need the network,
 * so they are off offline. Not from a canvas or preview screen: v2 tokens.
 */
export function VerifyEmailCard({
  email,
  showError,
  online,
  onVerified,
}: {
  email: string;
  /** Submit was pressed while the email is unverified. */
  showError: boolean;
  online: boolean;
  onVerified: () => void;
}): JSX.Element {
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  // Which call is in flight, so only its button spins.
  const [busy, setBusy] = useState<"send" | "confirm" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [masked, setMasked] = useState("");

  async function send(): Promise<void> {
    setBusy("send");
    setError(null);
    try {
      const res = await requestOtp(email, "signup");
      setMasked(res.masked_destination);
      setSent(true);
    } catch (e) {
      setError(errorWords(e, "Couldn't send the code. Check your connection and try again."));
    } finally {
      setBusy(null);
    }
  }

  async function confirm(): Promise<void> {
    setBusy("confirm");
    setError(null);
    try {
      await verifySignupOtp(email, code.trim());
      onVerified();
    } catch (e) {
      setError(errorWords(e, "Couldn't check the code. Check your connection and try again."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className={`m-ob__card m-ob__card--stack m-ob-email${showError ? " is-invalid" : ""}`} aria-labelledby="m-ob-email-title">
      <h2 className="m-ob__card-title m-ob-email__title" id="m-ob-email-title">
        <Icon name="inbox" size={20} /> Verify your email
      </h2>
      <p className="m-ob__hint m-ob__hint--flush">
        We send booking requests and payout notices to {email || "your sign-in email"}. Confirm it with a code before you
        submit.
      </p>
      {!sent ? (
        <div className="m-ob__verify-row">
          <Button
            variant="secondary"
            size="sm"
            loading={busy === "send"}
            disabled={!online || !email}
            onClick={() => void send()}
          >
            Send code
          </Button>
        </div>
      ) : (
        <>
          <p className="m-ob__hint m-ob__hint--flush">Enter the 6-digit code we sent to {masked || email}.</p>
          <div className="m-ob__verify-row">
            <div className="m-ob__verify-code">
              <CodeInput label="Email code" value={code} onChange={setCode} autoFocus />
            </div>
            <Button
              size="sm"
              loading={busy === "confirm"}
              disabled={!online || code.length !== 6 || busy === "send"}
              onClick={() => void confirm()}
            >
              Confirm
            </Button>
            <Button
              variant="secondary"
              size="sm"
              loading={busy === "send"}
              disabled={!online || busy === "confirm"}
              onClick={() => void send()}
            >
              Resend
            </Button>
          </div>
        </>
      )}
      {!online && <p className="m-ob__verify-off">Sending or checking a code needs a connection.</p>}
      {error && (
        <p className="m-ob__verify-msg" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
