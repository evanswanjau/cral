import { useEffect, useId, useRef, useState } from "react";
import { Button, Field, Select } from "@cral/ui/v2";
import { ApiClientError } from "../../lib/api.js";
import {
  CONDITIONS,
  CONDITION_LABELS,
  FULFILMENT_LABELS,
  previewQuote,
  useSendQuote,
  type Fulfilment,
  type GarageRequest,
  type PartCondition,
  type QuoteLineInput,
  type RequestKind,
} from "../../lib/garage-api.js";
import {
  MAX_NOTE,
  apiField,
  badLines,
  draftFrom,
  kindWords,
  previewLines,
  quoteBody,
  refusalWords,
  slipLines,
  type QuoteDraft,
  type QuoteField,
} from "../../lib/garage-view.js";
import type { Money } from "../../lib/vehicles-api.js";
import { QuoteLinesEditor } from "./QuoteLinesEditor.js";
import { QuoteSlip } from "./QuoteSlip.js";
import "../vehicles/vehicles.css";
import "./garage.css";

/** The API's answer with the lines it priced, so a stale slip still matches its total. */
type Preview = { key: string; lines: QuoteLineInput[]; total: Money; take_home: Money };

/**
 * What the customer pays and the merchant keeps, from the API's preview
 * (never a rate here). A late answer for older lines is dropped; the slip
 * dims while a newer one loads. Shared with the extra-work form (M6c).
 */
export function useQuotePreview(lines: QuoteLineInput[], kind: RequestKind, online: boolean) {
  const key = JSON.stringify(lines);
  const [last, setLast] = useState<Preview | null>(null);
  const [failed, setFailed] = useState(false);
  const [nonce, setNonce] = useState(0);
  const seq = useRef(0);
  useEffect(() => {
    if (!lines.length || !online) return;
    const n = ++seq.current;
    const t = window.setTimeout(() => {
      setFailed(false);
      previewQuote(lines, kind).then(
        (p) => {
          if (n !== seq.current) return;
          setLast({ key, lines, ...p });
          setFailed(false);
        },
        () => {
          if (n === seq.current) setFailed(true);
        },
      );
    }, 350);
    return () => window.clearTimeout(t);
  }, [key, kind, online, nonce]); // eslint-disable-line react-hooks/exhaustive-deps
  return { last, stale: !!last && last.key !== key, failed, retry: () => setNonce((x) => x + 1) };
}

const CONDITION_OPTIONS = [{ value: "", label: "Select" }, ...CONDITIONS.map((c) => ({ value: c, label: CONDITION_LABELS[c] }))];
const FULFILMENT_OPTIONS = [
  { value: "", label: "Select" },
  { value: "delivered", label: FULFILMENT_LABELS.delivered },
  { value: "fitted", label: FULFILMENT_LABELS.fitted },
];

/**
 * The quote form on v2 (Phase 7 M6b), the same payload as before: lines in
 * integer cents, days, an optional note, and for a part its condition and
 * how the customer gets it. Checked before sending; the API's refusal
 * (a paused premises' 422 `outlet_not_live`, say) shows here, on its
 * field where it names one. Not from a canvas file: v2 tokens.
 */
