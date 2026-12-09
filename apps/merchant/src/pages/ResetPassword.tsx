import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useOnline } from "@cral/ui/v2";
import {
  ResetChecking,
  ResetDone,
  ResetExpired,
  ResetForm,
  ResetRetry,
} from "../components/auth/PasswordViews.js";
import { checkPasswordReset, resetPassword, TERMS_VERSION } from "../lib/auth-api.js";
import { resetCheckFailure, resetErrorOutcome, resetLinkState, type ResetCheck } from "../lib/auth-view.js";
import { usePageTitle } from "../lib/use-page-title.js";

/**
 * Reset password, on v2 since Phase 7 M10d
 * (`components/auth/PasswordViews.tsx`). No canvas file exists for this
 * screen.
 *
 * One path, per spec §6: the emailed link (`?token=`). We verify the token
 * up front via /auth/password/reset/check, so an expired link says so
 * *before* the person types a new password (`resetLinkState`). A check
 * that couldn't reach CRAL (offline, network, 5xx) offers Try again and
 * never says "expired"; offline, the check waits for the connection.
 *
 * The same screen opens a CRAL sales agent's invite (`purpose: "invite"`,
 * 2026-11-18): the agent created the account, and this is where its owner
 * chooses their first password and agrees to the terms. Only the words
 * change - "set" rather than "reset", no signed-out-elsewhere notice.
 */
export function ResetPassword(): JSX.Element {
  const navigate = useNavigate();
  const online = useOnline();
  const [params] = useSearchParams();
  const token = params.get("token");

  const [check, setCheck] = useState<ResetCheck>(undefined);
  // Bumped by Try again: runs the check once more.
  const [attempt, setAttempt] = useState(0);
  // A submit's result overrides the link check.
  const [after, setAfter] = useState<"done" | "expired" | null>(null);
  const [purpose, setPurpose] = useState<"reset" | "invite">("reset");
  const invite = purpose === "invite";
  usePageTitle(invite ? "Set your password" : "Set a new password");
  const [masked, setMasked] = useState<string | null>(null);
  const [pw, setPw] = useState("");
  const [reveal, setReveal] = useState(false);
  const [revoked, setRevoked] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token || !online || check !== undefined) return;
    let cancelled = false;
    checkPasswordReset({ token })
      .then((r) => {
        if (cancelled) return;
        setMasked(r.masked_identifier ?? null);
        setPurpose(r.purpose === "invite" ? "invite" : "reset");
        setCheck({ valid: r.valid });
      })
      .catch((err: unknown) => {
        if (!cancelled) setCheck(resetCheckFailure(err));
      });
    return () => {
      cancelled = true;
    };
    // `check` gates the run; a result must not start another.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, online, attempt]);

  async function submit() {
    if (busy || !token) return;
    setError(null);
    setBusy(true);
    try {
      const res = await resetPassword({
        token,
        new_password: pw,
        ...(invite ? { accepted_terms_version: TERMS_VERSION } : {}),
      });
      setRevoked(res.sessions_revoked);
      setAfter("done");
    } catch (err) {
      const outcome = resetErrorOutcome(err);
      if (outcome.expired) setAfter("expired");
      else setError(outcome.words);
    } finally {
      setBusy(false);
    }
  }

  const view = after ?? resetLinkState(token, check, online);
  if (view === "checking") return <ResetChecking />;
  if (view === "retry") {
    return (
      <ResetRetry
        online={online}
        onRetry={() => {
          setCheck(undefined);
          setAttempt((n) => n + 1);
        }}
      />
    );
  }
  // A link with a token became expired after a check or a submit: say so with focus.
  if (view === "expired") return <ResetExpired focusHeading={Boolean(token)} />;
  if (view === "done") {
    return <ResetDone invite={invite} revoked={revoked} onSignIn={() => navigate("/sign-in", { replace: true })} />;
  }
  return (
    <ResetForm
      invite={invite}
      masked={masked}
      pw={pw}
      reveal={reveal}
      busy={busy}
      online={online}
      error={error}
      onPw={setPw}
      onReveal={() => setReveal((v) => !v)}
      onSubmit={() => void submit()}
    />
  );
}
