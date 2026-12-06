import { useCallback, useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { P } from "../components/portal/styles.js";
import { ApiClientError } from "../lib/api.js";
import { useProfile } from "../lib/settings-api.js";
import {
  fmtKes,
  getSaleFeePayment,
  usePaySaleFee,
  useSaleFees,
  type SaleFeeInvoice,
  type SaleFeeStatus,
} from "../lib/sales-api.js";
import { usePageTitle } from "../lib/use-page-title.js";

/**
 * "Fees" under Cars for sale (Phase 6 CS3e, docs/decisions/car-sales.md
 * "Success fee"). Not from a canvas; built from tokens.ts and the portal's
 * list idiom (SaleList). Always shillings, never a percentage.
 */

const STATUS: Record<SaleFeeStatus, { label: string; tint: string; border: string; text: string; core: string }> = {
  open: { label: "To pay", tint: "#FFF6E5", border: "#F2D49B", text: "#8A5200", core: "#D98E04" },
  overdue: { label: "Overdue", tint: "#FDECEE", border: "#F4B9C0", text: "#A3172A", core: "#D81E32" },
  paid: { label: "Paid", tint: "#DDF3E9", border: "#A8DEC7", text: "#076945", core: "#0B8A5B" },
  waived: { label: "Waived", tint: "#F3F4F6", border: "#E4E7EC", text: "#5A6373", core: "#838C9B" },
};

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Nairobi", day: "numeric", month: "short", year: "numeric" });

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
        const s = await getSaleFeePayment(inv.id);
        if (s.invoice.status === "paid" || s.payment?.status === "success") {
          clearInterval(t);
          onDone();
        } else if (s.payment && s.payment.status !== "pending") {
          clearInterval(t);
          setState({ kind: "failed", message: s.payment.failure_reason ?? "The M-Pesa payment didn't go through. Try again." });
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
      <p style={{ ...P.rowMeta, color: "#0F23A8", margin: 0 }}>
        Check {phone} for the M-Pesa prompt and enter your PIN. This page updates once it's paid.
      </p>
    );
  }
  return (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
      <input
        aria-label="M-Pesa number"
        style={{ ...P.fieldInput, width: 180, height: 38 }}
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
        placeholder="07XX XXX XXX"
        inputMode="tel"
      />
      <button type="button" style={P.addButton} disabled={pay.isPending || phone.trim().length < 9} onClick={start}>
        {pay.isPending ? "Starting…" : `Pay ${fmtKes(inv.amount)}`}
      </button>
      {state.kind === "failed" && <span style={{ ...P.rowMeta, color: "#A3172A" }}>{state.message}</span>}
    </div>
  );
}

function Row({ inv, phone, onPaid }: { inv: SaleFeeInvoice; phone: string; onPaid: () => void }): JSX.Element {
  const navigate = useNavigate();
  const meta = STATUS[inv.status];
  const payable = inv.status === "open" || inv.status === "overdue";
  return (
    <div style={{ padding: "16px 18px", borderBottom: "1px solid #EEF0F3", display: "grid", gap: 10 }}>
      <div style={{ display: "flex", gap: 12, alignItems: "flex-start", flexWrap: "wrap" }}>
        <div style={{ ...P.rowTitleWrap, flex: 1 }}>
          <div style={P.rowTitleLine}>
            <span style={P.rowTitle}>{fmtKes(inv.amount)}</span>
            <span style={{ ...P.statusTag, background: meta.tint, border: `1px solid ${meta.border}`, color: meta.text }}>
              <span style={{ ...P.statusDot, background: meta.core }} />
              {meta.label}
            </span>
          </div>
          <div style={P.rowMeta}>{inv.description}</div>
          <div style={P.rowMeta}>
            {inv.status === "paid" && inv.paid_at
              ? `Paid ${day(inv.paid_at)}`
              : inv.status === "waived"
                ? `Waived${inv.waive_reason ? `: ${inv.waive_reason}` : ""}`
                : `Due ${day(inv.due_at)}`}
          </div>
        </div>
        {inv.sale_listing_id ? (
          <button type="button" style={{ ...P.dateLabel, background: "none", border: 0, cursor: "pointer", textDecoration: "underline" }} onClick={() => navigate(`/sales/${inv.sale_listing_id}`)}>
            {inv.ref}
          </button>
        ) : (
          <span style={P.dateLabel}>{inv.ref}</span>
        )}
      </div>
      {payable && <PayBox inv={inv} defaultPhone={phone} onDone={onPaid} />}
      {inv.status === "overdue" && (
        <p style={{ ...P.rowMeta, color: "#A3172A", margin: 0 }}>
          Until it's paid you can't list another car for sale, and your other cars for sale are hidden from buyers. Hire isn't affected.
        </p>
      )}
    </div>
  );
}

export function SaleFees(): JSX.Element {
  usePageTitle("Fees");
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data, isPending } = useSaleFees();
  const profile = useProfile();
  const phone = profile.data?.phone ?? "";
  const refresh = useCallback(() => void qc.invalidateQueries({ queryKey: ["sale-fees"] }), [qc]);

  return (
    <div>
      <button type="button" style={P.backLink} onClick={() => navigate("/sales")}>
        ‹ Cars for sale
      </button>
      <div style={P.listHead}>
        <div>
          <h1 style={P.h1}>Fees</h1>
          <p style={P.lede}>
            When a car you listed sells, CRAL charges a fixed fee by its asking price, paid by M-Pesa within 7 days.
            Boosts you buy show here too.
          </p>
        </div>
      </div>

      <div style={P.table}>
        {isPending || !data ? (
          <div style={{ ...P.emptyWrap, color: "#838C9B" }}>Loading…</div>
        ) : data.data.length === 0 ? (
          <div style={P.emptyWrap}>
            <div style={P.emptyTitle}>Nothing to pay</div>
            <p style={P.emptyBody}>A fee shows here once a car you listed is recorded as sold, or when you boost a car.</p>
          </div>
        ) : (
          data.data.map((inv) => <Row key={inv.id} inv={inv} phone={phone} onPaid={refresh} />)
        )}
      </div>
    </div>
  );
}
