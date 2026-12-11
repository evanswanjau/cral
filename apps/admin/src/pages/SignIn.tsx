import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useOnline } from "@cral/ui/v2";
import { CodeStep, PasswordStep } from "../components/sign-in/SignInViews.js";
import { adminLogin, adminVerifyTwoFactor } from "../lib/auth-api.js";
import { setSession } from "../lib/auth.js";
import { deviceId } from "../lib/device.js";
import { codeOutcome, createAttempts, passwordErrorWords, runAttempt, type Challenge } from "../lib/sign-in-view.js";
import { clearSignedOut, useSignedOut } from "../lib/signed-out.js";
import { usePageTitle } from "../lib/use-page-title.js";

/**
 * Ops sign-in, on v2 since Phase 7 O4b (`components/sign-in/SignInViews.tsx`;
 * not from a canvas).
 *
 * Two steps, matching spec section 8: email + password, then the mandatory
 * six-digit code texted to the admin's phone. A correct password returns
 * no tokens. Same calls, bodies, session and landing page as v1.
 */
export function SignIn(): JSX.Element {
  usePageTitle("Sign in");
  const navigate = useNavigate();
  const online = useOnline();
  const signedOut = useSignedOut();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [reveal, setReveal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [code, setCode] = useState("");
  const [wrongCode, setWrongCode] = useState(false);
  const [attempts] = useState(createAttempts);
  // Back on the password from the code step: its heading takes focus.
  const [returned, setReturned] = useState(false);

  // Start over, or the API ended the attempt. A call still on its way is dropped.
  function startAgain(words: string | null) {
    attempts.abandon();
    setBusy(false);
    setChallenge(null);
    setCode("");
    setWrongCode(false);
    setError(words);
    setReturned(true);
  }

  async function submitPassword() {
    if (busy) return;
    clearSignedOut();
    setError(null);
    setBusy(true);
    await runAttempt(attempts, async () => adminLogin(email.trim(), password, deviceId()), {
      done: (res) => setChallenge({ token: res.challenge_token, masked: res.masked_destination }),
      failed: (err) => setError(passwordErrorWords(err)),
      settled: () => setBusy(false),
    });
  }

  async function submitCode() {
    if (busy || !challenge) return;
    setError(null);
    setWrongCode(false);
    setBusy(true);
    await runAttempt(attempts, async () => adminVerifyTwoFactor(challenge.token, code.trim()), {
      done: (pair) => {
        setSession(pair);
        navigate("/", { replace: true });
      },
      failed: (err) => {
        const outcome = codeOutcome(err);
        if (outcome.startAgain) {
          startAgain(outcome.words);
        } else {
          setError(outcome.words);
          setWrongCode(outcome.wrongCode);
        }
      },
      settled: () => setBusy(false),
    });
  }

  if (challenge) {
    return (
      <CodeStep
        masked={challenge.masked}
        code={code}
        wrongCode={wrongCode}
        busy={busy}
        online={online}
        error={error}
        onCode={(v) => {
          setCode(v);
          setWrongCode(false);
        }}
        onSubmit={() => void submitCode()}
        onStartOver={() => startAgain(null)}
      />
    );
  }

  return (
    <PasswordStep
      email={email}
      password={password}
      reveal={reveal}
      busy={busy}
      online={online}
      error={error}
      note={signedOut}
      returned={returned}
      onEmail={setEmail}
      onPassword={setPassword}
      onReveal={() => setReveal((v) => !v)}
      onSubmit={() => void submitPassword()}
    />
  );
}
