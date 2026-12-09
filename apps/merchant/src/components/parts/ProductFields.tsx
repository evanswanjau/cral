import { useEffect, useState, type CSSProperties } from "react";
import { formatKes } from "@cral/ui/v2";
import { FormField, Select, TextInput } from "../onboarding/primitives.js";
import { O } from "../onboarding/styles.js";
import { P } from "../portal/styles.js";
import type { Outlet } from "../../lib/outlets-api.js";
import {
  CONDITION_LABELS,
  pricePreview,
  usePartCategories,
  useVehicleMakes,
  type Money,
  type PartCondition,
} from "../../lib/parts-products-api.js";
import {
  EMPTY_FITMENT,
  digits,
  parseShillings,
  productFormErrors,
  type FitmentDraft,
  type ProductFormValue,
} from "../../lib/product-view.js";

/**
 * The product form (Phase 5 PT4), shared by "Add a product" and the edit
 * sheet. Categories and makes/models come from CRAL's own lists (PT3).
 * Numbers are kept as typed text; the rules that turn them into the API's
 * shape (and keep a price's cents) live in `lib/product-view.ts` (Phase 7
 * M7a, tested). The price shows what the seller keeps, from the API's
 * preview: the rate itself is never on the page.
 *
 * Still the v1 look (form primitives) until the Onboarding PR moves them,
 * as `SaleFields` and `OutletFields` did. Not from a canvas.
 */

