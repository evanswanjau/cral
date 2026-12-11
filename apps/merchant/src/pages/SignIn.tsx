import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useOnline } from "@cral/ui/v2";
import { SignInForm, TwoFactorForm } from "../components/auth/SignInViews.js";
import {
  completeTwoFactorChallenge,
  isTwoFactorRequired,
  login,
  resendTwoFactorChallenge,
} from "../lib/auth-api.js";
import { setSession } from "../lib/auth.js";
import { deviceId } from "../lib/device.js";
import {
  explainedWords,
  resentWords,
  signInErrorWords,
  twoFactorErrorOutcome,
  type Challenge,
} from "../lib/auth-view.js";
import { usePageTitle } from "../lib/use-page-title.js";

/**
 * Sign in, on v2 since Phase 7 M10d (`components/auth/SignInViews.tsx`).
 *
 * Password is the only way in from this form. An account with opt-in SMS
 * 2FA (enrolled from Settings, Security) gets a second step here: the
 * password login returns no tokens, just a challenge, and the code
 * finishes it (`/auth/2fa/challenge`). Same calls and payloads as v1:
 * `remember` goes with the sign-in and with the code; a resend by text or
 * email replaces the challenge id.
 */
export function SignIn(): JSX.Element {
  usePageTitle("Sign in");
  const navigate = useNavigate();
  const online = useOnline();
  const [error, setError] = useState<string | null>(null);

  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [reveal, setReveal] = useState(false);
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);

  // Set once a password login comes back needing a code.
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [code, setCode] = useState("");
  const [resending, setResending] = useState(false);
  const [resentNote, setResentNote] = useState<string | null>(null);
  // Back on the password form from the code step: its heading takes focus.
  const [returned, setReturned] = useState(false);

  async function signInWithPassword() {
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      const result = await login(email.trim(), pw, deviceId(), remember);
      if (isTwoFactorRequired(result)) {
        setChallenge({ id: result.challenge_id, masked: result.masked_destination, channel: "sms" });
        return;
      }
      setSession(result);
      navigate("/");
    } catch (err) {
      setError(signInErrorWords(err));
    } finally {
      setBusy(false);
    }
  }

  async function submitCode() {
    if (busy || !challenge) return;
    setError(null);
    setBusy(true);
    try {
      const result = await completeTwoFactorChallenge(challenge.id, code.trim(), remember);
      setSession(result);
      navigate("/");
    } catch (err) {
      const outcome = twoFactorErrorOutcome(err);
      setError(outcome.words);
      if (outcome.clearChallenge) {
        setChallenge(null);
        setCode("");
        setReturned(true);
      }
    } finally {
      setBusy(false);
    }
  }

  async function resend(channel: "sms" | "email") {
    if (!challenge || resending || busy) return;
    setResending(true);
    setError(null);
    try {
      const res = await resendTwoFactorChallenge(challenge.id, channel);
      setChallenge({ id: res.challenge_id, masked: res.masked_destination, channel: res.channel });
      setCode("");
      setResentNote(resentWords(channel, res.masked_destination));
    } catch (err) {
      setError(explainedWords(err, "Couldn't send another code. Try again."));
    } finally {
      setResending(false);
    }
  }

  if (challenge) {
    return (
      <TwoFactorForm
        challenge={challenge}
        code={code}
        busy={busy}
        resending={resending}
        online={online}
        error={error}
        resentNote={resentNote}
        onCode={setCode}
        onSubmit={() => void submitCode()}
        onResend={(channel) => void resend(channel)}
        onStartOver={() => {
          setChallenge(null);
          setCode("");
          setError(null);
          setResentNote(null);
          setReturned(true);
        }}
      />
    );
  }

  return (
    <SignInForm
      email={email}
      pw={pw}
      reveal={reveal}
      remember={remember}
      busy={busy}
      online={online}
      error={error}
      returned={returned}
      onEmail={setEmail}
      onPw={setPw}
      onReveal={() => setReveal((v) => !v)}
      onRemember={setRemember}
      onSubmit={() => void signInWithPassword()}
    />
  );
}
