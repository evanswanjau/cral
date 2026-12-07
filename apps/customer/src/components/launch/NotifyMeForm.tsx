import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Button, Field, Icon } from "@cral/ui/v2";
// The zod-free file, not the @cral/types barrel: keeps zod out of this chunk.
import { LAUNCH_CONSENT } from "@cral/types/src/launch";
import { ApiClientError } from "../../lib/api.js";
import { addLaunchInterest } from "../../lib/launch-interest-api.js";
import type { LaunchKey } from "../../lib/launch.js";
import "./notify.css";

/**
 * "Notify me" (Phase 7 R3). One field, phone or email, and the one consent
 * line, word for word from `@cral/types#LAUNCH_CONSENT` (its version is
 * stored with the sign-up). C1 rebuilt it on v2 `Field` and `Button`, from
 * the approved preview's Home sheet; it serves that sheet and the Coming
 * soon page.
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
      <p role="status" className="cral-notify__done">
        <Icon name="check" size={20} /> Thanks. We'll be in touch.
      </p>
    );
  }

  return (
    <form onSubmit={(e) => void onSubmit(e)} className="cral-notify" noValidate>
      <Field
        label="Phone or email"
        value={contact}
        onChange={(e) => setContact(e.target.value)}
        maxLength={254}
        placeholder="0712 345 678 or you@example.com"
        inputMode="email"
        autoComplete="email"
        data-autofocus
        error={error ?? undefined}
      />
      <Button type="submit" block loading={state === "sending"}>
        Notify me
      </Button>
      {/* Always shown, error or not: it is what the person agrees to. */}
      <p className="cral-notify__legal">
        {LAUNCH_CONSENT.text}. <Link to="/legal">Privacy</Link>
      </p>
    </form>
  );
}
