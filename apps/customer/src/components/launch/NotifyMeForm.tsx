import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
// The zod-free file, not the @cral/types barrel: keeps zod out of this chunk.
import { LAUNCH_CONSENT } from "@cral/types/src/launch";
import { ApiClientError } from "../../lib/api.js";
import { addLaunchInterest } from "../../lib/launch-interest-api.js";
import type { LaunchKey } from "../../lib/launch.js";
import { fieldInput, fieldLabel } from "../subsite/field-styles.js";

/**
 * "Notify me" on the Coming soon page (Phase 7 R3). One field, phone or
 * email, and the one consent line, word for word from
 * `@cral/types#LAUNCH_CONSENT` (its version is stored with the sign-up).
 * Not from a canvas; built from tokens.ts and the subsite form styles.
 */
export function NotifyMeForm({ service }: { service: LaunchKey }): JSX.Element {
  const [contact, setContact] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (state === "sending") return;
    if (contact.trim().length < 3) return setError("Enter your phone number or email.");
    setError(null);
    setState("sending");
    try {
      await addLaunchInterest(service, contact.trim());
      setState("done");
    } catch (err) {
      setState("idle");
      if (err instanceof ApiClientError && err.status === 429) setError("Too many tries. Try again later.");
      else if (err instanceof ApiClientError && err.status < 500) setError(err.message);
      else if (typeof navigator !== "undefined" && !navigator.onLine) setError("You're offline. Try again when you're back online.");
      else setError("That didn't go through. Try again.");
    }
  }

  if (state === "done") {
    return (
      <p role="status" style={S.done}>
        Thanks. We'll be in touch.
      </p>
    );
  }

  return (
    <form onSubmit={(e) => void onSubmit(e)} style={S.form} noValidate>
      <label htmlFor="notify-contact" style={fieldLabel}>
        PHONE OR EMAIL
      </label>
      <div style={S.row}>
        <input
          id="notify-contact"
          style={{ ...fieldInput, flex: "1 1 220px", height: 48 }}
          value={contact}
          onChange={(e) => setContact(e.target.value)}
          maxLength={254}
          placeholder="0712 345 678 or you@example.com"
          aria-describedby="notify-consent"
          aria-invalid={error ? true : undefined}
        />
        <button type="submit" disabled={state === "sending"} style={S.button}>
          {state === "sending" ? "Sending…" : "Notify me"}
        </button>
      </div>
      <p id="notify-consent" style={S.consent}>
        {LAUNCH_CONSENT.text}.{" "}
        <Link to="/legal" style={{ color: "#5A6373" }}>
          Privacy
        </Link>
      </p>
      {error && (
        <p role="alert" style={S.error}>
          {error}
        </p>
      )}
    </form>
  );
}

const S = {
  form: { display: "grid", gap: 8, maxWidth: 520 },
  row: { display: "flex", gap: 8, flexWrap: "wrap" },
  button: {
    minHeight: 48,
    padding: "0 20px",
    border: "none",
    borderRadius: 8,
    background: "#0F23A8",
    color: "#FFFFFF",
    font: "600 15px/1 'Instrument Sans',sans-serif",
    cursor: "pointer",
  },
  consent: { margin: 0, font: "400 13px/1.5 'Instrument Sans',sans-serif", color: "#5A6373" },
  error: { margin: 0, font: "500 13px/1.5 'Instrument Sans',sans-serif", color: "#A50E22" },
  done: { margin: 0, font: "500 15px/1.5 'Instrument Sans',sans-serif", color: "#076945" },
} as const;
