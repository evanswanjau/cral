import { useId } from "react";
import { Field, Select } from "@cral/ui/v2";
import { Combobox } from "../form/Combobox.js";
import { FormRow, rowAria } from "../form/FormRow.js";
import { MAKE_NAMES, modelsForMake, POPULAR_KENYAN_MAKES } from "../../lib/vehicle-catalogue.js";
import { TRUCK_TYPES, VEHICLE_CATEGORIES, type TruckType, type VehicleType } from "../../lib/vehicle-categories.js";
import {
  asksSeats,
  FUELS,
  payloadKgFromTonnes,
  tonnesText,
  TRANSMISSIONS,
  vehicleYearText,
  type Fuel,
  type Transmission,
  type VehicleDetailsValue,
} from "../../lib/vehicle-form-view.js";
import { MachineTypeField, RegistrationField, SeatsField } from "./ClassFields.js";
import "../form/form.css";

/**
 * The logbook-derived fields, shared by the Add-a-vehicle page and the
 * vehicle page's logbook sheet. On v2 since Phase 7 M10a2: v2 `Field`,
 * `Select` and the v2 `Combobox`, labels linked, errors on the field they
 * name. The value shape and the payload mappers moved unchanged to
 * `lib/vehicle-form-view.ts` and are re-exported below, so callers import
 * what they did before. Not from a canvas or preview screen: v2 tokens.
 */

export {
  classDetailsMissing,
  classPayload,
  EMPTY_VEHICLE_DETAILS,
  formatPlate,
  FUELS,
  payloadKgFromTonnes,
  tonnesFromKg,
  TRANSMISSIONS,
  truckDetailsMissing,
  truckPayload,
  type Fuel,
  type Transmission,
  type VehicleDetailsValue,
} from "../../lib/vehicle-form-view.js";

// The type, gearbox and fuel always hold a value (sedan, Automatic, Petrol by default): no "" choice, as in v1.
const TYPE_OPTIONS = VEHICLE_CATEGORIES.map((t) => ({ value: t.value, label: t.label }));
const TRUCK_OPTIONS = [{ value: "", label: "Select a truck type" }, ...TRUCK_TYPES.map((t) => ({ value: t.value, label: t.label }))];
const GEARBOX_OPTIONS = TRANSMISSIONS.map((t) => ({ value: t, label: t }));
const FUEL_OPTIONS = FUELS.map((f) => ({ value: f, label: f }));

/**
 * Renders a run of fields (no grid wrapper: the caller supplies `.m-form`).
 * County, pickup address and rate are the price sheet's. Onboarding's
 * vehicle step (M10c1) passes its own make and model placeholders for a
 * truck or a machine, and `quietErrors` (its summary alert is the only
 * alert; each field's error stays linked).
 */
export function VehicleDetailsFields({
  value,
  onChange,
  showErrors = false,
  placeholders = { make: "Toyota", model: "Land Cruiser Prado" },
  quietErrors = false,
}: {
  value: VehicleDetailsValue;
  onChange: (next: VehicleDetailsValue) => void;
  showErrors?: boolean;
  placeholders?: { make: string; model: string };
  quietErrors?: boolean;
}): JSX.Element {
  const set = <K extends keyof VehicleDetailsValue>(key: K, v: VehicleDetailsValue[K]) => onChange({ ...value, [key]: v });
  const id = useId();
  const makeId = `${id}-make`;
  const modelId = `${id}-model`;
  const makeError = showErrors && !value.make.trim() ? "Required." : undefined;
  const modelError = showErrors && !value.model.trim() ? "Required." : undefined;
  const makeHint = "Pick from the list or type your own.";
  const modelHint = "Include the trim if the logbook does.";
  const badTonnes = showErrors && payloadKgFromTonnes(value.payload_t) === null;

  return (
    <>
      <Select
        label="Vehicle type"
        value={value.type}
        onChange={(e) => {
          const type = e.target.value as VehicleType;
          // Only a machine may go without a plate.
          onChange({ ...value, type, ...(type === "machinery" ? {} : { registration_kind: "plate" as const }) });
        }}
        options={TYPE_OPTIONS}
      />
      {value.type === "truck" && (
        <>
          <Select
            label="Truck type"
            aria-required
            error={showErrors && !value.truck_type ? "Pick the closest match." : undefined}
            quietError={quietErrors}
            value={value.truck_type}
            onChange={(e) => set("truck_type", e.target.value as TruckType | "")}
            options={TRUCK_OPTIONS}
          />
          <Field
            label="Carries up to (tonnes)"
            aria-required
            error={badTonnes ? "Enter tonnes, e.g. 4 or 1.5." : undefined}
            quietError={quietErrors}
            hint="Hirers filter on this."
            inputMode="decimal"
            value={value.payload_t}
            onChange={(e) => set("payload_t", tonnesText(e.target.value))}
            placeholder="4"
          />
        </>
      )}
      {value.type === "machinery" && (
        <MachineTypeField value={value.machine_type} onChange={(v) => set("machine_type", v)} showErrors={showErrors} quietError={quietErrors} />
      )}
      <FormRow id={makeId} label="Make" required error={makeError} hint={makeHint} quietError={quietErrors}>
        <Combobox
          value={value.make}
          onChange={(v) => set("make", v)}
          options={MAKE_NAMES}
          defaultOptions={POPULAR_KENYAN_MAKES}
          placeholder={placeholders.make}
          error={!!makeError}
          emptyHint="Not listed - we'll use what you typed."
          aria={rowAria(makeId, { required: true, error: makeError, hint: makeHint })}
        />
      </FormRow>
      <FormRow id={modelId} label="Model" required error={modelError} hint={modelHint} quietError={quietErrors}>
        <Combobox
          value={value.model}
          onChange={(v) => set("model", v)}
          options={modelsForMake(value.make)}
          placeholder={placeholders.model}
          error={!!modelError}
          emptyHint="Not listed - we'll use what you typed."
          aria={rowAria(modelId, { required: true, error: modelError, hint: modelHint })}
        />
      </FormRow>
      <Field
        label="Year"
        aria-required
        error={showErrors && !value.year.trim() ? "Required." : undefined}
        quietError={quietErrors}
        hint="Four digits."
        inputMode="numeric"
        value={value.year}
        onChange={(e) => set("year", vehicleYearText(e.target.value))}
        placeholder="2019"
      />
      <RegistrationField
        type={value.type}
        kind={value.registration_kind}
        value={value.registration}
        onChange={(next) => onChange({ ...value, registration: next.registration, registration_kind: next.registrationKind })}
        showErrors={showErrors}
        quietError={quietErrors}
      />
      {asksSeats(value.type) && <SeatsField value={value.seats} onChange={(v) => set("seats", v)} showErrors={showErrors} quietError={quietErrors} />}
      {/* Nobody picks a machine by its gearbox, and no screen shows it (PR H6, as onboarding): the value is still sent, unchanged. */}
      {value.type !== "machinery" && (
        <Select label="Transmission" value={value.transmission} onChange={(e) => set("transmission", e.target.value as Transmission)} options={GEARBOX_OPTIONS} />
      )}
      <Select label="Fuel" value={value.fuel} onChange={(e) => set("fuel", e.target.value as Fuel)} options={FUEL_OPTIONS} />
      <Field label="Colour" hint="As written in the logbook." value={value.colour} onChange={(e) => set("colour", e.target.value)} placeholder="Pearl white" />
    </>
  );
}
