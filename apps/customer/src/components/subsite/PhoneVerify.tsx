import { useEffect, useRef, useState, type ReactNode } from "react";
import { CodeInput } from "@cral/ui";
import { Button, Field } from "@cral/ui/v2";
import { startPhoneVerification, confirmPhoneVerification, updateMyPhone } from "../../lib/auth-api.js";
import { ApiClientError } from "../../lib/api.js";
import "./phone-verify.css";

/**
 * Prove the account's phone with an SMS code, in place (UI3, proposal 1.1
 * row D4). Moved out of `Booking.tsx`'s verify stage unchanged in look and
 * copy, so the car booking and a driver request run the same step instead
 * of sending anyone to `/account` (which is the devices list and has no
 * phone step).
 *
 * It sends the first code itself when it mounts (once, even under
 * StrictMode's double effect), and calls `onVerified` once the code is
 * accepted. A phone that is already verified is never asked for a code:
 * the API says `already_verified` and texts nothing, and this moves
 * straight on. `startEditing` opens on "Use a different number", for an
 * account with no phone on it at all.
 *
 * On v2 since Phase 7 C6 (v2 `Field` and `Button`; v1 `CodeInput` stays,
 * v2 has no code field). Not from a canvas file.
 */

function ErrorNote({ children }: { children: ReactNode }): JSX.Element {
  return (
    <p role="alert" className="cral-phone__error">
      {children}
    </p>
  );
}

export function PhoneVerify({
  onVerified,
  headingLevel = "h2",
  startEditing = false,
}: {
  onVerified: () => void;
  headingLevel?: "h1" | "h2";
  startEditing?: boolean;
}): JSX.Element {
  const [code, setCode] = useState("");
  const [maskedPhone, setMaskedPhone] = useState("");
  const [editingPhone, setEditingPhone] = useState(startEditing);
  const [newPhone, setNewPhone] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sent = useRef(false);

  const failWith = (e: unknown) => {
    setError(e instanceof ApiClientError ? e.message : "Something went wrong. Try again.");
  };

  const sendCode = async () => {
    setError(null);
    try {
      const res = await startPhoneVerification();
      if (res.already_verified) {
        onVerified();
        return;
      }
      setMaskedPhone(res.masked_destination);
    } catch (e) {
      failWith(e);
    }
  };

  useEffect(() => {
    if (sent.current || startEditing) return;
    sent.current = true;
    void sendCode();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const confirmCode = async () => {
    setError(null);
    if (code.trim().length < 4) {
      setError("Enter the code we texted you.");
      return;
    }
    setSubmitting(true);
    try {
      await confirmPhoneVerification(code.trim());
      setCode("");
      onVerified();
    } catch (e) {
      failWith(e);
    } finally {
      setSubmitting(false);
    }
  };

  const savePhone = async () => {
    setError(null);
    setSubmitting(true);
    try {
      await updateMyPhone(newPhone);
      setEditingPhone(false);
      setNewPhone("");
      await sendCode();
    } catch (e) {
      failWith(e);
    } finally {
      setSubmitting(false);
    }
  };

  const Heading = headingLevel;

  return (
    <div className="cral-phone">
      <Heading className="cral-phone__h">Confirm your phone number</Heading>
      <p className="cral-phone__text">
        {editingPhone
          ? "Add the number we should text a code to."
          : maskedPhone
            ? `We've sent a code to ${maskedPhone}.`
            : "We'll text a code to your phone."}
      </p>

      {editingPhone ? (
        <>
          <Field
            label="Your phone number"
            icon="phone"
            type="tel"
            autoComplete="tel"
            inputMode="tel"
            value={newPhone}
            onChange={(e) => setNewPhone(e.target.value)}
            placeholder="0722 000 000"
          />
          {error && <ErrorNote>{error}</ErrorNote>}
          <div className="cral-phone__actions">
            <Button loading={submitting} disabled={submitting || !newPhone} onClick={() => void savePhone()}>
              Save and send a code
            </Button>
            {!startEditing && (
              <Button
                variant="secondary"
                onClick={() => {
                  setEditingPhone(false);
                  setError(null);
                }}
              >
                Cancel
              </Button>
            )}
          </div>
        </>
      ) : (
        <>
          <div>
            <span className="cral-phone__label">The six-digit code</span>
            <CodeInput label="The six-digit code" value={code} onChange={setCode} autoFocus />
          </div>

          {error && <ErrorNote>{error}</ErrorNote>}

          <Button size="lg" block loading={submitting} disabled={submitting} onClick={() => void confirmCode()}>
            Confirm and continue
          </Button>
          <div className="cral-phone__links">
            <button type="button" className="cral-phone__link" onClick={() => void sendCode()}>
              Send it again
            </button>
            <button
              type="button"
              className="cral-phone__link cral-phone__link--quiet"
              onClick={() => {
                setEditingPhone(true);
                setError(null);
              }}
            >
              Use a different number
            </button>
          </div>
        </>
      )}
    </div>
  );
}