/** "You keep KES X" for the typed price, from the API (debounced). */
function TakeHome({ cents }: { cents: number | null }): JSX.Element | null {
  const [keep, setKeep] = useState<Money | null>(null);
  useEffect(() => {
    // A stale figure never shows beside a new price.
    setKeep(null);
    if (cents === null || cents < 1000) return;
    let live = true;
    const t = window.setTimeout(() => {
      pricePreview(cents)
        .then((r) => live && setKeep(r.take_home))
        .catch(() => live && setKeep(null));
    }, 350);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [cents]);
  if (!keep) return null;
  return <div style={O.helper}>You keep {formatKes(keep.amount)} for each one sold, after CRAL's service fee.</div>;
}

export function ProductFields({
  value,
  onChange,
  showErrors,
  outlets,
  isNew,
}: {
  value: ProductFormValue;
  onChange: (next: ProductFormValue) => void;
  showErrors: boolean;
  outlets: Outlet[];
  isNew: boolean;
}): JSX.Element {
  const errors = showErrors ? productFormErrors(value, isNew) : {};
  const { data: cats } = usePartCategories();
  const { data: makes } = useVehicleMakes();
  const top = cats?.data.find((c) => c.id === value.top_category_id);
  const leaf = top?.children.find((c) => c.id === value.category_id);
  const set = (k: keyof ProductFormValue) => (e: { target: { value: string } }) => onChange({ ...value, [k]: e.target.value });
  const full: CSSProperties = { gridColumn: "1 / -1" };

  function setFitment(i: number, patch: Partial<FitmentDraft>) {
    onChange({ ...value, fitments: value.fitments.map((f, j) => (j === i ? { ...f, ...patch } : f)) });
  }

  return (
    <div style={O.formFields}>
      <div style={full}>
        <FormField label="What the part is" required error={errors.title} helper="As a mechanic would say it, like Front brake pads.">
          <TextInput value={value.title} onChange={set("title")} error={!!errors.title} placeholder="Front brake pads" maxLength={120} />
        </FormField>
      </div>
      <FormField label="Category" required error={errors.category_id}>
        <Select value={value.top_category_id} onChange={(e) => onChange({ ...value, top_category_id: e.target.value, category_id: "" })}>
          <option value="">Pick a category</option>
          {cats?.data.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      </FormField>
      <FormField label="Sub-category" required>
        <Select value={value.category_id} onChange={set("category_id")} disabled={!top}>
          <option value="">{top ? "Pick one" : "Pick the category first"}</option>
          {top?.children.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      </FormField>
      <FormField
        label="Condition"
        required
        error={errors.condition}
        helper={leaf && !leaf.used_allowed ? `CRAL only lists new parts in ${leaf.name}.` : "Shown to buyers as you say it."}
      >
        <Select value={value.condition} onChange={set("condition")}>
          <option value="">Select</option>
          {(Object.keys(CONDITION_LABELS) as PartCondition[])
            .filter((c) => !leaf || leaf.used_allowed || c === "new_genuine" || c === "new_aftermarket")
            .map((c) => (
              <option key={c} value={c}>
                {CONDITION_LABELS[c]}
              </option>
            ))}
        </Select>
      </FormField>
      <FormField label="Brand" helper="Optional. Like Toyota, Bosch or Denso.">
        <TextInput value={value.brand} onChange={set("brand")} placeholder="Bosch" maxLength={60} />
      </FormField>
      <FormField label="Price (KES)" required error={errors.price}>
        <TextInput value={value.price} onChange={set("price")} error={!!errors.price} inputMode="decimal" placeholder="4500" />
        {!errors.price && <TakeHome cents={parseShillings(value.price)} />}
      </FormField>
      <FormField label="Ships from" required error={errors.outlet_id} helper="Buyers can also collect it here.">
        <Select value={value.outlet_id} onChange={set("outlet_id")}>
          <option value="">Pick your shop</option>
          {outlets.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}, {o.county}
              {o.status !== "live" ? " (not approved yet)" : ""}
            </option>
          ))}
        </Select>
      </FormField>
      {isNew && (
        <FormField label="How many you have" required error={errors.stock_on_hand}>
          <TextInput value={value.stock_on_hand} onChange={(e) => onChange({ ...value, stock_on_hand: digits(e.target.value) })} error={!!errors.stock_on_hand} inputMode="numeric" placeholder="10" />
        </FormField>
      )}
      <FormField label="Tell me when stock is at or below" helper="We flag it on your products list.">
        <TextInput value={value.low_stock_threshold} onChange={(e) => onChange({ ...value, low_stock_threshold: digits(e.target.value) })} inputMode="numeric" placeholder="2" />
      </FormField>
      <FormField label="Your SKU" helper="Optional. Your own code for it.">
        <TextInput value={value.sku} onChange={set("sku")} placeholder="BP-FIELDER-F" maxLength={60} />
      </FormField>
      <FormField label="OEM part numbers" helper="Optional. Separate with commas. Buyers who search a number find it.">
        <TextInput value={value.oem_numbers} onChange={set("oem_numbers")} placeholder="04465-12592" />
      </FormField>
      <div style={full}>
        <FormField label="Description" required error={errors.description}>
          <textarea
            value={value.description}
            onChange={set("description")}
            rows={4}
            maxLength={4000}
            style={{ ...P.textarea, width: "100%", boxSizing: "border-box" }}
            placeholder="What's in the box, front or rear, left or right, anything a buyer should check."
          />
        </FormField>
      </div>

      <div style={full}>
        <div style={{ ...O.label, marginBottom: 8 }}>Cars it fits</div>
        <label style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12, font: "400 14px/1.4 'Instrument Sans',sans-serif", color: "#0B0F1A" }}>
          <input
            type="checkbox"
            checked={value.universal_fit}
            onChange={(e) => onChange({ ...value, universal_fit: e.target.checked })}
            style={{ width: 20, height: 20 }}
          />
          Fits any car (like wiper blades or a universal bulb)
        </label>
        {!value.universal_fit && (
          <div style={{ display: "grid", gap: 10 }}>
            {value.fitments.map((f, i) => {
              const make = makes?.data.find((m) => m.id === f.make_id);
              const err = errors[`fitments.${i}`];
              return (
                <div key={i} style={{ padding: 12, border: "1px solid #E4E7EC", borderRadius: 8 }}>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,130px),1fr))", gap: 10 }}>
                    <Select value={f.make_id} onChange={(e) => setFitment(i, { make_id: e.target.value, model_id: "" })} aria-label="Make">
                      <option value="">Make</option>
                      {makes?.data.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </Select>
                    <Select value={f.model_id} onChange={(e) => setFitment(i, { model_id: e.target.value })} disabled={!make} aria-label="Model">
                      <option value="">Model</option>
                      {make?.models.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </Select>
                    <TextInput value={f.year_from} onChange={(e) => setFitment(i, { year_from: digits(e.target.value).slice(0, 4) })} inputMode="numeric" placeholder="From 2007" aria-label="First year" />
                    <TextInput value={f.year_to} onChange={(e) => setFitment(i, { year_to: digits(e.target.value).slice(0, 4) })} inputMode="numeric" placeholder="To 2012" aria-label="Last year" />
                    <TextInput value={f.engine} onChange={(e) => setFitment(i, { engine: e.target.value })} placeholder="Engine (optional)" maxLength={60} aria-label="Engine" />
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginTop: 8 }}>
                    <span style={O.fieldError}>{err ?? ""}</span>
                    {value.fitments.length > 1 && (
                      <button
                        type="button"
                        style={{ ...P.actionBtn, minHeight: 44, color: "#A50E22" }}
                        onClick={() => onChange({ ...value, fitments: value.fitments.filter((_, j) => j !== i) })}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
            <div>
              <button
                type="button"
                style={{ ...P.actionBtn, minHeight: 44, color: "#0F23A8" }}
                onClick={() => onChange({ ...value, fitments: [...value.fitments, { ...EMPTY_FITMENT }] })}
              >
                Add another car
              </button>
            </div>
            <div style={O.helper}>
              Buyers see "Seller says it fits" with these cars. A part that doesn't fit can be reported to CRAL as the wrong part.
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
