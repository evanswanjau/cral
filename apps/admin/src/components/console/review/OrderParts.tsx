import { useId } from "react";
import { Button, Chip, ChipRow, useOnline } from "@cral/ui/v2";
import type { AdminGarageOrder, AdminOrderQuote, GarageOrderStatus } from "../../../lib/garage-orders-api.js";
import {
  GARAGE_KINDS,
  SETTLE_NOTE_MAX,
  SETTLE_NOTE_MIN,
  canSettle,
  garageQuoteFoot,
  garageQuoteRows,
  garageQuoteTitle,
  garageQuoteWords,
  settleChoices,
  settlePoint,
  type GarageKindFilter,
  type SettleOutcome,
} from "../../../lib/garage-view.js";
import type { FactRow } from "../../../lib/orders-view.js";
import { OFFLINE_ACTION_WORDS } from "../../../lib/review-view.js";
import { Shell } from "./modals.js";

/**
 * The Orders group's shared pieces (Phase 7 O3a), on `@cral/ui/v2` tokens
 * in the review cases' idiom. Not from a canvas or preview screen. Props
 * only, no data hooks, so each renders in a test. The garage pieces (O3b)
 * are below; the parts shop's join in O3c with its screen.
 */

/** One panel of facts: an h2 and a `dl`, each value as the rules wrote it. */
export function FactSection({
  id,
  title,
  rows,
  foot,
}: {
  id: string;
  title: string;
  rows: FactRow[];
  /** A line under the facts (what the page can't show). */
  foot?: string | undefined;
}): JSX.Element {
  return (
    <section className="ops-panel" aria-labelledby={`${id}-h`}>
      <div className="ops-panel__head">
        <h2 id={`${id}-h`} className="ops-panel__title">
          {title}
        </h2>
      </div>
      <dl className="ops-kv ops-panel__pad ops-kv--wrap">
        {rows.map((r) => (
          <div key={r.label}>
            <dt>{r.label}</dt>
            <dd className="ops-prewrap">{r.value}</dd>
          </div>
        ))}
      </dl>
      {foot && <p className="ops-panel__foot">{foot}</p>}
    </section>
  );
}

/** Garage, parts or both: the list's second filter row. */
export function GarageKindChips({ kind, onKind }: { kind: GarageKindFilter; onKind: (k: GarageKindFilter) => void }): JSX.Element {
  return (
    <div className="ops-list__filters">
      <ChipRow label="Garage or parts">
        {GARAGE_KINDS.map((k) => (
          <Chip key={k.key} selected={k.key === kind} onClick={() => onKind(k.key)}>
            {k.label}
          </Chip>
        ))}
      </ChipRow>
    </div>
  );
}

/** One quote on a job: its lines, its own total and where it stands. Two lines may read the same, so rows are keyed by place. */
export function QuoteSection({ quote, status }: { quote: AdminOrderQuote; status: GarageOrderStatus }): JSX.Element {
  const foot = garageQuoteFoot(quote);
  return (
    <section className="ops-panel" aria-labelledby={`quote-${quote.id}-h`}>
      <div className="ops-panel__head">
        <h2 id={`quote-${quote.id}-h`} className="ops-panel__title">
          {garageQuoteTitle(quote)}
        </h2>
        <p className="ops-panel__sub">{garageQuoteWords(quote, status)}</p>
      </div>
      <dl className="ops-kv ops-panel__pad ops-kv--wrap">
        {garageQuoteRows(quote).map((r, i) => (
          <div key={i}>
            <dt>{r.label}</dt>
            <dd>{r.value}</dd>
          </div>
        ))}
      </dl>
      {foot && <p className="ops-panel__foot">{foot}</p>}
    </section>
  );
}

/** The settle sheet's body: pick an outcome, read what it does, say how it was settled. */
export function SettleFields({
  order,
  outcome,
  note,
  busy,
  onOutcome,
  onNote,
}: {
  order: Pick<AdminGarageOrder, "kind" | "merchant_net">;
  outcome: SettleOutcome | null;
  note: string;
  busy: boolean;
  onOutcome: (o: SettleOutcome) => void;
  onNote: (note: string) => void;
}): JSX.Element {
  const id = useId();
  return (
    <div className="ops-sheet-body">
      <fieldset className="ops-choice" disabled={busy}>
        <legend className="ops-label">How is it settled?</legend>
        {settleChoices(order).map((c, i) => (
          <label key={c.key} className={c.key === outcome ? "ops-choice__opt is-on" : "ops-choice__opt"}>
            <input
              type="radio"
              name={`${id}-outcome`}
              value={c.key}
              checked={c.key === outcome}
              data-autofocus={(outcome ? c.key === outcome : i === 0) ? true : undefined}
              onChange={() => onOutcome(c.key)}
            />
            <span>{c.label}</span>
          </label>
        ))}
      </fieldset>
      <div aria-live="polite">
        {outcome && <p className={`ops-callout ops-tone--${outcome === "refund" ? "rejected" : "pending"}`}>{settlePoint(order, outcome)}</p>}
      </div>
      <div>
        <label className="ops-label" htmlFor={`${id}-note`}>
          {`How it was settled. The customer and the ${order.kind === "part" ? "dealer" : "garage"} both read this.`}
        </label>
        <textarea
          id={`${id}-note`}
          className="ops-textarea"
          value={note}
          maxLength={SETTLE_NOTE_MAX}
          disabled={busy}
          aria-required
          aria-describedby={`${id}-hint`}
          onChange={(e) => onNote(e.target.value)}
        />
        <p id={`${id}-hint`} className="ops-hintline">
          {`At least ${SETTLE_NOTE_MIN} characters.`}
        </p>
      </div>
    </div>
  );
}

/**
 * Settle a garage problem: release or refund. The outcome and the note
 * are the page's state, so a failure that closes the sheet loses neither.
 */
export function SettleSheet({
  order,
  outcome,
  note,
  busy,
  onOutcome,
  onNote,
  onConfirm,
  onClose,
}: {
  order: Pick<AdminGarageOrder, "kind" | "merchant_net" | "ref">;
  outcome: SettleOutcome | null;
  note: string;
  busy: boolean;
  onOutcome: (o: SettleOutcome) => void;
  onNote: (note: string) => void;
  onConfirm: (input: { outcome: SettleOutcome; note: string }) => void;
  onClose: () => void;
}): JSX.Element | null {
  const online = useOnline();
  const cta = settleChoices(order).find((c) => c.key === outcome)?.cta ?? "Settle";
  return (
    <Shell
      title={`Settle ${order.ref}`}
      sub="This can't be undone."
      busy={busy}
      onClose={onClose}
      footer={
        <div className="ops-sheet-foot">
          {!online && <p className="ops-sheet-foot__offline">{OFFLINE_ACTION_WORDS}</p>}
          <div className="ops-sheet-foot__acts">
            <Button variant="ghost" disabled={busy} onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant={outcome === "refund" ? "danger" : "primary"}
              disabled={!canSettle({ busy, online, outcome, note })}
              loading={busy}
              onClick={() => {
                if (outcome) onConfirm({ outcome, note: note.trim() });
              }}
            >
              {cta}
            </Button>
          </div>
        </div>
      }
    >
      <SettleFields order={order} outcome={outcome} note={note} busy={busy} onOutcome={onOutcome} onNote={onNote} />
    </Shell>
  );
}
