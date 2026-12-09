import { useId } from "react";
import { Chip, Field, Select } from "@cral/ui/v2";
import { FormRow } from "../form/FormRow.js";
import { COUNTIES } from "../../lib/kenya.js";
import { SERVICE_LABELS, SERVICE_TYPES, type ServiceType } from "../../lib/outlets-api.js";
import type { OutletFormValue } from "../../lib/premises-view.js";
import "../form/form.css";

/**
 * The premises form, shared by "Add premises" and the premises page's
 * edit sheet (Phase 4 GS1), on v2 since Phase 7 M10a: v2 `Field`,
 * `Select` and toggle `Chip`s, labels linked, errors on the field they
 * name. A parts dealer's premises (PT1) has no service list. Same values
 * and payload: the form rule lives in `lib/premises-view.ts` (moved
 * unchanged, re-exported below), and a locked edit still sends only
 * `outletEditBody`. Not from a canvas or preview screen: v2 tokens.
 */

export { EMPTY_OUTLET, outletFormMissing, type OutletFormValue } from "../../lib/premises-view.js";

const KIND_OPTIONS = [
  { value: "garage", label: "A garage" },
  { value: "parts", label: "A spare parts shop" },
];
const COUNTY_OPTIONS = [{ value: "", label: "Select a county" }, ...COUNTIES.map((c) => ({ value: c, label: c }))];

export function OutletFields({
  value,
  onChange,
  showErrors,
  detailsLocked = false,
  kindEditable = false,
}: {
  value: OutletFormValue;
  onChange: (next: OutletFormValue) => void;
  showErrors: boolean;
  /** Only when adding premises: garage or parts can't change afterwards. */
  kindEditable?: boolean;
  /** CRAL has these premises: name, address and county stay as sent. */
  detailsLocked?: boolean;
}): JSX.Element {
  const servicesId = useId();
  const set = (k: Exclude<keyof OutletFormValue, "service_types" | "kind">) => (e: { target: { value: string } }) =>
    onChange({ ...value, [k]: e.target.value });
  const err = (k: keyof OutletFormValue, min: number, msg: string) =>
    showErrors && String(value[k]).trim().length < min ? msg : undefined;
  const noService = showErrors && value.kind === "garage" && value.service_types.length === 0;

  function toggle(t: ServiceType) {
    const on = value.service_types.includes(t);
    onChange({ ...value, service_types: on ? value.service_types.filter((x) => x !== t) : [...value.service_types, t] });
  }

  return (
    <div className="m-form">
      {kindEditable && (
        <div className="m-form__full">
          {/* Always garage or parts: no blank choice. */}
          <Select
            label="What these premises are"
            aria-required
            value={value.kind}
            onChange={(e) => onChange({ ...value, kind: e.target.value as OutletFormValue["kind"] })}
            hint="A garage fixes cars here. A parts shop sells spare parts and may fit them."
            options={KIND_OPTIONS}
          />
        </div>
      )}
      <Field
        label="Name on site"
        aria-required
        value={value.name}
        onChange={set("name")}
        disabled={detailsLocked}
        error={err("name", 2, "Enter the name customers see.")}
        hint="The name on your sign, as customers know it."
        placeholder="Mwangi Motors"
      />
      <Select
        label="County"
        aria-required
        value={value.county}
        onChange={set("county")}
        disabled={detailsLocked}
        error={showErrors && !value.county ? "Pick the county." : undefined}
        options={COUNTY_OPTIONS}
      />
      <div className="m-form__full">
        <Field
          label="Address"
          aria-required
          value={value.address}
          onChange={set("address")}
          disabled={detailsLocked}
          error={err("address", 5, "Enter the street, building and how to find you.")}
          hint="Street, building and a landmark. Someone from CRAL visits this address."
          placeholder="Enterprise Road, next to the Total station"
        />
      </div>
      <Field
        label="Opening hours"
        aria-required
        value={value.opening_hours}
        onChange={set("opening_hours")}
        error={err("opening_hours", 3, "Enter your opening hours.")}
        placeholder="Mon to Sat, 8am to 6pm"
      />
      <Field
        label="Phone at the premises"
        value={value.phone}
        onChange={set("phone")}
        hint="Optional, if the premises has its own number."
        inputMode="tel"
        placeholder="0712 345 678"
      />
      {value.kind === "garage" && (
        <FormRow
          id={servicesId}
          label="Services you do here"
          required
          group
          full
          error={noService ? "Tick at least one service." : undefined}
          hint="Only what you can do on site today. The visit checks this."
        >
          {SERVICE_TYPES.map((t) => (
            <Chip key={t} selected={value.service_types.includes(t)} onClick={() => toggle(t)}>
              {SERVICE_LABELS[t]}
            </Chip>
          ))}
        </FormRow>
      )}
    </div>
  );
}
