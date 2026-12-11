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
import type { AdminStoreOrder } from "../../../lib/parts-api.js";
import {
  REFUND_CAP_WORDS,
  STORE_NOTE_MAX,
  STORE_NOTE_MIN,
  canSettleStore,
  itemMoney,
  itemState,
  itemTitle,
  settleCta,
  settleFeeWords,
  settleOutcomeWords,
  settlePlan,
  type StoreItem,
} from "../../../lib/parts-orders-view.js";
import { OFFLINE_ACTION_WORDS } from "../../../lib/review-view.js";
import { Shell } from "./modals.js";

/**
 * The Orders group's shared pieces (Phase 7 O3a), on `@cral/ui/v2` tokens
 * in the review cases' idiom. Not from a canvas or preview screen. Props
 * only, no data hooks, so each renders in a test. The garage pieces (O3b)
 * and the parts shop's (O3c) are below.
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

/**
 * A parts order's lines, each with its own amount. On an open problem the
 * reported ones are checkboxes: ticked is refunded, the rest released.
 */
export function StoreItemsSection({
  items,
  picking,
  picked,
  busy,
  onToggle,
}: {
  items: StoreItem[];
  /** The order has an open problem. */
  picking: boolean;
  picked: string[];
  busy: boolean;
  onToggle: (id: string) => void;
}): JSX.Element {
  return (
    <section className="ops-panel" aria-labelledby="items-h">
      <div className="ops-panel__head">
        <h2 id="items-h" className="ops-panel__title">
          Parts
        </h2>
        {picking && <p className="ops-panel__sub">Tick the parts to refund. The other reported parts are released to the shop.</p>}
      </div>
      <ul className="ops-lines">
        {items.map((i) => {
          const state = itemState(i);
          const money = itemMoney(i);
          const body = (
            <span className="ops-lines__text">
              <span className="ops-lines__main">
                <span>{itemTitle(i)}</span> <span className="ops-lines__sum">{money.line}</span>
              </span>
              {state && <span className={i.status === "problem" ? "ops-lines__sub is-red" : "ops-lines__sub"}>{state}</span>}{" "}
              <span className="ops-lines__sub">{money.commission}</span>
            </span>
          );
          return (
            <li key={i.id}>
              {picking && i.status === "problem" ? (
                <label className="ops-lines__row ops-lines__row--pick">
                  <input type="checkbox" checked={picked.includes(i.id)} disabled={busy} onChange={() => onToggle(i.id)} />
                  <span className="cr-visually-hidden">Refund</span> {body}
                </label>
              ) : (
                <div className="ops-lines__row">{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function SettleGroup({ title, items, none, focus = false }: { title: string; items: StoreItem[]; none: string; focus?: boolean }): JSX.Element {
  return (
    <div>
      {/* The sheet opens on the first of these, not on the note, so the lists are read first. */}
      <h3 className="ops-label" tabIndex={focus ? -1 : undefined} data-autofocus={focus ? true : undefined}>
        {title}
      </h3>
      {items.length === 0 ? (
        <p className="ops-hintline">{none}</p>
      ) : (
        <ul className="ops-lines ops-lines--box">
          {items.map((i) => (
            <li key={i.id} className="ops-lines__row">
              <span className="ops-lines__main">
                <span>{itemTitle(i)}</span> <span className="ops-lines__sum">{itemMoney(i).line}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

type StoreSettleOrder = Pick<AdminStoreOrder, "items" | "delivery_fee">;

/** The parts settle sheet's body: which lines go which way, what that does, and the note. No total: the API decides it. */
export function StoreSettleFields({
  order,
  picked,
  note,
  busy,
  onNote,
}: {
  order: StoreSettleOrder;
  picked: string[];
  note: string;
  busy: boolean;
  onNote: (note: string) => void;
}): JSX.Element {
  const id = useId();
  const plan = settlePlan(order.items, picked);
  const fee = settleFeeWords(plan, order.delivery_fee);
  return (
    <div className="ops-sheet-body">
      <SettleGroup title="Refund to the customer" items={plan.refund} none="None. No part is ticked." focus />
      <SettleGroup title="Release to the shop" items={plan.release} none="None of the reported parts." />
      {plan.already.length > 0 && <p className="ops-hintline">{`Already refunded, left as it is: ${plan.already.map(itemTitle).join(", ")}.`}</p>}
      <div className={`ops-callout ops-callout--stack ops-tone--${plan.refund.length ? "rejected" : "pending"}`}>
        <p>{settleOutcomeWords(plan)}</p>
        {fee && <p>{fee}</p>}
        {plan.refund.length > 0 && <p>{REFUND_CAP_WORDS}</p>}
      </div>
      <div>
        <label className="ops-label" htmlFor={`${id}-note`}>
          Your decision. The customer and the shop both read this.
        </label>
        <textarea
          id={`${id}-note`}
          className="ops-textarea"
          value={note}
          maxLength={STORE_NOTE_MAX}
          disabled={busy}
          aria-required
          aria-describedby={`${id}-hint`}
          onChange={(e) => onNote(e.target.value)}
        />
        <p id={`${id}-hint`} className="ops-hintline">
          {`At least ${STORE_NOTE_MIN} characters.`}
        </p>
      </div>
    </div>
  );
}

/**
 * Confirm settling a parts problem. The ticks and the note are the page's
 * state, so a failure that closes the sheet loses neither.
 */
export function StoreSettleSheet({
  order,
  picked,
  note,
  busy,
  checking,
  onNote,
  onConfirm,
  onClose,
}: {
  order: StoreSettleOrder & Pick<AdminStoreOrder, "ref">;
  picked: string[];
  note: string;
  busy: boolean;
  /** The order is being read again: Confirm is off until it lands. */
  checking: boolean;
  onNote: (note: string) => void;
  onConfirm: (input: { refundItemIds: string[]; note: string }) => void;
  onClose: () => void;
}): JSX.Element {
  const online = useOnline();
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
              variant={picked.length ? "danger" : "primary"}
              disabled={!canSettleStore({ busy: busy || checking, online, note })}
              loading={busy || checking}
              onClick={() => onConfirm({ refundItemIds: picked, note: note.trim() })}
            >
              {settleCta(picked.length)}
            </Button>
          </div>
        </div>
      }
    >
      <StoreSettleFields order={order} picked={picked} note={note} busy={busy} onNote={onNote} />
    </Shell>
  );
}
