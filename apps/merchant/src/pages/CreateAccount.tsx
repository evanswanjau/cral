import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useOnline } from "@cral/ui/v2";
import { ConfirmEmailForm, CreateAccountForm } from "../components/auth/CreateAccountViews.js";
import { isTwoFactorRequired, login, register, requestOtp, verifySignupOtp } from "../lib/auth-api.js";
import { setSession } from "../lib/auth.js";
import { deviceId } from "../lib/device.js";
import { createAccountErrorWords } from "../lib/auth-view.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { rememberOffer } from "../lib/supplier-types.js";
import { forgetAgentCode, readAgentCode } from "../lib/agent-link.js";

/**
 * Create account, on v2 since Phase 7 M10d
 * (`components/auth/CreateAccountViews.tsx`): email and a password,
 * nothing else, then the emailed code.
 *
 * Name and phone deliberately are not asked for here. They're collected in
 * onboarding, where the phone sits next to "this is where your payouts
 * land" and the reason for asking is self-evident. `GET
 * /auth/registration-state` reports what's still outstanding.
 *
 * The password minimum is ten (spec §6, checked against a breach list).
 *
 * `?offer=<type>` (from a `/join/<type>` page) is kept in sessionStorage
 * for onboarding's "What do you offer?" step to pre-select. No API change.
 *
 * A sales agent's `?a=` code (PR AG2, kept by `App.tsx` from whichever page
 * the link opened) goes with the sign-up, so the agent gets the credit.
 */
export function CreateAccount(): JSX.Element {
  usePageTitle("Create your account");
  const navigate = useNavigate();
  const online = useOnline();
  const [params] = useSearchParams();
  const offer = params.get("offer");
  // sessionStorage outlives the email-code round trip into onboarding.
  useEffect(() => rememberOffer(offer), [offer]);
  const [step, setStep] = useState<"details" | "verify">("details");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [reveal, setReveal] = useState(false);
  const [code, setCode] = useState("");

  async function run(fn: () => Promise<void>, fallback: string) {
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      setError(createAccountErrorWords(err, fallback));
    } finally {
      setBusy(false);
    }
  }

  const createAccount = () =>
    run(async () => {
      await register(email.trim(), pw, readAgentCode());
      forgetAgentCode();
      setStep("verify");
    }, "We couldn't create that account. Please try again.");

  const verify = () =>
    run(async () => {
      await verifySignupOtp(email.trim(), code);
      // /auth/otp/verify's signup branch only flips email_verified - it
      // doesn't issue a session (see identity.yaml), so sign in with the
      // password still held in state rather than sending someone who just
      // finished signing up back to a sign-in form to type it again.
      const result = await login(email.trim(), pw, deviceId());
      if (isTwoFactorRequired(result)) {
        // A brand-new account has no 2FA yet - but if that ever changes,
        // fail toward sign-in rather than pretending the session exists.
        navigate("/sign-in", { replace: true });
        return;
      }
      setSession(result);
      navigate("/onboarding", { replace: true });
    }, "That code didn't work. Try again.");

  const resend = () =>
    run(async () => {
      await requestOtp(email.trim(), "signup");
    }, "We couldn't resend that code. Please try again.");

  if (step === "verify") {
    return (
      <ConfirmEmailForm
        email={email.trim()}
        code={code}
        busy={busy}
        online={online}
        error={error}
        onCode={setCode}
        onSubmit={() => void verify()}
        onResend={() => void resend()}
        onChange={() => {
          setStep("details");
          setCode("");
          setError(null);
        }}
      />
    );
  }

  return (
    <CreateAccountForm
      email={email}
      pw={pw}
      reveal={reveal}
      busy={busy}
      online={online}
      error={error}
      onEmail={setEmail}
      onPw={setPw}
      onReveal={() => setReveal((v) => !v)}
      onSubmit={() => void createAccount()}
    />
  );
}
