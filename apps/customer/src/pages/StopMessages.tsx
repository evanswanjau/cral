import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { usePageTitle } from "../lib/use-page-title.js";
import { stopLaunchMessages } from "../lib/launch-interest-api.js";
import { ApiClientError } from "../lib/api.js";
import { PageHero, Section } from "../components/site/marketing.js";

/**
 * `/stop/:token`, the opt-out link in every "Notify me" message (Phase 7
 * R3). A button, not an automatic stop on load, so a link scanner that
 * opens the page can't opt anyone out. The API answers the same for any
 * token. Not from a canvas; built from tokens.ts.
 */
export function StopMessages(): JSX.Element {
  usePageTitle("Stop messages");
  const { token = "" } = useParams();
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [error, setError] = useState<string | null>(null);

  async function stop() {
    if (state !== "idle") return;
    setState("sending");
    setError(null);
    try {
      await stopLaunchMessages(token);
      setState("done");
    } catch (err) {
      setState("idle");
      setError(
        err instanceof ApiClientError && err.status === 429 ? "Too many tries. Try again later." : "That didn't go through. Try again.",
      );
    }
  }

  return (
    <div>
      <PageHero
        kicker="MESSAGES"
        title={state === "done" ? "Done" : "Stop these messages?"}
        {...(state === "done" ? { sub: "You won't hear from us about this again." } : {})}
      />
      <Section>
        <div style={{ maxWidth: 760, margin: "0 auto", display: "grid", gap: 16, justifyItems: "start" }}>
          {state !== "done" && (
            <button type="button" onClick={() => void stop()} disabled={state === "sending"} style={S.button}>
              {state === "sending" ? "Stopping…" : "Stop messages"}
            </button>
          )}
          {error && (
            <p role="alert" style={S.error}>
              {error}
            </p>
          )}
          <Link to="/" style={{ color: "#0F23A8", fontWeight: 600 }}>
            Back to home
          </Link>
        </div>
      </Section>
    </div>
  );
}

const S = {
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
  error: { margin: 0, font: "500 13px/1.5 'Instrument Sans',sans-serif", color: "#A50E22" },
} as const;
