import type { ReactNode } from "react";
import { Button, PriceSlip, StatusBadge, formatKes, type SlipLine } from "@cral/ui/v2";
import { CONDITION_LABELS, FULFILMENT_LABELS, LINE_LABELS, type GarageQuote, type OrderQuote } from "../../lib/garage-api.js";
import { fmtDateTime, fmtDay, quoteState } from "../../lib/garage-status.js";
import "./garage.css";

/**
 * A garage's or dealer's quote on v2 (Phase 7 C7a): who, then the
 * itemised slip with the API's own total, then the one action. Props
 * only, so every state is testable without a network. "Visited by CRAL"
 * shows only from a real `visited_on`.
 */

function slipLines(lines: GarageQuote["lines"]): SlipLine[] {
  return lines.map((l, i) => ({ id: String(i), label: l.description, detail: LINE_LABELS[l.kind] ?? l.kind, cents: l.amount.amount }));
}

function days(q: Pick<GarageQuote, "days_needed" | "part_condition">): string {
  const n = q.days_needed;
  const d = `${n} ${n === 1 ? "day" : "days"}`;
  return q.part_condition !== null ? `Within ${d}` : `${d} of work`;
}

export interface QuoteCardProps {
  q: GarageQuote;
  /** Its place in the list, cheapest first as the API sends them. */
  rank: number;
  /** The cheapest still-valid quote, when there are two or more. */
  best?: boolean;
  /** Only while the request is open. */
  onAccept?: (() => void) | undefined;
  busy?: boolean;
  /** Another quote is being accepted, or the tab is offline. */
  disabled?: boolean;
  headingLevel?: "h2" | "h3";
}

export function QuoteCard({ q, rank, best = false, onAccept, busy = false, disabled = false, headingLevel = "h2" }: QuoteCardProps): JSX.Element {
  const isPart = q.part_condition !== null;
  const H = headingLevel;
  return (
    <article className={`cral-quote${best ? " cral-quote--best" : ""}${q.expired ? " cral-quote--old" : ""}`}>
      <div className="cral-quote__top">
        <div style={{ minWidth: 0 }}>
          <p className="cral-quote__kicker">{best ? "Lowest price" : `Quote ${rank + 1}`}</p>
          <H className="cral-quote__h">{q.outlet?.name ?? (isPart ? "A parts dealer" : "A garage")}</H>
          {q.outlet && (
            <p className="cral-quote__meta">
              {q.outlet.address}, {q.outlet.county}
            </p>
          )}
          {q.outlet?.visited_on && <p className="cral-quote__meta">Visited by CRAL on {fmtDay(q.outlet.visited_on)}</p>}
        </div>
        <p className="cral-quote__meta">{days(q)}</p>
      </div>

      {q.part_condition && q.fulfilment && (
        <div className="cral-quote__chips">
          <span className="cral-quote__chip">{CONDITION_LABELS[q.part_condition]}</span>
          <span className="cral-quote__chip">{FULFILMENT_LABELS[q.fulfilment]}</span>
        </div>
      )}

      <PriceSlip title="Price" lines={slipLines(q.lines)} totalCents={q.total.amount} />

      {q.note && <p className="cral-quote__note">&ldquo;{q.note}&rdquo;</p>}
      <p className={`cral-quote__valid${q.expired ? " is-late" : ""}`}>
        {q.expired
          ? `Expired ${fmtDateTime(q.valid_until)}. The ${isPart ? "dealer" : "garage"} can send a new price.`
          : `Price valid until ${fmtDateTime(q.valid_until)}.`}
      </p>
      {onAccept && !q.expired && (
        <Button size="lg" block loading={busy} disabled={busy || disabled} onClick={onAccept}>
          {`Accept and pay ${formatKes(q.total.amount)}`}
        </Button>
      )}
    </article>
  );
}

/** A quote on the order page: the one accepted, or extra work found. */
export function OrderQuoteCard({ q, title, children }: { q: OrderQuote; title: string; children?: ReactNode }): JSX.Element {
  const tone = q.paid_at ? "verified" : q.status === "accepted" ? "review" : q.status === "sent" && !q.expired ? "pending" : "rejected";
  return (
    <article className="cral-quote">
      <div className="cral-quote__top">
        <h2 className="cral-quote__h">{title}</h2>
        <StatusBadge tone={tone} label={quoteState(q)} />
      </div>
      <PriceSlip title="Price" lines={slipLines(q.lines)} totalCents={q.total.amount} />
      {q.note && <p className="cral-quote__note">&ldquo;{q.note}&rdquo;</p>}
      {children}
    </article>
  );
}
