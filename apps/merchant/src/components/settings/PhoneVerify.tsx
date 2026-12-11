import { useState } from "react";
import { CodeInput } from "@cral/ui";
import { Button, useOnline } from "@cral/ui/v2";
import { useQueryClient } from "@tanstack/react-query";
import { apiWords } from "../../lib/parts-orders-view.js";
import { confirmPhoneCheck, startPhoneCheck } from "../../lib/settings-api.js";
import { PHONE_UNVERIFIED_WORDS, codeSentWords } from "../../lib/settings-view.js";
import "./settings.css";

/**
 * Verify the phone on the account (Phase 7 M9a). Shown whenever the saved
 * number is unverified and has no unsaved edit, locked profile or not
 * (`canVerifyPhone`). The start call texts `users.phone` and returns it
 * masked: the code step names only that, never a typed or requested
 * number. `CodeInput` is v1 `@cral/ui` (shared with sign-in), flagged.
 * Not from a canvas file: v2 tokens.
 */
export function PhoneVerify({ flash }: { flash: (msg: string, color: string) => void }): JSX.Element {
  const qc = useQueryClient();
  const online = useOnline();
  const [masked, setMasked] = useState<string | null>(null);
  const [code, setCode] = useState("");
  // Which call is running, so only its own button spins and the other waits.
  const [busy, setBusy] = useState<"send" | "verify" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function send(): Promise<void> {
    setBusy("send");
    setError(null);
    try {
      const res = await startPhoneCheck();
      if (res.already_verified) {
        await qc.invalidateQueries({ queryKey: ["merchant-profile"] });
        flash("This number is already verified.", "#57D69E");
        return;
      }
      setMasked(res.masked_destination);
      setCode("");
    } catch (e) {
      setError(apiWords(e, "We couldn't text a code. Try again."));
    } finally {
      setBusy(null);
    }
  }

  async function confirm(): Promise<void> {
    setBusy("verify");
    setError(null);
    try {
      await confirmPhoneCheck(code.trim());
      await qc.invalidateQueries({ queryKey: ["merchant-profile"] });
      flash("Phone number verified.", "#57D69E");
    } catch (e) {
      setError(apiWords(e, "We couldn't check that code. Try again."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="m-set-phone">
      {masked === null ? (
        <>
          <p>{PHONE_UNVERIFIED_WORDS}</p>
          <div>
            <Button variant="secondary" loading={busy === "send"} disabled={!online} onClick={() => void send()}>
              Text me a code
            </Button>
          </div>
        </>
      ) : (
        <>
          <p role="status">{codeSentWords(masked)}.</p>
          <div className="m-set-phone__code">
            <CodeInput label="Verification code" value={code} onChange={setCode} invalid={Boolean(error)} autoFocus />
          </div>
          <div className="m-vh__foot">
            <Button loading={busy === "verify"} disabled={!online || code.length !== 6 || busy === "send"} onClick={() => void confirm()}>
              Verify
            </Button>
            <Button variant="ghost" loading={busy === "send"} disabled={busy === "verify" || !online} onClick={() => void send()}>
              Send a new code
            </Button>
          </div>
        </>
      )}
      {error && (
        <p className="m-vh__error" role="alert">
          {error}
        </p>
      )}
      {!online && <p className="m-vh__muted">You're offline. You can verify when you're back.</p>}
    </div>
  );
}
