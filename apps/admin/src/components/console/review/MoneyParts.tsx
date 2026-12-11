import { Link } from "react-router-dom";
import { Button, useOnline } from "@cral/ui/v2";
import type { PayoutAttempt, PayoutRunDetail } from "../../../lib/payouts-api.js";
import {
  CHECKED_WORDS,
  REAL_MONEY_WORDS,
  attemptView,
  canSend,
  destinationText,
  lineView,
  payTitle,
  retryWords,
  type PayoutLine,
} from "../../../lib/payouts-view.js";
import { OFFLINE_ACTION_WORDS } from "../../../lib/review-view.js";
import { Shell } from "./modals.js";

/**
 * The Money group's pieces (Phase 7 O4), on `@cral/ui/v2` in the Orders
 * cases' idiom. Not from a canvas or preview screen. Props only, no data
 * hooks, so each renders in a test (the sheet's body, not its portal).
 */

/** Every attempt to pay the run, newest first as the API sends them. */
export function AttemptsSection({ attempts }: { attempts: PayoutAttempt[] }): JSX.Element {
  return (
    <section className="ops-panel" aria-labelledby="attempts-h">
      <div className="ops-panel__head">
        <h2 id="attempts-h" className="ops-panel__title">
          Payment attempts
        </h2>
      </div>
      <ul className="ops-lines">
        {attempts.map((a) => {
          const v = attemptView(a);
          return (
            <li key={a.id} className="ops-lines__row">
              <span className="ops-lines__text">
                <span className="ops-lines__main">
                  <span>{v.title}</span> <span className="ops-lines__sum">{v.amount}</span>
                </span>{" "}
                <span className="ops-lines__sub">{v.detail}</span>{" "}
                {v.reason && <span className={v.failed ? "ops-lines__sub is-red" : "ops-lines__sub"}>{v.reason}</span>}{" "}
                {v.ref && <span className="ops-lines__sub">{`Reference ${v.ref}`}</span>}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** What the run pays for, one line each with the API's own figures. `linkFor` gives a job's page, or null. */
export function JobsSection({ lines, linkFor }: { lines: PayoutLine[]; linkFor: (l: PayoutLine) => string | null }): JSX.Element {
  return (
    <section className="ops-panel" aria-labelledby="jobs-h">
      <div className="ops-panel__head">
        <h2 id="jobs-h" className="ops-panel__title">
          Jobs in this run
        </h2>
      </div>
      <ul className="ops-lines">
        {lines.map((l) => {
          const v = lineView(l);
          const to = linkFor(l);
          return (
            <li key={l.id} className="ops-lines__row">
              <span className="ops-lines__text">
                <span className="ops-lines__main">
                  {to ? (
                    <Link to={to} className="ops-review__link">
                      {v.title}
                    </Link>
                  ) : (
                    <span>{v.title}</span>
                  )}{" "}
                  <span className="ops-lines__sum">{v.net}</span>
                </span>{" "}
                <span className="ops-lines__sub">{v.detail}</span> <span className="ops-lines__sub">{v.split}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

type PayRun = Pick<PayoutRunDetail, "ref" | "status" | "sendable" | "destination" | "attempts" | "last_attempt">;

/** The pay sheet's body. A retry also says what to look for and asks for the statement tick. */
export function PayFields({
  run,
  retry,
  unclear,
  ticked,
  busy,
  onTick,
}: {
  run: PayRun;
  /** The statement has to be checked first. */
  retry: boolean;
  /** The last press ended with no usable answer. */
  unclear: boolean;
  ticked: boolean;
  busy: boolean;
  onTick: (on: boolean) => void;
}): JSX.Element {
  return (
    <div className="ops-sheet-body">
      {/* The sheet opens here, not on a button, so the words are read first. */}
      <p className="ops-label" tabIndex={-1} data-autofocus>
        {`To ${destinationText(run.destination)}.`}
      </p>
      <p className="ops-callout ops-tone--pending">{REAL_MONEY_WORDS}</p>
      {retry && (
        <>
          <div className="ops-callout ops-callout--stack ops-tone--rejected">
            {retryWords(run, unclear).map((w) => (
              <p key={w}>{w}</p>
            ))}
          </div>
          <label className={ticked ? "ops-choice__opt is-on" : "ops-choice__opt"}>
            <input type="checkbox" checked={ticked} disabled={busy} onChange={(e) => onTick(e.target.checked)} />
            <span>{CHECKED_WORDS}</span>
          </label>
        </>
      )}
    </div>
  );
}

/** Confirm a payout. The tick and the key are the page's state. */
export function PaySheet({
  run,
  retry,
  unclear,
  ticked,
  busy,
  checking,
  onTick,
  onConfirm,
  onClose,
}: {
  run: PayRun & Pick<PayoutRunDetail, "can_pay">;
  retry: boolean;
  unclear: boolean;
  ticked: boolean;
  busy: boolean;
  /** The run is being read again: Send is off until it lands. */
  checking: boolean;
  onTick: (on: boolean) => void;
  onConfirm: () => void;
  onClose: () => void;
}): JSX.Element {
  const online = useOnline();
  return (
    <Shell
      title={payTitle(run)}
      busy={busy}
      onClose={onClose}
      footer={
        <div className="ops-sheet-foot">
          {!online && <p className="ops-sheet-foot__offline">{OFFLINE_ACTION_WORDS}</p>}
          <div className="ops-sheet-foot__acts">
            <Button variant="ghost" disabled={busy} onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" disabled={!canSend({ busy, checking, online, run, retry, ticked })} loading={busy || checking} onClick={onConfirm}>
              Send payout
            </Button>
          </div>
        </div>
      }
    >
      <PayFields run={run} retry={retry} unclear={unclear} ticked={ticked} busy={busy || checking} onTick={onTick} />
    </Shell>
  );
}
