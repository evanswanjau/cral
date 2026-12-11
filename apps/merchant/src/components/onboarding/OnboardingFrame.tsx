import type { ReactNode } from "react";
import { Button, Icon, Stepper } from "@cral/ui/v2";
import { saveWords, type SaveState } from "../../lib/onboarding-view.js";
import { SUPPORT_EMAIL, SUPPORT_PHONE_DISPLAY, whatsappLink } from "../../lib/support.js";
import "./onboarding.css";

/**
 * The onboarding frame on v2 (Phase 7 M10b): the top bar (logo, save
 * state, Log out, or Exit in an agent's assist session), the stepper
 * (later steps already reached can be jumped to: v2 `Stepper`'s
 * `reached`), a slot for the assist banner and the offline line, and a
 * footer with CRAL's support email and WhatsApp (`lib/support.ts`).
 * Log out and Exit stay enabled offline: leaving never needs the network.
 * Props only. Not from a canvas or preview screen: v2 tokens, no skew.
 */
export function OnboardingFrame({
  save,
  assist,
  leaving,
  onLeave,
  steps,
  current,
  reached,
  onStep,
  notices,
  children,
}: {
  save: SaveState;
  assist: boolean;
  leaving: boolean;
  onLeave: () => void;
  /** Step labels, or null once submitted (no stepper). */
  steps: string[] | null;
  /** 0-based. */
  current: number;
  reached: number;
  onStep: (index: number) => void;
  /** The assist banner and the offline line, above the step. */
  notices?: ReactNode;
  children: ReactNode;
}): JSX.Element {
  const words = saveWords(save);
  return (
    <div className="m-ob">
      <header className="m-ob__top">
        <div className="m-ob__wrap">
          <img src="/logo.png" alt="Cruz Ride Auto Limited" className="m-ob__logo" />
          <div className="m-ob__top-right">
            <span className={`m-ob__save${save === "failed" ? " m-ob__save--failed" : ""}`} role="status">
              {words}
            </span>
            <Button variant="ghost" size="sm" loading={leaving} onClick={onLeave}>
              {assist ? "Exit" : "Log out"}
            </Button>
          </div>
        </div>
      </header>

      {steps && (
        <div className="m-ob__steps">
          <div className="m-ob__wrap">
            <Stepper label="Onboarding steps" steps={steps} current={current} reached={reached} onStep={onStep} />
          </div>
        </div>
      )}

      <main className="m-ob__main">
        <div className="m-ob__wrap m-ob__stack">
          {notices}
          <div>{children}</div>
        </div>
      </main>

      <footer className="m-ob__foot">
        <div className="m-ob__wrap">
          <span>Cruz Ride Auto Limited - cral.co.ke</span>
          <span className="m-ob__foot-links">
            <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>
            <a href={whatsappLink("Hi CRAL, a question about joining")} target="_blank" rel="noopener noreferrer">
              <Icon name="whatsapp" size={16} /> WhatsApp {SUPPORT_PHONE_DISPLAY}
            </a>
          </span>
        </div>
      </footer>
    </div>
  );
}
