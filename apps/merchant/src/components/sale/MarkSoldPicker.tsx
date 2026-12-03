import { O } from "../onboarding/styles.js";
import { useSaleViewings } from "../../lib/sales-api.js";

/**
 * "Who bought it?" inside the Mark sold dialog (Phase 6 CS3d). The buyers
 * who viewed the car (a confirmed or passed viewing), or "Someone else".
 * Whoever is named is told and can say it wasn't them.
 * Not from a canvas; built from tokens.ts and the onboarding radio idiom.
 */
export const SOMEONE_ELSE = "someone_else";

export function MarkSoldPicker({ listingId, value, onChange }: { listingId: string; value: string; onChange: (v: string) => void }): JSX.Element {
  const { data } = useSaleViewings(listingId);
  const viewers = (data?.data ?? []).filter((v) => v.status === "confirmed" || v.status === "done");
  const options = [...viewers.map((v) => ({ value: v.id, label: v.buyer.name })), { value: SOMEONE_ELSE, label: "Someone else" }];
  return (
    <fieldset style={{ border: "none", margin: "14px 0 0", padding: 0 }}>
      <legend style={O.label}>Who bought it?</legend>
      <div style={{ display: "grid", gap: 4 }}>
        {options.map((o) => (
          <label key={o.value} style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 40, font: "400 14px/1.3 'Instrument Sans',sans-serif", color: "#0B0F1A", cursor: "pointer" }}>
            <input type="radio" name="sold-to" value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} style={{ width: 18, height: 18 }} />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
