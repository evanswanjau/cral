import { useState } from "react";
import { Button, Chip, ChipRow, Field, Sheet, useOnline } from "@cral/ui/v2";
import type { Outlet } from "../../lib/outlets-api.js";
import { useSetDeliveryFees } from "../../lib/parts-products-api.js";
import { apiWords, deliveryFeeBody, feeDraft, feeWords, type FeeDraft, type FeeMode } from "../../lib/parts-orders-view.js";
import "../vehicles/vehicles.css";
import "../parts-orders/parts-orders.css";

/**
 * A parts shop's own delivery fees on v2 (Phase 5 PT4; Phase 7 M7b): one
 * within its county, one for the rest of Kenya, each a fee, free, or
 * doesn't deliver. Pickup at the shop is always offered and free. CRAL
 * arranges no riders. The sheet sends what was saved unchanged for a zone
 * left alone, refuses an empty fee (v1 saved it as free) and keeps cents
 * (`lib/parts-orders-view.ts`). Same call and body as v1. Not from a
 * canvas file: v2 tokens.
 */

const NONE = { in_county: null, elsewhere: null };
const MODES: Array<{ key: FeeMode; label: string }> = [
  { key: "fee", label: "A fee" },
  { key: "free", label: "Free delivery" },
  { key: "no", label: "Doesn't deliver" },
];

export function DeliveryFees({ o, flash, onRefresh }: { o: Outlet; flash: (msg: string, color: string) => void; onRefresh: () => void }): JSX.Element {
  const online = useOnline();
  const [open, setOpen] = useState(false);
  const fees = o.delivery_fees ?? NONE;
  return (
    <section className="m-vh-card" aria-label="Delivery">
      <div className="m-vh-card__head">
        <h2 className="m-vh-card__title">Delivery</h2>
        <Button variant="secondary" size="sm" disabled={!online} onClick={() => setOpen(true)}>
          Change
        </Button>
      </div>
      <dl className="m-vh-spec">
        <div>
          <dt>Within {o.county}</dt>
          <dd>{feeWords(fees.in_county)}</dd>
        </div>
        <div>
          <dt>Rest of Kenya</dt>
          <dd>{feeWords(fees.elsewhere)}</dd>
        </div>
        <div>
          <dt>Pickup at the shop</dt>
          <dd>Free</dd>
        </div>
      </dl>
      <p className="m-vh__muted">Customers see these at checkout and pick delivery or pickup. You deliver with your own rider and keep the whole delivery fee.</p>
      {!online && <p className="m-vh__muted">You're offline. You can change these when you're back.</p>}
      {open && <DeliveryFeesSheet o={o} flash={flash} onRefresh={onRefresh} onClose={() => setOpen(false)} />}
    </section>
  );
}

function Zone({ name, value, error, onChange }: { name: string; value: FeeDraft; error: string | undefined; onChange: (v: FeeDraft) => void }): JSX.Element {
  return (
    <div className="m-po-fee">
      <p className="m-po-fee__name">{name}</p>
      <ChipRow label={name}>
        {MODES.map((m) => (
          <Chip key={m.key} selected={value.mode === m.key} onClick={() => onChange({ ...value, mode: m.key })}>
            {m.label}
          </Chip>
        ))}
      </ChipRow>
      {/* Only a fee can be refused (`zoneFee`), so its error sits on the field. */}
      {value.mode === "fee" && (
        <Field label="Fee (KES)" inputMode="decimal" placeholder="300" value={value.text} error={error} onChange={(e) => onChange({ ...value, text: e.target.value })} />
      )}
    </div>
  );
}

function DeliveryFeesSheet({
  o,
  flash,
  onRefresh,
  onClose,
}: {
  o: Outlet;
  flash: (msg: string, color: string) => void;
  onRefresh: () => void;
  onClose: () => void;
}): JSX.Element {
  const online = useOnline();
  const save = useSetDeliveryFees(o.id);
  const current = o.delivery_fees ?? NONE;
  const [drafts, setDrafts] = useState(() => ({ in_county: feeDraft(current.in_county), elsewhere: feeDraft(current.elsewhere) }));
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const result = deliveryFeeBody(drafts, current);
  const errors: { in_county?: string; elsewhere?: string } = tried && !result.ok ? result.errors : {};
  const close = () => {
    if (!save.isPending) onClose();
  };

  function submit() {
    setTried(true);
    if (!result.ok) return;
    setError(null);
    save.mutate(result.body, {
      onSuccess: () => {
        onClose();
        flash("Delivery fees saved.", "#57D69E");
      },
      onError: (err) => {
        setError(apiWords(err, "That didn't save. Try again."));
        onRefresh();
      },
    });
  }

  return (
    <Sheet
      open
      onClose={close}
      title="Delivery fees"
      description="Orders already placed keep the fee they were placed with."
      footer={
        <div className="m-vh-sheet__foot">
          <Button variant="secondary" disabled={save.isPending} onClick={close} data-autofocus>
            Back
          </Button>
          <Button loading={save.isPending} disabled={!online} onClick={submit}>
            Save
          </Button>
        </div>
      }
    >
      <div className="m-vh-sheet">
        <Zone name={`Within ${o.county}`} value={drafts.in_county} error={errors.in_county} onChange={(v) => setDrafts((d) => ({ ...d, in_county: v }))} />
        <Zone name="Rest of Kenya" value={drafts.elsewhere} error={errors.elsewhere} onChange={(v) => setDrafts((d) => ({ ...d, elsewhere: v }))} />
        <div role="alert">{error && <p className="m-vh__error">{error}</p>}</div>
        {!online && <p className="m-vh__muted">You're offline. You can save when you're back.</p>}
      </div>
    </Sheet>
  );
}
