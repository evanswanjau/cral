import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { P } from "../portal/styles.js";
import { ApiClientError } from "../../lib/api.js";
import { useProfile } from "../../lib/settings-api.js";
import { fmtKes, getSaleFeePayment, useBuyBoost, useSaleFees, type SaleListing } from "../../lib/sales-api.js";

/**
 * Boost a car for sale (Phase 6 CS4, docs/decisions/car-sales.md
 * "Listing fees and boosts"). A paid boost puts the car in the buy pages'
 * "Boosted" strip with the boosted pill for the days bought. Shown only
 * once CRAL has agreed its boost prices. Not from a canvas; built from
 * tokens.ts and the portal's card idiom.
 */

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Nairobi", day: "numeric", month: "short" });

export function SaleBoost({ l, flash }: { l: SaleListing; flash: (text: string) => void }): JSX.Element | null {
  const qc = useQueryClient();
  const fees = useSaleFees();
  const profile = useProfile();
  const buy = useBuyBoost(l.id);
  const [days, setDays] = useState<number | null>(null);
  const [phone, setPhone] = useState("");
  const [waiting, setWaiting] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => setPhone((p) => p || profile.data?.phone || ""), [profile.data?.phone]);
  const packages = fees.data?.boost_packages ?? null;
  useEffect(() => {
    if (packages?.length && days === null) setDays(packages[0]!.days);
  }, [packages, days]);

  // Poll until the M-Pesa prompt is answered.
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(async () => {
      try {
        const s = await getSaleFeePayment(waiting);
        if (s.invoice.status === "paid") {
          clearInterval(t);
          setWaiting(null);
          flash("Boosted. Your car now shows first to buyers.");
          void qc.invalidateQueries({ queryKey: ["sale-listing", l.id] });
          void qc.invalidateQueries({ queryKey: ["sale-listings"] });
          void qc.invalidateQueries({ queryKey: ["sale-fees"] });
        } else if (s.payment && s.payment.status !== "pending" && s.payment.status !== "success") {
          clearInterval(t);
          setWaiting(null);
          setErr(s.payment.failure_reason ?? "The M-Pesa payment didn't go through. Try again.");
        }
      } catch {
        /* keep polling */
      }
    }, 3000);
    return () => clearInterval(t);
  }, [waiting, l.id, qc, flash]);

  if (l.status !== "live" || !packages?.length) {
    return l.boosted_until ? <BoostedNote until={l.boosted_until} /> : null;
  }

  const start = () => {
    if (days === null) return;
    setErr(null);
    buy.mutate(
      { days, phone },
      {
        onSuccess: (r) => setWaiting(r.invoice_id),
        onError: (e) => setErr(e instanceof ApiClientError ? e.message : "Couldn't start the payment. Try again."),
      },
    );
  };

  return (
    <div style={{ ...P.card, marginTop: 16, maxWidth: 820 }}>
      <div style={P.cardHead}>
        <span style={P.cardTitle}>Boost this car</span>
      </div>
      <div style={{ padding: 18, display: "grid", gap: 12 }}>
        {l.boosted_until && <BoostedNote until={l.boosted_until} inline />}
        <p style={{ ...P.lede, margin: 0 }}>
          A boosted car shows first on the cars for sale page, marked as boosted.
          {l.boosted_until ? " A new boost starts when this one ends." : ""}
        </p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {packages.map((p) => (
            <button
              key={p.days}
              type="button"
              onClick={() => setDays(p.days)}
              style={{
                ...P.filterPill,
                ...(days === p.days ? { background: "#0B0F1A", color: "#FFFFFF", borderColor: "#0B0F1A" } : {}),
              }}
            >
              {p.days} days · {fmtKes(p.price)}
            </button>
          ))}
        </div>
        {waiting ? (
          <p style={{ ...P.rowMeta, color: "#0F23A8", margin: 0 }}>
            Check {phone} for the M-Pesa prompt and enter your PIN. This updates once it's paid.
          </p>
        ) : (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <input
              aria-label="M-Pesa number"
              style={{ ...P.fieldInput, width: 180, height: 38 }}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="07XX XXX XXX"
              inputMode="tel"
            />
            <button type="button" style={P.addButton} disabled={buy.isPending || days === null || phone.trim().length < 9} onClick={start}>
              {buy.isPending ? "Starting…" : `Pay ${fmtKes(packages.find((p) => p.days === days)?.price ?? packages[0]!.price)}`}
            </button>
          </div>
        )}
        {err && <span style={{ ...P.rowMeta, color: "#A3172A" }}>{err}</span>}
      </div>
    </div>
  );
}

function BoostedNote({ until, inline = false }: { until: string; inline?: boolean }): JSX.Element {
  const text = `Boosted until ${day(until)}.`;
  if (inline) return <div style={{ ...P.rowMeta, color: "#B5179F", fontWeight: 600 }}>{text}</div>;
  return (
    <div style={{ ...P.card, marginTop: 16, maxWidth: 820, padding: "14px 18px" }}>
      <span style={{ ...P.rowMeta, color: "#B5179F", fontWeight: 600 }}>{text}</span>
    </div>
  );
}
