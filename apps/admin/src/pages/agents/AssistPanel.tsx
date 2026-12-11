import { useEffect, useRef, useState } from "react";
import { useOnline } from "@cral/ui/v2";
import { AssistSteps } from "../../components/console/review/AgentForms.js";
import { codeFailure, sendFailure } from "../../lib/agent-forms-view.js";
import { confirmAssist, startAssist, type AgentMerchant } from "../../lib/agents-api.js";
import { ASSIST_IDLE, assistStep, linkLifeMs, type AssistEvent } from "../../lib/assist-panel-state.js";

/**
 * "Fill in onboarding" (Phase 3, PR AG3): text the owner a code, the owner
 * reads it out, and the merchant portal opens in a new tab with a 1-hour
 * assist session. The agent can fill in details, vehicles and documents;
 * the owner still sets the payout, accepts the terms and submits.
 *
 * Phase 7 O5c: on v2, not from a canvas or preview screen; v1's two calls.
 * **The code and the link live in this component's state only**: no
 * React Query (it caches), no storage, no log. What drops them is
 * `lib/assist-panel-state.ts`.
 */
export function AssistPanel({ m, onClose }: { m: AgentMerchant; onClose: () => void }): JSX.Element {
  const online = useOnline();
  const [state, setState] = useState(ASSIST_IDLE);
  // Ahead of the render, so a second press in the same tick sees the first.
  const now = useRef(state);
  const dispatch = (e: AssistEvent) => {
    now.current = assistStep(now.current, e);
    setState(now.current);
    return now.current;
  };

  useEffect(() => {
    dispatch({ type: "open" });
    return () => void dispatch({ type: "close" });
  }, [m.id]);

  const { link, challenge } = state;
  useEffect(() => {
    if (!link) return;
    const t = window.setTimeout(() => dispatch({ type: "over" }), linkLifeMs(link.expiresAt, Date.now()));
    return () => window.clearTimeout(t);
  }, [link]);

  const send = async () => {
    const before = now.current;
    const pressed = dispatch({ type: "send" });
    if (pressed === before) return;
    const { attempt } = pressed;
    try {
      const res = await startAssist(m.id);
      if (!res?.challenge_id) throw new Error("no usable answer");
      dispatch({ type: "sent", attempt, id: res.challenge_id, to: res.masked_destination });
    } catch (err) {
      dispatch({ type: "failed", attempt, failure: sendFailure(err) });
    }
  };

  const confirm = async () => {
    const before = now.current;
    const pressed = dispatch({ type: "confirm" });
    if (pressed === before || !pressed.challenge) return;
    const { attempt } = pressed;
    try {
      const res = await confirmAssist(m.id, pressed.challenge.id, pressed.code);
      if (!res?.portal_url) throw new Error("no usable answer");
      dispatch({ type: "accepted", attempt, url: res.portal_url, expiresAt: res.expires_at });
    } catch (err) {
      dispatch({ type: "failed", attempt, failure: codeFailure(err) });
    }
  };

  return (
    <AssistSteps
      key={challenge?.id ?? "none"}
      id={m.id}
      name={m.name ?? "the owner"}
      step={link ? "ready" : challenge ? "code" : "start"}
      sentTo={challenge?.to ?? ""}
      resent={challenge?.resent ?? false}
      code={state.code}
      wrongCode={state.wrongCode}
      portalUrl={link?.url ?? null}
      busy={state.busy}
      online={online}
      alert={state.alert}
      onSend={() => void send()}
      onCode={(value) => void dispatch({ type: "code", value })}
      onConfirm={() => void confirm()}
      onClose={onClose}
    />
  );
}
