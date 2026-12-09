import { useId } from "react";
import { DateField, Field, Icon, Select } from "@cral/ui/v2";
import { COUNTIES } from "../../lib/kenya.js";
import { driverRateText, todayIso, type DriverFormValue } from "../../lib/driver-view.js";
import "../form/form.css";

/**
 * The short driver form, shared by "Add a driver" and the detail screen's
 * edit sheet. Deliberately light (owner's call, 2026-10-18): who they are,
 * their licence, where they work, and what they charge.
 *
 * On v2 since Phase 7 M10a2: v2 `Field`, `DateField` and `Select`, labels
 * linked, errors on the field they name. The value shape and
 * `driverFormMissing` moved unchanged to `lib/driver-view.ts` and are
 * re-exported here. Not from a canvas or preview screen: v2 tokens.
 */

export { EMPTY_DRIVER, driverFormMissing, type DriverFormValue } from "../../lib/driver-view.js";

const COUNTY_OPTIONS = [{ value: "", label: "Select a county" }, ...COUNTIES.map((c) => ({ value: c, label: c }))];

export function DriverFields({
  value,
  onChange,
  showErrors,
  identityLocked = false,
}: {
  value: DriverFormValue;
  onChange: (next: DriverFormValue) => void;
  showErrors: boolean;
  /** A reviewer has the identity fields - only county and rates stay editable. */
  identityLocked?: boolean;
}): JSX.Element {
  const id = useId();
  const set = (k: keyof DriverFormValue) => (e: { target: { value: string } }) => onChange({ ...value, [k]: e.target.value });
  const req = (k: keyof DriverFormValue) => (showErrors && !String(value[k]).trim() ? "Required." : undefined);
  const noRate = showErrors && !(value.daily_rate.trim() || value.hourly_rate.trim() || value.trip_rate.trim());
  const rate = (k: "daily_rate" | "hourly_rate" | "trip_rate") => (e: { target: { value: string } }) =>
    onChange({ ...value, [k]: driverRateText(e.target.value) });
  const lock = identityLocked;
  const ratesMsg = `${id}-rates-msg`;
  // On an error every rate box is flagged and points at the one alert; otherwise the fieldset carries the hint.
  const rateAria = noRate ? { "aria-invalid": true as const, "aria-describedby": ratesMsg } : {};

  return (
    <div className="m-form">
      <Field label="Full name" aria-required value={value.full_name} onChange={set("full_name")} disabled={lock} error={req("full_name")} hint="As it appears on the licence." />
      <Field
        label="Phone"
        aria-required
        type="tel"
        value={value.phone}
        onChange={set("phone")}
        disabled={lock}
        error={req("phone")}
        hint="We text them the job details."
        placeholder="0712 345 678"
      />
      <Field label="National ID number" aria-required value={value.national_id} onChange={set("national_id")} disabled={lock} error={req("national_id")} />
      <Field label="KRA PIN" aria-required value={value.kra_pin} onChange={set("kra_pin")} disabled={lock} error={req("kra_pin")} />
      <Field label="Licence number" aria-required value={value.licence_number} onChange={set("licence_number")} disabled={lock} error={req("licence_number")} />
      <DateField
        label="Licence expiry"
        aria-required
        min={todayIso()}
        value={value.licence_expiry}
        onChange={set("licence_expiry")}
        disabled={lock}
        error={req("licence_expiry")}
      />
      <Select label="County" aria-required value={value.county} onChange={set("county")} error={req("county")} hint="Where they take jobs." options={COUNTY_OPTIONS} />

      <fieldset className="m-form__set m-form__full" {...(noRate ? {} : { "aria-describedby": ratesMsg })}>
        <legend className="cr-field__label">
          Rates
          <span className="m-form__req" aria-hidden="true">
            {" *"}
          </span>
          <span className="cr-visually-hidden"> (required)</span>
        </legend>
        <div className="m-form">
          <Field label="Per day (KES)" inputMode="numeric" value={value.daily_rate} onChange={rate("daily_rate")} placeholder="3000" {...rateAria} />
          <Field label="Per hour (KES)" inputMode="numeric" value={value.hourly_rate} onChange={rate("hourly_rate")} placeholder="500" {...rateAria} />
          <Field label="Per trip (KES)" inputMode="numeric" value={value.trip_rate} onChange={rate("trip_rate")} placeholder="8000" {...rateAria} />
        </div>
        {noRate ? (
          <p className="cr-field__msg cr-field__msg--error" id={ratesMsg} role="alert">
            <Icon name="alert" size={14} /> Set at least one rate.
          </p>
        ) : (
          <p className="cr-field__msg" id={ratesMsg}>
            Set any you offer. The hirer pays this; you keep it after CRAL's service fee (see the merchant terms).
          </p>
        )}
      </fieldset>
    </div>
  );
}
