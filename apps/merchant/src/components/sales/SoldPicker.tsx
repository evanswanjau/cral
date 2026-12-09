import type { SaleViewing } from "../../lib/sales-api.js";
import "../vehicles/vehicles.css";

/**
 * "Who bought it?" inside the Mark sold sheet, on v2 (Phase 7 M5b; CS3d).
 * The buyers who viewed the car (a confirmed or passed viewing), or
 * "Someone else", which sends no buyer. Whoever is named is told and can
 * say it wasn't them. Props only. Not from a canvas file: v2 tokens.
 */
export const SOMEONE_ELSE = "someone_else";

export function soldOptions(rows: SaleViewing[]): { value: string; label: string }[] {
  const viewers = rows.filter((v) => v.status === "confirmed" || v.status === "done");
  return [...viewers.map((v) => ({ value: v.id, label: v.buyer.name })), { value: SOMEONE_ELSE, label: "Someone else" }];
}

export function SoldPicker({ rows, value, onChange }: { rows: SaleViewing[]; value: string; onChange: (v: string) => void }): JSX.Element {
  return (
    <fieldset className="m-vh-sheet">
      <legend className="m-vh-sheet__toggle-title">Who bought it?</legend>
      {soldOptions(rows).map((o) => (
        <label key={o.value} className="m-vh-sheet__toggle">
          <span className="m-vh-sheet__toggle-title">{o.label}</span>
          <input type="radio" name="sold-to" value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
        </label>
      ))}
    </fieldset>
  );
}
