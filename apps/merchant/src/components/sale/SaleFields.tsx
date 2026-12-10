import { Field, Select } from "@cral/ui/v2";
import { COUNTIES } from "../../lib/kenya.js";
import { ACCIDENT_LABELS, BODY_LABELS, IMPORT_LABELS, useSaleFees } from "../../lib/sales-api.js";
import { saleFeeLine, saleFormErrors, type SaleFormValue } from "../../lib/sale-view.js";
import "../form/form.css";

/**
 * The sale listing form, shared by "List a car for sale" and the listing
 * page's edit sheet (Phase 6 CS1), on v2 since Phase 7 M10a: v2 `Field`
 * and `Select`, labels linked, errors on the field they name. Same
 * values, same rules, same payload: the mappers live in
 * `lib/sale-view.ts` (moved unchanged, re-exported below). Not from a
 * canvas or preview screen: v2 tokens.
 */

export { EMPTY_SALE, fromListing, saleFormErrors, toInput, type SaleFormValue } from "../../lib/sale-view.js";

const opts = (labels: Record<string, string>, blank = "Select") => [
  { value: "", label: blank },
  ...Object.entries(labels).map(([value, label]) => ({ value, label })),
];

const GEARBOX = opts({ automatic: "Automatic", manual: "Manual" });
const FUEL = opts({ petrol: "Petrol", diesel: "Diesel", hybrid: "Hybrid", electric: "Electric" });
const ENCUMBERED = opts({ no: "No, the logbook is clear", yes: "Yes, a bank or lender is joint owner" });
const COUNTY_OPTIONS = [{ value: "", label: "Select a county" }, ...COUNTIES.map((c) => ({ value: c, label: c }))];
// Always set (true by default), so no blank choice: the value is never empty.
const NEGOTIABLE = [
  { value: "yes", label: "Yes, the price is negotiable" },
  { value: "no", label: "No, the price is fixed" },
];

export function SaleFields({
  value,
  onChange,
  showErrors,
  checkedLocked = false,
}: {
  value: SaleFormValue;
  onChange: (next: SaleFormValue) => void;
  showErrors: boolean;
  /** Live or paused: only price, negotiable, viewing area and description change. */
  checkedLocked?: boolean;
}): JSX.Element {
  const errors = showErrors ? saleFormErrors(value) : {};
  const set = (k: keyof SaleFormValue) => (e: { target: { value: string } }) => onChange({ ...value, [k]: e.target.value });
  const lock = checkedLocked;
  // CRAL's fee for this price (CS3e), shown only once CRAL has set its fees.
  const fees = useSaleFees();
  const feeLine = saleFeeLine(fees.data, value.price);

  return (
    <div className="m-form">
      <Field label="Make" aria-required value={value.make} onChange={set("make")} disabled={lock} error={errors.make} placeholder="Toyota" />
      <Field label="Model" aria-required value={value.model} onChange={set("model")} disabled={lock} error={errors.model} placeholder="Prado TX" />
      <Field
        label="Year of manufacture"
        aria-required
        value={value.year}
        onChange={set("year")}
        disabled={lock}
        error={errors.year}
        inputMode="numeric"
        placeholder="2016"
      />
      <Field
        label="Registration plate"
        aria-required
        value={value.registration}
        onChange={set("registration")}
        disabled={lock}
        error={errors.registration}
        hint="As on the logbook. Buyers don't see it."
        placeholder="KDA 123A"
      />
      <Select label="Body type" aria-required value={value.body_type} onChange={set("body_type")} disabled={lock} error={errors.body_type} options={opts(BODY_LABELS)} />
      <Field
        label="Mileage (km)"
        aria-required
        value={value.mileage_km}
        onChange={set("mileage_km")}
        disabled={lock}
        error={errors.mileage_km}
        inputMode="numeric"
        placeholder="98000"
      />
      <Select label="Gearbox" aria-required value={value.transmission} onChange={set("transmission")} disabled={lock} error={errors.transmission} options={GEARBOX} />
      <Select label="Fuel" aria-required value={value.fuel} onChange={set("fuel")} disabled={lock} error={errors.fuel} options={FUEL} />
      <Field label="Engine (cc)" hint="Optional." value={value.engine_cc} onChange={set("engine_cc")} disabled={lock} inputMode="numeric" placeholder="2800" />
      <Field label="Colour" hint="Optional." value={value.colour} onChange={set("colour")} disabled={lock} placeholder="Pearl white" />
      <Select
        label="Import status"
        aria-required
        value={value.import_status}
        onChange={set("import_status")}
        disabled={lock}
        error={errors.import_status}
        options={opts(IMPORT_LABELS)}
      />
      <Select
        label="Accident history"
        aria-required
        value={value.accident_history}
        onChange={set("accident_history")}
        disabled={lock}
        error={errors.accident_history}
        options={opts(ACCIDENT_LABELS)}
      />
      <Select
        label="Is a bank or lender on the logbook?"
        aria-required
        value={value.encumbered}
        onChange={set("encumbered")}
        disabled={lock}
        error={errors.encumbered}
        hint="Common with financed cars. CRAL checks this against the logbook."
        options={ENCUMBERED}
      />
      <Select label="County" aria-required value={value.county} onChange={set("county")} disabled={lock} error={errors.county} options={COUNTY_OPTIONS} />
      <div className="m-form__full">
        <Field
          label="Known faults"
          aria-required
          value={value.known_faults}
          onChange={set("known_faults")}
          disabled={lock}
          error={errors.known_faults}
          hint='Anything a buyer should know. "None known" is fine if that is true.'
          placeholder="None known"
        />
      </div>
      <Field
        label="Asking price (KES)"
        aria-required
        value={value.price}
        onChange={set("price")}
        error={errors.price}
        hint={feeLine}
        inputMode="numeric"
        placeholder="6450000"
      />
      <Select
        label="Open to offers?"
        value={value.negotiable ? "yes" : "no"}
        onChange={(e) => onChange({ ...value, negotiable: e.target.value === "yes" })}
        options={NEGOTIABLE}
      />
      <div className="m-form__full">
        <Field
          label="Where buyers can view it"
          aria-required
          value={value.viewing_area}
          onChange={set("viewing_area")}
          error={errors.viewing_area}
          hint="An area, not your street address. Buyers who sign in and confirm their phone also see your phone number."
          placeholder="Westlands"
        />
      </div>
      <div className="m-form__full">
        <Field
          label="Description"
          value={value.description}
          onChange={set("description")}
          hint="Optional. Service history, extras, why you're selling."
          placeholder="Full service history at the dealer. New tyres in March."
        />
      </div>
    </div>
  );
}
