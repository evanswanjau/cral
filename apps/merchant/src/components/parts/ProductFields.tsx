import { useEffect, useState, type CSSProperties } from "react";
import { FormField, Select, TextInput } from "../onboarding/primitives.js";
import { O } from "../onboarding/styles.js";
import { P } from "../portal/styles.js";
import type { Outlet } from "../../lib/outlets-api.js";
import {
  CONDITION_LABELS,
  fmtKes,
  pricePreview,
  usePartCategories,
  useVehicleMakes,
  type FitmentInput,
  type Money,
  type PartCondition,
  type Product,
  type ProductInput,
} from "../../lib/parts-products-api.js";

/**
 * The product form (Phase 5 PT4), shared by "Add a product" and the edit
 * modal. Categories and makes/models come from CRAL's own lists (PT3).
 * Numbers are kept as typed text and turned into the API's shape by
 * `toInput`. The price shows what the seller keeps, in shillings, from the
 * API's preview: the rate itself is never on the page.
 *
 * Not from a canvas; built from tokens.ts and the portal's form
 * primitives, like the sale listing form.
 */

export interface FitmentDraft {
  make_id: string;
  model_id: string;
  year_from: string;
  year_to: string;
  engine: string;
}

export interface ProductFormValue {
  outlet_id: string;
  top_category_id: string;
  category_id: string;
  title: string;
  brand: string;
  description: string;
  condition: PartCondition | "";
  price: string;
  sku: string;
  oem_numbers: string;
  universal_fit: boolean;
  fitments: FitmentDraft[];
  stock_on_hand: string;
  low_stock_threshold: string;
}

export const EMPTY_FITMENT: FitmentDraft = { make_id: "", model_id: "", year_from: "", year_to: "", engine: "" };

export function emptyProduct(outletId = ""): ProductFormValue {
  return {
    outlet_id: outletId,
    top_category_id: "",
    category_id: "",
    title: "",
    brand: "",
    description: "",
    condition: "",
    price: "",
    sku: "",
    oem_numbers: "",
    universal_fit: false,
    fitments: [{ ...EMPTY_FITMENT }],
    stock_on_hand: "",
    low_stock_threshold: "2",
  };
}

const digits = (s: string) => s.replace(/[^\d]/g, "");
const num = (s: string) => Number(digits(s));
const thisYear = new Date().getFullYear();

export function fromProduct(p: Product, topCategoryId: string): ProductFormValue {
  return {
    outlet_id: p.outlet?.id ?? "",
    top_category_id: topCategoryId,
    category_id: p.category?.id ?? "",
    title: p.title,
    brand: p.brand ?? "",
    description: p.description,
    condition: p.condition,
    price: String(Math.round(p.price.amount / 100)),
    sku: p.sku ?? "",
    oem_numbers: p.oem_numbers.join(", "),
    universal_fit: p.universal_fit,
    fitments: p.fitments.length
      ? p.fitments.map((f) => ({
          make_id: f.make_id,
          model_id: f.model_id,
          year_from: String(f.year_from),
          year_to: String(f.year_to),
          engine: f.engine ?? "",
        }))
      : [{ ...EMPTY_FITMENT }],
    stock_on_hand: String(p.stock.on_hand),
    low_stock_threshold: String(p.stock.low_stock_threshold),
  };
}

/** A fitment row the seller has started; blank rows are ignored. */
const started = (f: FitmentDraft) => Boolean(f.make_id || f.model_id || f.year_from || f.year_to);

export function productFormErrors(v: ProductFormValue, isNew: boolean): Record<string, string> {
  const e: Record<string, string> = {};
  if (!v.outlet_id) e.outlet_id = "Pick the shop it ships from.";
  if (!v.category_id) e.category_id = "Pick the category and sub-category.";
  if (v.title.trim().length < 3) e.title = "Name the part, like Front brake pads.";
  if (v.description.trim().length < 10) e.description = "Say a little more about the part.";
  if (!v.condition) e.condition = "Pick the condition.";
  if (num(v.price) < 10) e.price = "Enter the price in shillings.";
  if (isNew && !digits(v.stock_on_hand)) e.stock_on_hand = "Enter how many you have, even 0.";
  v.fitments.forEach((f, i) => {
    if (!started(f)) return;
    const from = num(f.year_from);
    const to = num(f.year_to);
    if (!f.model_id) e[`fitments.${i}`] = "Pick the make and model.";
    else if (from < 1950 || from > thisYear + 1 || to < from || to > thisYear + 1) e[`fitments.${i}`] = "Enter the years it fits, like 2007 to 2012.";
  });
  return e;
}

export function toInput(v: ProductFormValue, isNew: boolean): ProductInput {
  const fitments: FitmentInput[] = v.universal_fit
    ? []
    : v.fitments.filter(started).map((f) => ({
        model_id: f.model_id,
        year_from: num(f.year_from),
        year_to: num(f.year_to),
        engine: f.engine.trim() || null,
      }));
  return {
    outlet_id: v.outlet_id,
    category_id: v.category_id,
    title: v.title.trim(),
    brand: v.brand.trim() || null,
    description: v.description.trim(),
    condition: v.condition as PartCondition,
    price: { amount: num(v.price) * 100, currency: "KES" },
    sku: v.sku.trim() || null,
    oem_numbers: v.oem_numbers
      .split(/[,\n]/)
      .map((s) => s.trim())
      .filter(Boolean),
    universal_fit: v.universal_fit,
    fitments,
    ...(isNew ? { stock_on_hand: num(v.stock_on_hand) } : {}),
    low_stock_threshold: num(v.low_stock_threshold),
  };
}

/** "You keep KES X" for the typed price, from the API (debounced). */
function TakeHome({ shillings }: { shillings: number }): JSX.Element | null {
  const [keep, setKeep] = useState<Money | null>(null);
  useEffect(() => {
    if (shillings < 10) {
      setKeep(null);
      return;
    }
    let live = true;
    const t = window.setTimeout(() => {
      pricePreview(shillings * 100)
        .then((r) => live && setKeep(r.take_home))
        .catch(() => live && setKeep(null));
    }, 350);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [shillings]);
  if (!keep) return null;
  return <div style={O.helper}>You keep {fmtKes(keep)} for each one sold, after CRAL's service fee.</div>;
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
        <TextInput value={value.price} onChange={set("price")} error={!!errors.price} inputMode="numeric" placeholder="4500" />
        {!errors.price && <TakeHome shillings={num(value.price)} />}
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
          <TextInput value={value.stock_on_hand} onChange={set("stock_on_hand")} error={!!errors.stock_on_hand} inputMode="numeric" placeholder="10" />
        </FormField>
      )}
      <FormField label="Tell me when stock is at or below" helper="We flag it on your products list.">
        <TextInput value={value.low_stock_threshold} onChange={set("low_stock_threshold")} inputMode="numeric" placeholder="2" />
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
                        style={{ ...P.actionBtn, minHeight: 36, color: "#A50E22" }}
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
              Buyers see "Seller says it fits" with these cars. A part sold for a car it doesn't fit is refunded.
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
