import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Button, Skeleton, StatusBadge, formatKes } from "@cral/ui/v2";
import type { PayoutQuery, PayoutRunDetail, PayoutRunLine } from "../../lib/payouts-api.js";
import {
  clean,
  codeWords,
  countWords,
  footnoteWords,
  lineDates,
  lineTarget,
  nairobiDate,
  payoutStatus,
  plateWords,
  queryStatus,
  runLine,
} from "../../lib/payout-view.js";
import "../vehicles/vehicles.css";
import "./payouts.css";

/**
 * One payout run's page parts on v2 (Phase 7 M8), props only: the mast
 * (status, net, where it went, the transaction code), the lines, the
 * totals, the API's footnote and the merchant's queries. Every figure is
 * the API's (`serializeRun`, `serializeLine`) through `formatKes`; the
 * shilling commission shows as v1 did, never a rate. Not from a canvas
 * file: v2 tokens.
 */

export function PayoutMast({ run, now, children }: { run: PayoutRunDetail; now?: Date | undefined; children?: ReactNode }): JSX.Element {
  const s = payoutStatus(run.status);
  const code = codeWords(run);
  return (
    <header className="m-vh-mast">
      <div className="m-vh-mast__top">
        <StatusBadge tone={s.tone} label={s.label} />
        <span className="m-vh-mast__ref">Payout</span>
      </div>
      <h1 className="cr-title m-vh__h">{run.ref}</h1>
      <p className="m-pay-mast__amount">{formatKes(run.net.amount)}</p>
      <p className="m-vh-card__strong">{runLine(run, now)}</p>
      <dl className="m-pay-code">
        <div>
          <dt>{code.label}</dt>
          <dd>{code.value}</dd>
        </div>
      </dl>
      {children}
    </header>
  );
}

function LineBody({ line }: { line: PayoutRunLine }): JSX.Element {
  return (
    <>
      <span className="m-pay-line__main">
        <span className="m-pay-line__title">
          {clean(line.booking_ref)} - {clean(line.hirer_name)}
        </span>
        <span className="m-pay-line__sub">
          {plateWords(line.vehicle_registration)} - {lineDates(line)}
        </span>
      </span>
      {/* Each amount carries its label: hidden beside the header row on a wide screen, shown when the amounts stack. */}
      <span className="m-pay-line__amt">
        <span className="m-pay-line__k">Charged</span> {formatKes(line.gross.amount)}
      </span>
      <span className="m-pay-line__amt">
        <span className="m-pay-line__k">CRAL commission</span> {formatKes(line.commission.amount)}
      </span>
      <span className="m-pay-line__amt is-net">
        <span className="m-pay-line__k">To you</span> {formatKes(line.net.amount)}
      </span>
    </>
  );
}

/** The run's lines: bookings and orders, each a link where it still opens somewhere (`lineTarget`). */
export function PayoutLines({ run }: { run: PayoutRunDetail }): JSX.Element {
  return (
    <section className="m-vh-card" aria-label="In this payout">
      <div className="m-vh-card__head">
        <h2 className="m-vh-card__title">In this payout</h2>
        <span className="m-vh__muted">{countWords(run.lines)}</span>
      </div>
      <div className="m-pay-lines__head" aria-hidden="true">
        <span>Item</span>
        <span>Charged</span>
        <span>CRAL commission</span>
        <span>To you</span>
      </div>
      <ul className="m-pay-lines">
        {run.lines.map((line) => {
          const to = lineTarget(line);
          return (
            <li key={line.id}>
              {to ? (
                <Link to={to} className="m-pay-line">
                  <LineBody line={line} />
                </Link>
              ) : (
                <div className="m-pay-line">
                  <LineBody line={line} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <PayoutTotals run={run} />
    </section>
  );
}

/** The run's totals: `gross`, `commission`, `net` as the API sends them (the sum of the line snapshots). */
export function PayoutTotals({ run }: { run: Pick<PayoutRunDetail, "gross" | "commission" | "net"> }): JSX.Element {
  return (
    <dl className="m-pay-totals">
      <div>
        <dt>Charged</dt>
        <dd>{formatKes(run.gross.amount)}</dd>
      </div>
      <div>
        <dt>CRAL commission</dt>
        <dd>{formatKes(run.commission.amount)}</dd>
      </div>
      <div className="is-net">
        <dt>Net to you</dt>
        <dd>{formatKes(run.net.amount)}</dd>
      </div>
    </dl>
  );
}

/** The API's footnote (`composeFootnote`), except on a scheduled run. */
export function PayoutFootnote({ run }: { run: PayoutRunDetail }): JSX.Element | null {
  const words = footnoteWords(run);
  return words ? <p className="m-vh__muted">{words}</p> : null;
}

/** The merchant's queries on this run, newest first, with their own loading and error. */
export function PayoutQueries({
  queries,
  loading,
  failed,
  onRetry,
}: {
  queries: PayoutQuery[] | undefined;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
}): JSX.Element | null {
  let body: JSX.Element;
  if (queries) {
    if (queries.length === 0) return null;
    body = (
      <ul className="m-pay-queries">
        {queries.map((q) => {
          const s = queryStatus(q);
          return (
            <li key={q.id} className="m-pay-query">
              <StatusBadge tone={s.tone} label={s.label} />
              <p className="m-pay-query__msg">{clean(q.message)}</p>
              <span className="m-vh__muted">Sent {nairobiDate(q.created_at)}</span>
              {s.response && <p className="m-pay-query__msg">{s.response}</p>}
            </li>
          );
        })}
      </ul>
    );
  } else if (loading) {
    body = <Skeleton h={56} r={12} />;
  } else if (failed) {
    body = (
      <div className="m-vh__foot">
        <p className="m-vh__muted">Your queries didn't load.</p>
        <Button variant="secondary" size="sm" onClick={onRetry}>
          Try again
        </Button>
      </div>
    );
  } else {
    return null;
  }
  return (
    <section className="m-vh-card" aria-label="Your queries">
      <h2 className="m-vh-card__title">Your queries</h2>
      {body}
    </section>
  );
}
