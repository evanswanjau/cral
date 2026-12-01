import { useState } from "react";
import { P } from "../portal/styles.js";
import { FormField, Select, TextInput } from "../onboarding/primitives.js";
import type { Outlet } from "../../lib/outlets-api.js";
import { fmtKes, useSetDeliveryFees, type Money } from "../../lib/parts-products-api.js";

/**
 * A parts shop's own delivery fees (Phase 5 PT4, docs/decisions/parts.md):
 * one within its county, one for the rest of Kenya, either "doesn't
 * deliver". Pickup at the shop is always offered and free. CRAL arranges
 * no riders. Not from a canvas; built from tokens.ts and the portal's card.
 */

type Mode = "no" | "fee";

function toMode(m: Money | null): { mode: Mode; shillings: string } {
  return m ? { mode: "fee", shillings: String(Math.round(m.amount / 100)) } : { mode: "no", shillings: "" };
}

function fromMode(mode: Mode, shillings: string): Money | null {
  if (mode === "no") return null;
  return { amount: Number(shillings.replace(/[^\d]/g, "") || "0") * 100, currency: "KES" };
}

export function DeliveryFees({ o, flash }: { o: Outlet; flash: (msg: string, color: string) => void }): JSX.Element {
  const save = useSetDeliveryFees(o.id);
  const fees = o.delivery_fees ?? { in_county: null, elsewhere: null };
  const [editing, setEditing] = useState(false);
  const [inCounty, setInCounty] = useState(toMode(fees.in_county));
  const [elsewhere, setElsewhere] = useState(toMode(fees.elsewhere));

  const word = (m: Money | null) => (m === null ? "Doesn't deliver" : m.amount === 0 ? "Free" : fmtKes(m));

  function submit() {
    save.mutate(
      { delivery_in_county: fromMode(inCounty.mode, inCounty.shillings), delivery_elsewhere: fromMode(elsewhere.mode, elsewhere.shillings) },
      {
        onSuccess: () => {
          setEditing(false);
          flash("Delivery fees saved.", "#57D69E");
        },
        onError: (err) => flash(err instanceof Error ? err.message : "That didn't save. Try again.", "#FF8A8A"),
      },
    );
  }

  const row = (label: string, v: { mode: Mode; shillings: string }, set: (v: { mode: Mode; shillings: string }) => void) => (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,200px),1fr))", gap: 12 }}>
      <FormField label={label}>
        <Select value={v.mode} onChange={(e) => set({ ...v, mode: e.target.value as Mode })}>
          <option value="fee">We deliver, for a fee</option>
          <option value="no">We don't deliver there</option>
        </Select>
      </FormField>
      {v.mode === "fee" && (
        <FormField label="Fee (KES)" helper="0 for free delivery.">
          <TextInput value={v.shillings} onChange={(e) => set({ ...v, shillings: e.target.value })} inputMode="numeric" placeholder="300" />
        </FormField>
      )}
    </div>
  );

  return (
    <div style={{ ...P.card, marginTop: 16, maxWidth: 820 }}>
      <div style={P.cardHead}>
        <span style={P.cardTitle}>Delivery</span>
        {!editing && (
          <button type="button" style={{ ...P.actionBtn, minHeight: 36, color: "#0F23A8" }} onClick={() => setEditing(true)}>
            Change
          </button>
        )}
      </div>
      <div style={{ padding: 18, display: "grid", gap: 14 }}>
        {editing ? (
          <>
            {row(`Within ${o.county}`, inCounty, setInCounty)}
            {row("Rest of Kenya", elsewhere, setElsewhere)}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                style={{ ...P.actionBtn, minHeight: 44, background: "#0F23A8", color: "#FFFFFF", borderColor: "#0F23A8" }}
                disabled={save.isPending}
                onClick={submit}
              >
                {save.isPending ? "Saving…" : "Save"}
              </button>
              <button type="button" style={{ ...P.actionBtn, minHeight: 44 }} onClick={() => setEditing(false)}>
                Cancel
              </button>
            </div>
          </>
        ) : (
          <dl style={{ margin: 0, display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(200px,1fr))", gap: "12px 20px" }}>
            {(
              [
                [`WITHIN ${o.county.toUpperCase()}`, word(fees.in_county)],
                ["REST OF KENYA", word(fees.elsewhere)],
                ["PICKUP AT THE SHOP", "Free"],
              ] as const
            ).map(([k, v]) => (
              <div key={k}>
                <dt style={{ font: "600 11px/1 'IBM Plex Mono',monospace", letterSpacing: ".04em", color: "#838C9B" }}>{k}</dt>
                <dd style={{ margin: "6px 0 0", font: "400 14px/1.4 'Instrument Sans',sans-serif", color: "#0B0F1A" }}>{v}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      <div style={P.cardFoot}>
        Customers see these at checkout and pick delivery or pickup. You deliver with your own rider; you keep the whole
        delivery fee.
      </div>
    </div>
  );
}
