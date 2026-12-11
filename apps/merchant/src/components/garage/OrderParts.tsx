import type { ReactNode } from "react";
import { Button, StatusBadge, formatKes } from "@cral/ui/v2";
import { CONDITION_LABELS, FULFILMENT_LABELS, SERVICE_LABELS } from "../../lib/garage-api.js";
import type { GarageOrder, OrderQuote } from "../../lib/garage-orders-api.js";
import { nextStep, orderMoney, orderStatusView, orderWords, quoteKeep, quoteState, quoteTotalLabel } from "../../lib/garage-jobs-view.js";
import { quoteFacts, slipLines } from "../../lib/garage-view.js";
import { QuoteSlip } from "./QuoteSlip.js";
import "../vehicles/vehicles.css";
import "./garage.css";

/**
 * The job page's parts on v2 (Phase 7 M6c), props only: the mast with
 * what comes next, each quote on the order, the money card and what the
 * customer said. Money is the API's, gated by status
 * (`lib/garage-jobs-view.ts`). A parts order (PT1) reads as a dealer's
 * order. Not from a canvas file: v2 tokens.
 */

export function OrderMast({ o, children }: { o: GarageOrder; children?: ReactNode }): JSX.Element {
  const s = orderStatusView(o);
  const w = orderWords(o.kind);
  const what = o.kind === "part" ? (o.part_name ?? w.fallback) : o.service_type ? (SERVICE_LABELS[o.service_type] ?? o.service_type) : w.fallback;
  const facts: [string, string][] = [];
  if (o.car) facts.push(["Plate", o.car.plate]);
  if (o.kind === "part" && o.fulfilment) facts.push(["How", FULFILMENT_LABELS[o.fulfilment]]);
  if (o.kind === "part" && o.fulfilment === "delivered" && o.delivery_address) facts.push(["Deliver to", o.delivery_address]);
  return (
    <>
      <header className="m-vh-mast">
        <div className="m-vh-mast__top">
          <StatusBadge tone={s.tone} label={s.label} />
          <span className="m-vh-mast__ref">{`${w.ref} ${o.ref}`}</span>
        </div>
        <h1 className="cr-title m-vh__h">{o.car ? `${o.car.year} ${o.car.make} ${o.car.model}` : "A car"}</h1>
        <p className="m-vh__muted">
          {[
            what,
            o.part_condition ? CONDITION_LABELS[o.part_condition] : null,
            o.customer_first_name ? `for ${o.customer_first_name}` : null,
            o.outlet ? `at ${o.outlet.name}` : null,
          ]
            .filter(Boolean)
            .join(" - ")}
        </p>
        <p className="m-vh-card__strong">{nextStep(o)}</p>
        {children}
      </header>
      <section className="m-vh-card">
        <h2 className="m-vh-card__title">{o.kind === "part" ? "The part they need" : "What the car needs"}</h2>
        {o.description && <p className="m-gq__desc">{o.description}</p>}
        {facts.length > 0 && (
          <dl className="m-vh-spec">
            {facts.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>
    </>
  );
}

/** One quote on the order: the API's lines and total; take-home only where `quoteKeep` allows. */
export function OrderQuoteCard({
  o,
  q,
  online,
  onWithdraw,
}: {
  o: GarageOrder;
  q: OrderQuote;
  online: boolean;
  /** Only on the open extra. */
  onWithdraw?: (() => void) | undefined;
}): JSX.Element {
  const w = orderWords(o.kind);
  const expired = q.status === "sent" && q.expired;
  return (
    <section className="m-vh-card" aria-label={q.kind === "original" ? w.original : "Extra work"}>
      <div className="m-vh-card__head">
        <h2 className="m-vh-card__title">{q.kind === "original" ? w.original : "Extra work"}</h2>
        <span className={expired ? "m-vh-card__label" : "m-vh__muted"}>{quoteState(o, q)}</span>
      </div>
      <QuoteSlip
        title={q.kind === "original" ? "Your quote" : "Extra-work quote"}
        lines={slipLines(q.lines)}
        totalCents={q.total.amount}
        totalLabel={quoteTotalLabel(o, q)}
        keepCents={quoteKeep(o, q)}
        facts={quoteFacts(q, o.kind)}
        announce={false}
      />
      {q.note && <p className="m-vh__muted">Your note: {q.note}</p>}
      {onWithdraw && (
        <>
          {expired && <p className="m-vh__muted">The customer can't accept an expired quote. Withdraw it to mark the car ready or send a new one.</p>}
          <div className="m-vh-mast__acts">
            <Button variant={expired ? "primary" : "secondary"} size="sm" disabled={!online} onClick={onWithdraw}>
              Withdraw extra-work quote
            </Button>
          </div>
        </>
      )}
    </section>
  );
}

/** What was paid and what the merchant keeps, by status (`orderMoney`); nothing while unpaid or cancelled. */
export function OrderMoneyCard({ o }: { o: GarageOrder }): JSX.Element | null {
  const m = orderMoney(o);
  if (!m) return null;
  const thing = o.kind === "part" ? "order" : "job";
  return (
    <section className="m-vh-card" aria-label="Money">
      <h2 className="m-vh-card__title">Money</h2>
      {m.paidCents !== null && (
        <dl className="m-vh-spec">
          <div>
            <dt>Paid by the customer for this {thing} so far</dt>
            <dd>{formatKes(m.paidCents)}</dd>
          </div>
          {m.keepCents !== null && (
            <div>
              <dt>You keep, after CRAL's service fee</dt>
              <dd>{formatKes(m.keepCents)}</dd>
            </div>
          )}
        </dl>
      )}
      <p className="m-vh__muted">{m.note}</p>
    </section>
  );
}

/** What the customer said and how CRAL settled it (v1's rule for when it shows). */
export function ProblemCard({ o }: { o: GarageOrder }): JSX.Element | null {
  if (!o.problem_note || !(o.status === "problem" || o.status === "refunded" || o.confirmed_by === "ops")) return null;
  return (
    <section className="m-vh-card" aria-label="What the customer said">
      <h2 className="m-vh-card__title">What the customer said</h2>
      <p className="m-gq__desc">{o.problem_note}</p>
      {o.resolution_note && (
        <>
          <h3 className="m-vh-card__title">How CRAL settled it</h3>
          <p className="m-gq__desc">{o.resolution_note}</p>
        </>
      )}
    </section>
  );
}
