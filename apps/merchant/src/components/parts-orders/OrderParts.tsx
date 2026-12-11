import type { ReactNode } from "react";
import { Button, StatusBadge, formatKes } from "@cral/ui/v2";
import { CONDITION_SHORT, type PartCondition, type ShopOrder } from "../../lib/parts-products-api.js";
import { itemState, lineKeep, nextStep, notReceivedOnly, orderMoney, orderStatus } from "../../lib/parts-orders-view.js";
import "../vehicles/vehicles.css";
import "./parts-orders.css";

/**
 * A store order's page parts on v2 (Phase 7 M7b), props only: the mast
 * with what comes next, the parts, the money card, what the customer said
 * with the refund picks, and the customer. Money is the API's, gated by
 * status (`lib/parts-orders-view.ts`), never a rate. Not from a canvas
 * file: v2 tokens.
 */

export function OrderMast({ o, now, children }: { o: ShopOrder; now?: Date | undefined; children?: ReactNode }): JSX.Element {
  const s = orderStatus(o);
  const how =
    o.fulfilment === "delivery"
      ? `You deliver with your own rider${o.delivery_county ? `, to ${o.delivery_county}` : ""}`
      : "The customer collects from your shop";
  return (
    <header className="m-vh-mast">
      <div className="m-vh-mast__top">
        <StatusBadge tone={s.tone} label={s.label} />
        <span className="m-vh-mast__ref">Parts order</span>
      </div>
      <h1 className="cr-title m-vh__h">{o.ref}</h1>
      <p className="m-vh__muted">{[how, o.shop ? `from ${o.shop.name}` : null].filter(Boolean).join(" - ")}</p>
      <p className="m-vh-card__strong">{nextStep(o, now)}</p>
      {children}
    </header>
  );
}

/** The parts: each line's price, and its take-home only where `lineKeep` allows. */
export function OrderLines({ o }: { o: ShopOrder }): JSX.Element {
  return (
    <section className="m-vh-card" aria-label="Parts">
      <h2 className="m-vh-card__title">Parts</h2>
      <ul className="m-po-lines">
        {o.items.map((i) => {
          const state = itemState(i);
          const keep = lineKeep(o, i);
          return (
            <li key={i.id} className="m-po-line">
              <div className="m-po-line__main">
                <span className="m-po-line__title">
                  {i.qty} x {i.title}
                </span>
                <span className="m-po-line__sub">{CONDITION_SHORT[i.condition as PartCondition] ?? i.condition}</span>
                {/* The customer's note is the order's (`reportProblem` writes one note to every item): shown once, in the problem card. */}
                {state && <span className={i.status === "problem" ? "m-po-line__state is-problem" : "m-po-line__state"}>{state}</span>}
              </div>
              <div className="m-po-line__money">
                <strong>{formatKes(i.line.amount)}</strong>
                {keep && <span>You keep {formatKes(keep.amount)}</span>}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** What was paid and what the shop keeps, by status (`orderMoney`); nothing on a cancelled order. */
export function OrderMoneyCard({ o }: { o: ShopOrder }): JSX.Element | null {
  const m = orderMoney(o);
  if (!m) return null;
  return (
    <section className="m-vh-card" aria-label="Money">
      <h2 className="m-vh-card__title">Money</h2>
      {m.rows.length > 0 && (
        <dl className="m-vh-spec">
          {m.rows.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {m.note && <p className="m-vh__muted">{m.note}</p>}
    </section>
  );
}

/**
 * What the customer said and CRAL's note. On an open problem the shop's
 * answer goes inside (`children`: the refund picks and the two buttons).
 */
export function ProblemCard({ o, children }: { o: ShopOrder; children?: ReactNode }): JSX.Element | null {
  const open = o.status === "problem";
  if (!open && !o.resolution_note) return null;
  return (
    <section className={open ? "m-vh-note" : "m-vh-card"} aria-label="Problem">
      <h2 className="m-vh-card__title">{open ? "Problem reported" : "How it was settled"}</h2>
      {o.problem_note && (
        <>
          <span className="m-vh-card__label">What the customer said</span>
          <p className="m-po-quote">{o.problem_note}</p>
        </>
      )}
      {o.resolution_note && (
        <>
          <span className="m-vh-card__label">Note from CRAL</span>
          <p className="m-po-quote">{o.resolution_note}</p>
        </>
      )}
      {children}
    </section>
  );
}

/** The problem items to refund, as full-row labels, and the shop's two answers. */
export function RefundPicks({
  items,
  picked,
  online,
  dispute,
  onPick,
  onRefund,
  onDispute,
}: {
  items: ShopOrder["items"];
  picked: string[];
  online: boolean;
  dispute: boolean;
  onPick: (id: string, on: boolean) => void;
  onRefund: () => void;
  onDispute: () => void;
}): JSX.Element {
  return (
    <>
      {items.length > 0 && (
        <fieldset className="m-po-picks">
          {/* Not received: nothing comes back, so no "back with you". */}
          <legend>{notReceivedOnly(items) ? "Pick the parts to refund." : "Parts back with you? Pick the ones to refund."}</legend>
          {items.map((i) => (
            <label key={i.id} className="m-vh-sheet__toggle">
              <span>
                <span className="m-vh-sheet__toggle-title">
                  {i.qty} x {i.title}
                </span>
                <span className="m-vh-sheet__toggle-sub">{formatKes(i.line.amount)} back to the customer</span>
              </span>
              <input type="checkbox" checked={picked.includes(i.id)} onChange={(e) => onPick(i.id, e.target.checked)} />
            </label>
          ))}
        </fieldset>
      )}
      <div className="m-vh-mast__acts">
        {items.length > 0 && (
          <Button disabled={!online || picked.length === 0} onClick={onRefund}>
            {picked.length > 1 ? `Refund ${picked.length} parts` : "Refund the part"}
          </Button>
        )}
        {dispute && (
          <Button variant="secondary" disabled={!online} onClick={onDispute}>
            Tell CRAL why not
          </Button>
        )}
      </div>
      {!online && <p className="m-vh__muted">You're offline. You can answer when you're back.</p>}
    </>
  );
}

/** The customer: first name; phone and address only as the API sends them (a delivery while open). */
export function CustomerCard({ o }: { o: ShopOrder }): JSX.Element {
  const c = o.customer;
  return (
    <section className="m-vh-card" aria-label="Customer">
      <h2 className="m-vh-card__title">Customer</h2>
      <p className="m-vh-card__strong">{c.first_name ?? "Customer"}</p>
      {c.phone && (
        <a className="m-vh-tel" href={`tel:${c.phone}`}>
          {c.phone}
        </a>
      )}
      {c.delivery_address && <p className="m-po-quote">{c.delivery_address}</p>}
      <p className="m-vh__muted">
        {o.fulfilment === "delivery"
          ? "Their phone and address are for this delivery only, and are hidden once the order is closed."
          : "They come to your shop to collect. Check it's the part on this order."}
      </p>
    </section>
  );
}
