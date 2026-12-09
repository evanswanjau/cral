import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@cral/ui/v2";
import { endAssist, fetchAssistInfo, type AssistInfo } from "../../lib/assist.js";
import "./onboarding.css";

/**
 * Assist sessions (Phase 3, PR AG3) on the onboarding page, on v2 (Phase
 * 7 M10b).
 *
 * For the agent: "You are filling this in for Jane Wanjiru", when it ends,
 * and Exit (which ends the session, clears this device's draft and leaves:
 * the page's `onExit`). For the owner: who is filling it in right now,
 * with End agent access (an inline error when that fails; the same
 * button retries),
 * or who helped before. Neither button is disabled offline: the agent can
 * always leave, and the owner's try shows its own error. Not from a canvas
 * or preview screen: v2 tokens.
 */
export function AssistBanner({
  ownerName,
  assist,
  onExit,
}: {
  ownerName: string;
  /** This tab is an agent's assist session (`isAssistSession()`). */
  assist: boolean;
  onExit: () => Promise<void>;
}): JSX.Element | null {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const info = useQuery({ queryKey: ["onboarding", "assist-info"], queryFn: fetchAssistInfo });

  async function exit() {
    setBusy(true);
    await onExit();
  }

  async function endForOwner() {
    setBusy(true);
    setFailed(false);
    try {
      await endAssist();
      await queryClient.invalidateQueries({ queryKey: ["onboarding", "assist-info"] });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AssistBannerView
      info={info.data}
      ownerName={ownerName}
      assist={assist}
      busy={busy}
      failed={failed}
      onExit={() => void exit()}
      onEnd={() => void endForOwner()}
    />
  );
}

/** The banner's markup from its data (props only, so it renders in a test). */
export function AssistBannerView({
  info,
  ownerName,
  assist,
  busy,
  failed,
  onExit,
  onEnd,
}: {
  info: AssistInfo | undefined;
  ownerName: string;
  assist: boolean;
  busy: boolean;
  failed: boolean;
  onExit: () => void;
  onEnd: () => void;
}): JSX.Element | null {
  if (assist) {
    const until = info?.assist?.expires_at;
    return (
      <div className="m-ob__banner">
        <span className="m-ob__banner-dot" aria-hidden="true" />
        <p className="m-ob__banner-text" role="status">
          You are filling this in for <strong>{ownerName || "the owner"}</strong>.
          {until && <> Your access ends at {timeOf(until)}.</>} The owner adds the payout details, accepts the
          terms and sends it for review.
        </p>
        <Button variant="secondary" size="sm" loading={busy} onClick={onExit}>
          Exit
        </Button>
      </div>
    );
  }

  const live = info?.assists.find((a) => a.active);
  if (live) {
    return (
      <div className="m-ob__banner">
        <span className="m-ob__banner-dot" aria-hidden="true" />
        <p className="m-ob__banner-text" role="status">
          <strong>{live.agent_name}</strong> from CRAL is filling this in with you. They can&rsquo;t send it for
          review or change your phone or payout details.
        </p>
        <Button variant="secondary" size="sm" loading={busy} onClick={onEnd}>
          End agent access
        </Button>
        {failed && (
          <p className="m-ob__banner-error" role="alert">
            Couldn&rsquo;t end the agent&rsquo;s access. Press End agent access again.
          </p>
        )}
      </div>
    );
  }

  const past = info?.assists[0];
  if (past) {
    return (
      <div className="m-ob__banner m-ob__banner--quiet">
        <p className="m-ob__banner-text">
          {past.agent_name} from CRAL helped fill this in on {dayOf(past.started_at)}. Check it all before you send
          it for review.
        </p>
      </div>
    );
  }
  return null;
}

function timeOf(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Nairobi" });
}

function dayOf(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Nairobi" });
}
