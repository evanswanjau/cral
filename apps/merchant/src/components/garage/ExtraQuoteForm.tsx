import { useEffect, useId, useRef, useState } from "react";
import { Button, Field } from "@cral/ui/v2";
import { ApiClientError } from "../../lib/api.js";
import type { QuoteLineInput } from "../../lib/garage-api.js";
import { MAX_NOTE, apiField, badLines, blankLine, previewLines, quoteBody, slipLines, type QuoteDraft, type QuoteField } from "../../lib/garage-view.js";
import { useQuotePreview } from "./QuoteForm.js";
import { QuoteLinesEditor } from "./QuoteLinesEditor.js";
import { QuoteSlip } from "./QuoteSlip.js";
import "../vehicles/vehicles.css";
import "./garage.css";

/**
 * The extra-work quote form on a garage job, on v2 (Phase 7 M6c): the
 * same lines editor and preview as a first quote, the same payload as
 * before (`{ lines, days_needed, note }`, no part fields: the API's
 * `ExtraQuoteSchema`). What the customer pays and the garage keeps come
 * from the quote-preview endpoint in shillings; the fee rate is never
 * shown. The parent sends it and passes the API's refusal back in.
 * Not from a canvas file: v2 tokens.
 */
export function ExtraQuoteForm({
  online,
  busy,
  refusal,
  onSend,
  onCancel,
}: {
  online: boolean;
  busy: boolean;
  /** The API's refusal of the last send, if any. */
  refusal: unknown;
  onSend: (input: { lines: QuoteLineInput[]; days_needed: number; note: string | null }) => void;
  onCancel: () => void;
}): JSX.Element {
  const errorId = useId();
  // Opened by "Quote extra work": focus its first field.
  const formRef = useRef<HTMLElement>(null);
  useEffect(() => {
    formRef.current?.querySelector<HTMLElement>("select, input, textarea")?.focus();
  }, []);
  const [d, setD] = useState<QuoteDraft>({ lines: [blankLine("part"), blankLine("labour")], days: "1", note: "", condition: "", fulfilment: "" });
  const [problem, setProblem] = useState<{ error: string; field: QuoteField | null } | null>(null);
  const priced = previewLines(d.lines);
  const p = useQuotePreview(priced, "service", online);
  const set = (patch: Partial<QuoteDraft>) => setD({ ...d, ...patch });

  // The API's refusal, on its field where it names one.
  const shown =
    problem ??
    (refusal
      ? {
          error: refusal instanceof Error ? refusal.message : "Couldn't send the extra-work quote. Try again.",
          field: refusal instanceof ApiClientError ? apiField(refusal.field) : null,
        }
      : null);

  function submit() {
    const out = quoteBody(d, "service", "extra");
    if ("error" in out) {
      setProblem({ error: out.error, field: out.field });
      return;
    }
    setProblem(null);
    onSend({ lines: out.body.lines, days_needed: out.body.days_needed, note: out.body.note });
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
            title="Extra work"
            lines={slipLines(p.last.lines.map((l) => ({ ...l, amount: { amount: l.amount } })))}
            totalLabel="Customer pays on top"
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

  const general = shown && (shown.field === null || shown.field === "lines" || shown.field === "note") ? shown.error : null;

  return (
    <section ref={formRef} className="m-vh-card m-gq-form" aria-label="Quote extra work">
      <div className="m-vh-card__head">
        <h2 className="m-vh-card__title">Quote extra work</h2>
        <span className="m-vh__muted">Valid 48 hours from sending</span>
      </div>
      <p className="m-vh__muted">Put each part and each piece of labour on its own line.</p>
      <QuoteLinesEditor
        lines={d.lines}
        onChange={(lines) => set({ lines })}
        invalid={shown?.field === "lines" ? badLines(d.lines) : undefined}
        errorId={shown?.field === "lines" ? errorId : undefined}
      />
      <div className="m-gq-form__pair">
        <Field
          label="Extra days of work"
          inputMode="numeric"
          value={d.days}
          error={shown?.field === "days" ? shown.error : undefined}
          onChange={(e) => set({ days: e.target.value.replace(/\D/g, "").slice(0, 2) })}
        />
      </div>
      <label className="m-gq-form__note">
        What you found (optional)
        <textarea
          value={d.note}
          maxLength={MAX_NOTE}
          aria-invalid={shown?.field === "note" || undefined}
          aria-describedby={shown?.field === "note" ? errorId : undefined}
          placeholder="The front disc is scored and needs replacing."
          onChange={(e) => set({ note: e.target.value })}
        />
      </label>
      {money}
      <p className="m-vh__muted">Don't do the extra work until the customer has said yes and paid it. You'll get a notification.</p>
      <div role="alert">
        {general && (
          <p className="m-vh__error" id={errorId}>
            {general}
          </p>
        )}
      </div>
      {!online && <p className="m-vh__muted">You're offline. You can send when you're back.</p>}
      <div className="m-vh-mast__acts">
        <Button loading={busy} disabled={!online} onClick={submit}>
          Send extra-work quote
        </Button>
        <Button variant="secondary" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </section>
  );
}
