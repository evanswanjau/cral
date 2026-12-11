import { useEffect, useId, useState } from "react";
import { Button, Field, Icon, Select, formatKes } from "@cral/ui/v2";
import { TextArea } from "../form/FormRow.js";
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
  yearText,
  type FitmentDraft,
  type ProductFormValue,
} from "../../lib/product-view.js";
import "../form/form.css";

/**
 * The product form (Phase 5 PT4), shared by "Add a product" and the edit
 * sheet, on v2 since Phase 7 M10a: v2 `Field` and `Select`, labels
 * linked, errors on the field they name. Categories and makes/models
 * come from CRAL's own lists (PT3). Numbers are kept as typed text; the
 * rules that turn them into the API's shape (and keep a price's cents)
 * live in `lib/product-view.ts` (Phase 7 M7a, tested), unchanged. The
 * price shows what the seller keeps, from the API's preview: the rate
 * itself is never on the page. Not from a canvas or preview screen: v2
 * tokens.
 */

/** What the seller keeps for the typed price, from the API (debounced); null while unknown. */
function useTakeHome(cents: number | null): Money | null {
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
  return keep;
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
  const base = useId();
  const errors = showErrors ? productFormErrors(value, isNew) : {};
  const { data: cats } = usePartCategories();
  const { data: makes } = useVehicleMakes();
  const top = cats?.data.find((c) => c.id === value.top_category_id);
  const leaf = top?.children.find((c) => c.id === value.category_id);
  const set = (k: keyof ProductFormValue) => (e: { target: { value: string } }) => onChange({ ...value, [k]: e.target.value });
  // The category error sits on the select still to pick: the category first, then the sub-category.
  // As before: no preview call while the price has an error.
  const keep = useTakeHome(errors.price ? null : parseShillings(value.price));

  function setFitment(i: number, patch: Partial<FitmentDraft>) {
    onChange({ ...value, fitments: value.fitments.map((f, j) => (j === i ? { ...f, ...patch } : f)) });
  }

  const categoryOptions = [{ value: "", label: "Pick a category" }, ...(cats?.data.map((c) => ({ value: c.id, label: c.name })) ?? [])];
  const subOptions = [{ value: "", label: top ? "Pick one" : "Pick the category first" }, ...(top?.children.map((c) => ({ value: c.id, label: c.name })) ?? [])];
  const conditionOptions = [
    { value: "", label: "Select" },
    ...(Object.keys(CONDITION_LABELS) as PartCondition[])
      .filter((c) => !leaf || leaf.used_allowed || c === "new_genuine" || c === "new_aftermarket")
      .map((c) => ({ value: c, label: CONDITION_LABELS[c] })),
  ];
  const shopOptions = [
    { value: "", label: "Pick your shop" },
    ...outlets.map((o) => ({ value: o.id, label: `${o.name}, ${o.county}${o.status !== "live" ? " (not approved yet)" : ""}` })),
  ];
  const makeOptions = [{ value: "", label: "Make" }, ...(makes?.data.map((m) => ({ value: m.id, label: m.name })) ?? [])];

  return (
    <div className="m-form">
      <div className="m-form__full">
        <Field
          label="What the part is"
          aria-required
          value={value.title}
          onChange={set("title")}
          error={errors.title}
          hint="As a mechanic would say it, like Front brake pads."
          placeholder="Front brake pads"
          maxLength={120}
        />
      </div>
      <Select
        label="Category"
        aria-required
        value={value.top_category_id}
        onChange={(e) => onChange({ ...value, top_category_id: e.target.value, category_id: "" })}
        error={top ? undefined : errors.category_id}
        options={categoryOptions}
      />
      <Select
        label="Sub-category"
        aria-required
        value={value.category_id}
        onChange={set("category_id")}
        disabled={!top}
        error={top ? errors.category_id : undefined}
        options={subOptions}
      />
      <Select
        label="Condition"
        aria-required
        value={value.condition}
        onChange={set("condition")}
        error={errors.condition}
        hint={leaf && !leaf.used_allowed ? `CRAL only lists new parts in ${leaf.name}.` : "Shown to buyers as you say it."}
        options={conditionOptions}
      />
      <Field label="Brand" value={value.brand} onChange={set("brand")} hint="Optional. Like Toyota, Bosch or Denso." placeholder="Bosch" maxLength={60} />
      <Field
        label="Price (KES)"
        aria-required
        value={value.price}
        onChange={set("price")}
        error={errors.price}
        hint={keep ? `You keep ${formatKes(keep.amount)} for each one sold, after CRAL's service fee.` : undefined}
        inputMode="decimal"
        placeholder="4500"
      />
      <Select
        label="Ships from"
        aria-required
        value={value.outlet_id}
        onChange={set("outlet_id")}
        error={errors.outlet_id}
        hint="Buyers can also collect it here."
        options={shopOptions}
      />
      {isNew && (
        <Field
          label="How many you have"
          aria-required
          value={value.stock_on_hand}
          onChange={(e) => onChange({ ...value, stock_on_hand: digits(e.target.value) })}
          error={errors.stock_on_hand}
          inputMode="numeric"
          placeholder="10"
        />
      )}
      <Field
        label="Tell me when stock is at or below"
        value={value.low_stock_threshold}
        onChange={(e) => onChange({ ...value, low_stock_threshold: digits(e.target.value) })}
        hint="We flag it on your products list."
        inputMode="numeric"
        placeholder="2"
      />
      <Field label="Your SKU" value={value.sku} onChange={set("sku")} hint="Optional. Your own code for it." placeholder="BP-FIELDER-F" maxLength={60} />
      <Field
        label="OEM part numbers"
        value={value.oem_numbers}
        onChange={set("oem_numbers")}
        hint="Optional. Separate with commas. Buyers who search a number find it."
        placeholder="04465-12592"
      />
      <TextArea
        id={`${base}-desc`}
        label="Description"
        required
        value={value.description}
        onChange={set("description")}
        error={errors.description}
        rows={4}
        maxLength={4000}
        placeholder="What's in the box, front or rear, left or right, anything a buyer should check."
      />

      <fieldset className="m-form__full m-form__set">
        <legend className="cr-field__label">Cars it fits</legend>
        <label className="m-form__check">
          <input type="checkbox" checked={value.universal_fit} onChange={(e) => onChange({ ...value, universal_fit: e.target.checked })} />
          Fits any car (like wiper blades or a universal bulb)
        </label>
        {!value.universal_fit && (
          <>
            {value.fitments.map((f, i) => {
              const make = makes?.data.find((m) => m.id === f.make_id);
              const err = errors[`fitments.${i}`];
              const errId = `${base}-fit-${i}-msg`;
              // productFormErrors: no model names the make and model; else the years are wrong.
              const carErr = err && !f.model_id ? { "aria-invalid": true as const, "aria-describedby": errId } : {};
              const yearErr = err && f.model_id ? { "aria-invalid": true as const, "aria-describedby": errId } : {};
              const modelOptions = [{ value: "", label: "Model" }, ...(make?.models.map((m) => ({ value: m.id, label: m.name })) ?? [])];
              return (
                <fieldset key={i} className="m-form__fit" aria-describedby={err ? errId : undefined}>
                  <legend className="cr-visually-hidden">Car {i + 1}</legend>
                  <div className="m-form__fitgrid">
                    <Select
                      label="Make"
                      value={f.make_id}
                      onChange={(e) => setFitment(i, { make_id: e.target.value, model_id: "" })}
                      {...carErr}
                      options={makeOptions}
                    />
                    <Select
                      label="Model"
                      value={f.model_id}
                      onChange={(e) => setFitment(i, { model_id: e.target.value })}
                      disabled={!make}
                      {...carErr}
                      options={modelOptions}
                    />
                    <Field label="First year" value={f.year_from} onChange={(e) => setFitment(i, { year_from: yearText(e.target.value) })} inputMode="numeric" placeholder="From 2007" {...yearErr} />
                    <Field label="Last year" value={f.year_to} onChange={(e) => setFitment(i, { year_to: yearText(e.target.value) })} inputMode="numeric" placeholder="To 2012" {...yearErr} />
                    <Field label="Engine" value={f.engine} onChange={(e) => setFitment(i, { engine: e.target.value })} placeholder="Engine (optional)" maxLength={60} />
                  </div>
                  {(err || value.fitments.length > 1) && (
                    <div className="m-form__fitfoot">
                      {err ? (
                        <p className="cr-field__msg cr-field__msg--error" id={errId} role="alert">
                          <Icon name="alert" size={14} /> {err}
                        </p>
                      ) : (
                        <span />
                      )}
                      {value.fitments.length > 1 && (
                        <Button
                          variant="danger"
                          aria-label={`Remove car ${i + 1}`}
                          onClick={() => onChange({ ...value, fitments: value.fitments.filter((_, j) => j !== i) })}
                        >
                          Remove
                        </Button>
                      )}
                    </div>
                  )}
                </fieldset>
              );
            })}
            <div>
              <Button variant="secondary" onClick={() => onChange({ ...value, fitments: [...value.fitments, { ...EMPTY_FITMENT }] })}>
                Add another car
              </Button>
            </div>
            <p className="cr-field__msg">
              Buyers see "Seller says it fits" with these cars. A part that doesn't fit can be reported to CRAL as the wrong part.
            </p>
          </>
        )}
      </fieldset>
    </div>
  );
}
