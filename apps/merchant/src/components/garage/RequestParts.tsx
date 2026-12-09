import { Link } from "react-router-dom";
import { Button, StatusBadge } from "@cral/ui/v2";
import { requestTitle, type GarageRequest } from "../../lib/garage-api.js";
import { kindWords, nairobiTime, quoteFacts, quoteValidity, requestActions, requestStatus, showsKeep, showsTakeHome, slipLines } from "../../lib/garage-view.js";
import { QuoteSlip } from "./QuoteSlip.js";
import "../vehicles/vehicles.css";
import "./garage.css";

/**
 * The quote request page's parts on v2 (Phase 7 M6b), props only: the
 * mast, what was asked, how it ended, and the quote out. Same rules as the
 * API (`lib/garage-view.ts`). Not from a canvas file: v2 tokens.
 */

export function RequestMast({ r }: { r: GarageRequest }): JSX.Element {
  const s = requestStatus(r);
  const facts: [string, string][] = [];
  if (r.car) facts.push(["Plate", r.car.plate]);
  if (r.car?.chassis_number) facts.push(["Chassis", r.car.chassis_number]);
  if (r.kind === "part" && r.delivery_address) facts.push(["Deliver to", r.delivery_address]);
  facts.push(["Asked", nairobiTime(r.created_at)]);
  return (
    <>
      <header className="m-vh-mast">
        <div className="m-vh-mast__top">
          <StatusBadge tone={s.tone} label={s.label} />
          <span className="m-vh-mast__ref">{r.kind === "part" ? "Parts request" : "Garage request"}</span>
        </div>
        <h1 className="cr-title m-vh__h">{r.car ? `${r.car.year} ${r.car.make} ${r.car.model}` : "A car"}</h1>
        <p className="m-vh__muted">
          {[requestTitle(r), r.county, r.customer_first_name ? `from ${r.customer_first_name}` : null, r.outlet ? `to ${r.outlet.name}` : null]
            .filter(Boolean)
            .join(" - ")}
        </p>
      </header>
      <section className="m-vh-card">
        <h2 className="m-vh-card__title">{r.kind === "part" ? "The part they need" : "What the car needs"}</h2>
        <p className="m-gq__desc">{r.description}</p>
        <dl className="m-vh-spec">
          {facts.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      </section>
    </>
  );
}

/** How the request ended for this merchant; nothing while it is open. */
export function RequestOutcome({ r }: { r: GarageRequest }): JSX.Element | null {
  const kw = kindWords(r.kind);
  const q = r.my_quote;
  if (q?.status === "accepted" && q.order_id) {
    return (
      <section className="m-vh-card">
        <p className="m-vh-card__strong">
          {r.status === "cancelled"
            ? "The customer accepted your quote, then cancelled before paying. Nothing is owed either way."
            : "The customer accepted your quote."}
        </p>
        <div>
          <Link to={`/garage/orders/${q.order_id}`} className="cr-btn cr-btn--secondary cr-btn--sm">
            <span className="cr-btn__face">
              <span className="cr-btn__label">Open the {kw.thing}</span>
            </span>
          </Link>
        </div>
      </section>
    );
  }
  let words: string | null = null;
  if (r.declined) words = kw.declined;
  else if (r.status === "cancelled") words = "The customer closed this request. It can't be quoted any more.";
  else if (r.status === "accepted") words = q?.status === "superseded" ? kw.other : "The customer took another quote. This request is closed.";
  if (!words) return null;
  return (
    <section className="m-vh-card">
      <p className="m-vh-card__strong">{words}</p>
    </section>
  );
}

/** The merchant's quote while out or accepted: the API's lines, total and take-home. */
export function SentQuote({
  r,
  online,
  onChange,
  onWithdraw,
}: {
  r: GarageRequest;
  online: boolean;
  onChange: () => void;
  onWithdraw: () => void;
}): JSX.Element | null {
  const q = r.my_quote;
  if (!showsTakeHome(q)) return null;
  const a = requestActions(r);
  const validity = quoteValidity(r);
  const expired = r.status === "open" && q.status === "sent" && q.expired;
  return (
    <section className="m-vh-card" aria-label="Your quote">
      <div className="m-vh-card__head">
        <h2 className="m-vh-card__title">Your quote</h2>
        {validity && <span className={expired ? "m-vh-card__label" : "m-vh__muted"}>{validity}</span>}
      </div>
      <QuoteSlip
        title={`Sent ${nairobiTime(q.sent_at)}`}
        lines={slipLines(q.lines)}
        totalCents={q.total.amount}
        keepCents={showsKeep(r) ? q.take_home.amount : null}
        facts={quoteFacts(q, r.kind)}
      />
      {q.note && <p className="m-vh__muted">Your note: {q.note}</p>}
      {expired && a.open && <p className="m-vh__muted">The customer can't accept an expired quote. Send it again to make it valid for another 48 hours.</p>}
      {(a.change || a.withdraw) && (
        <div className="m-vh-mast__acts">
          {a.change && (
            <Button variant={expired ? "primary" : "secondary"} size="sm" onClick={onChange}>
              {a.change}
            </Button>
          )}
          {a.withdraw && (
            <Button variant="ghost" size="sm" disabled={!online} onClick={onWithdraw}>
              Withdraw quote
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
