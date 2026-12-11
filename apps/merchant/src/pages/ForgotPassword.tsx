import { useState } from "react";
import { useOnline } from "@cral/ui/v2";
import { ForgotForm, ForgotSent } from "../components/auth/PasswordViews.js";
import { forgotPassword } from "../lib/auth-api.js";
import { FORGOT_RETRY_WORDS, forgotOutcome } from "../lib/auth-view.js";
import { usePageTitle } from "../lib/use-page-title.js";

/**
 * Forgot password, on v2 since Phase 7 M10d
 * (`components/auth/PasswordViews.tsx`). No canvas file exists for this
 * screen.
 *
 * Email only, matching sign-in and sign-up: the account's identity is its
 * email address, so the way back in is always an emailed link.
 *
 * The response is deliberately identical whether or not the account exists
 * (spec §6: always 202, never reveal enumeration), so the confirmation copy
 * is conditional-free and any API answer, a 4xx included, shows it
 * (`forgotOutcome`). Only a request that never reached CRAL stays on the
 * form with a retry line.
 */
export function ForgotPassword(): JSX.Element {
  usePageTitle("Reset your password");
  const online = useOnline();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [returned, setReturned] = useState(false);

  async function submit() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await forgotPassword(email.trim());
      setSent(true);
    } catch (err) {
      if (forgotOutcome(err) === "sent") setSent(true);
      else setError(FORGOT_RETRY_WORDS);
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <ForgotSent
        email={email.trim()}
        onAnother={() => {
          setSent(false);
          setReturned(true);
        }}
      />
    );
  }

  return (
    <ForgotForm
      email={email}
      busy={busy}
      online={online}
      error={error}
      returned={returned}
      onEmail={setEmail}
      onSubmit={() => void submit()}
    />
  );
}