export function QuoteForm({
  r,
  online,
  onSent,
  onCancel,
  onFailed,
}: {
  r: GarageRequest;
  online: boolean;
  onSent: (message: string) => void;
  /** Only while changing a sent quote. */
  onCancel?: (() => void) | undefined;
  /** A lost response may have landed: the page reads the request again. */
  onFailed: () => void;
}): JSX.Element {
  const send = useSendQuote(r.id);
  const kw = kindWords(r.kind);
  const errorId = useId();
  const isPart = r.kind === "part";
  const revising = r.my_quote?.status === "sent";
  const [d, setD] = useState<QuoteDraft>(() => draftFrom(r));
  const [problem, setProblem] = useState<{ error: string; field: QuoteField | null } | null>(null);
  const priced = previewLines(d.lines);
  const p = useQuotePreview(priced, r.kind, online);
  const err = (f: QuoteField) => (problem?.field === f ? problem.error : undefined);
  const set = (patch: Partial<QuoteDraft>) => setD({ ...d, ...patch });

  function submit() {
    const out = quoteBody(d, r.kind);
    if ("error" in out) {
      setProblem({ error: out.error, field: out.field });
      return;
    }
    setProblem(null);
    send.mutate(out.body, {
      onSuccess: () => onSent(revising ? "Quote updated and sent." : "Quote sent."),
      onError: (e) => {
        setProblem({
          error: refusalWords(e, r.kind, "Couldn't send the quote. Try again."),
          field: e instanceof ApiClientError ? apiField(e.field) : null,
        });
        onFailed();
      },
    });
  }

  let money: JSX.Element;
  if (!priced.length) {
    money = <p className="m-vh__muted">Add a line with an amount to see what the customer pays and what you keep.</p>;
  } else if (!online && !p.last) {
    money = <p className="m-vh__muted">You're offline. What you keep shows when you're back.</p>;
  } else {
    money = (
      <>
        {p.last && (
          <QuoteSlip
            title="Your price"
            lines={slipLines(p.last.lines.map((l) => ({ ...l, amount: { amount: l.amount } })))}
            totalCents={p.last.total.amount}
            keepCents={p.last.take_home.amount}
            busy={p.stale}
          />
        )}
        {!online && p.stale && <p className="m-vh__muted">You're offline. The price updates when you're back.</p>}
        {!p.last && !p.failed && <p className="m-vh__muted">Working out what you keep.</p>}
        {p.failed && (
          <div className="m-vh__foot">
            <p className="m-vh__muted">Couldn't work out what you keep.</p>
            <Button variant="secondary" size="sm" disabled={!online} onClick={p.retry}>
              Try again
            </Button>
          </div>
        )}
      </>
    );
  }

  const general = problem && (problem.field === null || problem.field === "lines" || problem.field === "note") ? problem.error : null;

  return (
    <section className="m-vh-card m-gq-form" aria-label={revising ? "Change your quote" : "Send a quote"}>
      <div className="m-vh-card__head">
        <h2 className="m-vh-card__title">{revising ? "Change your quote" : "Send a quote"}</h2>
        <span className="m-vh__muted">Valid 48 hours from sending</span>
      </div>
      <p className="m-vh__muted">Put each part, each piece of labour and any delivery on its own line.</p>
      <QuoteLinesEditor
        lines={d.lines}
        onChange={(lines) => set({ lines })}
        invalid={problem?.field === "lines" ? badLines(d.lines) : undefined}
        errorId={problem?.field === "lines" ? errorId : undefined}
      />
      {isPart && (
        <div className="m-gq-form__pair">
          <Select
            label="Condition"
            value={d.condition}
            options={CONDITION_OPTIONS}
            error={err("condition")}
            onChange={(e) => set({ condition: e.target.value as PartCondition | "" })}
          />
          <Select
            label="How the customer gets it"
            value={d.fulfilment}
            options={FULFILMENT_OPTIONS}
            error={err("fulfilment")}
            onChange={(e) => set({ fulfilment: e.target.value as Fulfilment | "" })}
          />
        </div>
      )}
      {isPart && d.fulfilment === "delivered" && <p className="m-vh__muted">Price your own delivery as a Delivery line. CRAL arranges no riders.</p>}
      <div className="m-gq-form__pair">
        <Field
          label={kw.days}
          inputMode="numeric"
          value={d.days}
          error={err("days")}
          onChange={(e) => set({ days: e.target.value.replace(/\D/g, "").slice(0, 2) })}
        />
      </div>
      <label className="m-gq-form__note">
        Note for the customer (optional)
        <textarea
          value={d.note}
          maxLength={MAX_NOTE}
          aria-invalid={problem?.field === "note" || undefined}
          aria-describedby={problem?.field === "note" ? errorId : undefined}
          placeholder={isPart ? "In stock, we can deliver tomorrow." : "Brake pads are worn, we recommend replacing them."}
          onChange={(e) => set({ note: e.target.value })}
        />
      </label>
      {money}
      <div role="alert">{general && (
          <p className="m-vh__error" id={errorId}>
            {general}
          </p>
        )}</div>
      {!online && <p className="m-vh__muted">You're offline. You can send when you're back.</p>}
      <div className="m-vh-mast__acts">
        <Button loading={send.isPending} disabled={!online} onClick={submit}>
          Send quote
        </Button>
        {onCancel && (
          <Button variant="secondary" disabled={send.isPending} onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </section>
  );
}
