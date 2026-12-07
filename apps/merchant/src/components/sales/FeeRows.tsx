import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Button, Field, StatusBadge, formatKes } from "@cral/ui/v2";
import { ApiClientError } from "../../lib/api.js";
import { feeLine, feeStatus, isPayable, pollOutcome } from "../../lib/sale-view.js";
import { getSaleFeePayment, usePaySaleFee, type SaleFeeInvoice } from "../../lib/sales-api.js";
import "../vehicles/vehicles.css";

/**
 * The Fees rows on v2 (Phase 7 M5a). The payment flow is unchanged: one
 * M-Pesa prompt per tap (the API reuses a live one), then the invoice is
 * polled every 3 s until it is paid or the payment fails. Always
 * shillings, never a percentage. Not from a canvas file: v2 tokens.
 */

type PayState = { kind: "idle" } | { kind: "waiting" } | { kind: "failed"; message: string };

function PayBox({ inv, defaultPhone, onDone }: { inv: SaleFeeInvoice; defaultPhone: string; onDone: () => void }): JSX.Element {
  const [phone, setPhone] = useState(defaultPhone);
  const [state, setState] = useState<PayState>({ kind: "idle" });
  const pay = usePaySaleFee();

  useEffect(() => setPhone((p) => p || defaultPhone), [defaultPhone]);

  // Poll the payment until the M-Pesa prompt is answered.
  useEffect(() => {
    if (state.kind !== "waiting") return;
    const t = setInterval(async () => {
      try {
        const out = pollOutcome(await getSaleFeePayment(inv.id));
        if (out.kind === "paid") {
          clearInterval(t);
          onDone();
        } else if (out.kind === "failed") {
          clearInterval(t);
          setState(out);
        }
      } catch {
        /* keep polling */
      }
    }, 3000);
    return () => clearInterval(t);
  }, [state.kind, inv.id, onDone]);

  const start = () => {
    pay.mutate(
      { id: inv.id, phone },
      {
        onSuccess: () => setState({ kind: "waiting" }),
        onError: (e) => setState({ kind: "failed", message: e instanceof ApiClientError ? e.message : "Couldn't start the payment. Try again." }),
      },
    );
  };

  if (state.kind === "waiting") {
    return (
      <p className="m-vh__muted" role="status">
        Check {phone} for the M-Pesa prompt and enter your PIN. This page updates once it's paid.
      </p>
    );
  }
  return (
    <div className="m-fee__pay">
      <Field label="M-Pesa number" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="07XX XXX XXX" inputMode="tel" />
      <Button loading={pay.isPending} disabled={phone.trim().length < 9} onClick={start}>
        Pay {formatKes(inv.amount.amount)}
      </Button>
      <div role="alert">{state.kind === "failed" && <p className="m-vh__error">{state.message}</p>}</div>
    </div>
  );
}

export function FeeRow({ inv, phone, onPaid }: { inv: SaleFeeInvoice; phone: string; onPaid: () => void }): JSX.Element {
  const s = feeStatus(inv.status);
  return (
    <li className="m-fee">
      <div className="m-vh-card__head">
        <span className="m-vh-card__strong cr-money">{formatKes(inv.amount.amount)}</span>
        <StatusBadge tone={s.tone} label={s.label} />
      </div>
      <p className="m-vh__muted">{inv.description}</p>
      <p className="m-vh__muted">
        {feeLine(inv)} -{" "}
        {inv.sale_listing_id ? (
          <Link to={`/sales/${inv.sale_listing_id}`} className="m-fee__ref">
            {inv.ref}
          </Link>
        ) : (
          inv.ref
        )}
      </p>
      {isPayable(inv.status) && <PayBox inv={inv} defaultPhone={phone} onDone={onPaid} />}
      {inv.status === "overdue" && (
        <p className="m-vh__error">Until it's paid you can't list another car for sale, and your other cars for sale are hidden from buyers. Hire isn't affected.</p>
      )}
    </li>
  );
}
