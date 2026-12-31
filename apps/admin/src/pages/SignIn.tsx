import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useOnline } from "@cral/ui/v2";
import { PasswordStep } from "../components/sign-in/SignInViews.js";
import { adminLogin } from "../lib/auth-api.js";
import { setSession } from "../lib/auth.js";
import { deviceId } from "../lib/device.js";
import { passwordErrorWords } from "../lib/sign-in-view.js";
import { clearSignedOut, useSignedOut } from "../lib/signed-out.js";
import { usePageTitle } from "../lib/use-page-title.js";

/**
 * Portal sign-in, on v2 since Phase 7 O4b
 * (`components/sign-in/SignInViews.tsx`; not from a canvas).
 *
 * Email and password, one step. The texted code was removed on 2026-12-24
 * (owner's call, `docs/decisions/admin-ops.md`).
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

  async function submitPassword() {
    if (busy) return;
    clearSignedOut();
    setError(null);
    setBusy(true);
    try {
      const pair = await adminLogin(email.trim(), password, deviceId());
      setSession(pair);
      navigate("/", { replace: true });
    } catch (err) {
      setError(passwordErrorWords(err));
    } finally {
      setBusy(false);
    }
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
      onEmail={setEmail}
      onPassword={setPassword}
      onReveal={() => setReveal((v) => !v)}
      onSubmit={() => void submitPassword()}
    />
  );
}
