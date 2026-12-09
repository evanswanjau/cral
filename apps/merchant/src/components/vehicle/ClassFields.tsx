import { Field, Select } from "@cral/ui/v2";
import { MACHINE_TYPES, type MachineType, type VehicleType } from "../../lib/vehicle-categories.js";
import { registrationText, seatsFromText, seatsText, type RegistrationKind } from "../../lib/vehicle-form-view.js";
import "../form/form.css";

/**
 * The fields that depend on what kind of vehicle this is (PR H1 of
 * `docs/plans/hire-that-works.md`): seats for a car or van, a machine type
 * for machinery, and the plate - or, for a machine with none, its serial
 * number. Shared by onboarding's vehicle form and the portal's
 * `VehicleDetailsFields`, so the two ask the same questions.
 *
 * On v2 since Phase 7 M10a2: v2 `Field` and `Select`, labels linked,
 * errors on the field they name, required controls carry
 * `aria-required`. The rules moved unchanged to `lib/vehicle-form-view.ts`
 * and are re-exported here. Not from a canvas or preview screen: v2 tokens.
 */

export {
  asksSeats,
  formatPlate,
  formatSerial,
  machineTypeMissing,
  seatsFromText,
  type RegistrationKind,
} from "../../lib/vehicle-form-view.js";

const MACHINE_OPTIONS = [{ value: "", label: "Select a machine type" }, ...MACHINE_TYPES.map((t) => ({ value: t.value, label: t.label }))];
// A machine either has a plate or it doesn't: never blank, so no "" choice (v1 had none either).
const PLATE_OPTIONS = [
  { value: "plate", label: "It has a number plate" },
  { value: "serial", label: "No plate: use the serial number" },
];

export function SeatsField({
  value,
  onChange,
  showErrors,
  quietError,
}: {
  value: string;
  onChange: (next: string) => void;
  showErrors: boolean;
  /** The error isn't its own alert (the form's summary is); still linked. */
  quietError?: boolean;
}): JSX.Element {
  const bad = showErrors && seatsFromText(value) === null;
  return (
    <Field
      label="Seats"
      aria-required
      error={bad ? "Enter a number, e.g. 5 or 7." : undefined}
      quietError={quietError}
      hint="Including the driver. Hirers filter on this."
      inputMode="numeric"
      value={value}
      onChange={(e) => onChange(seatsText(e.target.value))}
      placeholder="5"
    />
  );
}

export function MachineTypeField({
  value,
  onChange,
  showErrors,
  quietError,
}: {
  value: MachineType | "";
  onChange: (next: MachineType | "") => void;
  showErrors: boolean;
  quietError?: boolean;
}): JSX.Element {
  return (
    <Select
      label="Machine type"
      aria-required
      error={showErrors && !value ? "Pick the closest match." : undefined}
      quietError={quietError}
      hint="Hirers filter on this."
      value={value}
      onChange={(e) => onChange(e.target.value as MachineType | "")}
      options={MACHINE_OPTIONS}
    />
  );
}

/**
 * The plate field; for machinery, first asks whether the machine has a
 * plate at all (decision 4: a machine may list by serial number).
 * Switching between the two clears what was typed, since a plate and a
 * serial number are formatted differently.
 */
export function RegistrationField({
  type,
  kind,
  value,
  onChange,
  showErrors,
  quietError,
}: {
  type: VehicleType;
  kind: RegistrationKind;
  value: string;
  onChange: (next: { registration: string; registrationKind: RegistrationKind }) => void;
  showErrors: boolean;
  quietError?: boolean;
}): JSX.Element {
  const serial = type === "machinery" && kind === "serial";
  const missing = showErrors && !value.trim();
  return (
    <>
      {type === "machinery" && (
        <Select
          label="Number plate"
          value={kind}
          onChange={(e) => onChange({ registration: "", registrationKind: e.target.value as RegistrationKind })}
          options={PLATE_OPTIONS}
        />
      )}
      <Field
        label={serial ? "Serial number" : "Registration"}
        aria-required
        error={missing ? "Required." : undefined}
        quietError={quietError}
        hint={serial ? "From the machine's plate or its papers." : "Spaced and uppercased as you type."}
        value={value}
        onChange={(e) => onChange(registrationText(e.target.value, serial))}
        placeholder={serial ? "CAT0320DKJ12345" : "KDL 442N"}
      />
    </>
  );
}
