import { useQuery } from "@tanstack/react-query";
import { Field, Select } from "@cral/ui/v2";
import type { CarInput } from "../../lib/garage-api.js";
import { VEHICLE_MAKES_KEY, listVehicleMakes } from "../../lib/parts-catalog-api.js";
import "../account/account.css";
import "./garage.css";

/**
 * The car form (Phase 4 GS2), shared by "My cars" and the garage request
 * form's "another car" fields. The chassis number is optional here and is
 * shown only to a garage asked to quote, never publicly.
 *
 * On v2 fields in Phase 7 C7a. Not from a canvas file.
 */

/**
 * `make_id` / `model_id`: an id from CRAL's list (Phase 5 PT3), `OTHER` for
 * "not on the list" (then the typed `make` / `model` are sent), or "" for
 * nothing picked yet. With an empty list (none loaded yet) the form falls
 * back to typing, as it was before the list existed.
 */
export type CarDraft = {
  make_id: string;
  model_id: string;
  make: string;
  model: string;
  year: string;
  plate: string;
  chassis_number: string;
};

export const OTHER = "other";

export const EMPTY_CAR: CarDraft = { make_id: "", model_id: "", make: "", model: "", year: "", plate: "", chassis_number: "" };

const isListed = (id: string | undefined) => !!id && id !== OTHER;

/** Null when the draft is ready to send; otherwise what to fix. */
export function carDraftProblem(d: CarDraft): string | null {
  const year = Number(d.year);
  if (isListed(d.make_id) && !d.model_id) return "Pick the model, or choose \"Not listed\".";
  if (!isListed(d.model_id) && (d.make.trim().length < 2 || !d.model.trim())) return "Pick the car's make and model.";
  if (!Number.isInteger(year) || year < 1960 || year > new Date().getFullYear() + 1) return "Enter the year the car was made.";
  if (d.plate.trim().length < 4) return "Enter the number plate.";
  return null;
}

export function toCarInput(d: CarDraft): CarInput {
  const rest = { year: Number(d.year), plate: d.plate.trim(), chassis_number: d.chassis_number.trim() || null };
  if (isListed(d.model_id)) return { model_id: d.model_id, ...rest };
  return { make: d.make.trim(), model: d.model.trim(), ...rest };
}

export function CarFields({ value, onChange }: { value: CarDraft; onChange: (next: CarDraft) => void }): JSX.Element {
  const set = (k: keyof CarDraft) => (e: { target: { value: string } }) => onChange({ ...value, [k]: e.target.value });
  const { data } = useQuery({ queryKey: VEHICLE_MAKES_KEY, queryFn: listVehicleMakes, staleTime: 60 * 60 * 1000 });
  const makes = data?.data ?? [];
  // Drafts kept from before the list existed have no ids.
  const makeId = value.make_id ?? "";
  const modelId = value.model_id ?? "";
  const make = makes.find((m) => m.id === makeId);
  const typedMake = !makes.length || makeId === OTHER;
  const typedModel = typedMake || modelId === OTHER;

  function pickMake(id: string) {
    const m = makes.find((x) => x.id === id);
    onChange({ ...value, make_id: id, model_id: id === OTHER ? OTHER : "", make: m ? m.name : "", model: "" });
  }
  function pickModel(id: string) {
    const m = make?.models.find((x) => x.id === id);
    onChange({ ...value, model_id: id, make: make?.name ?? value.make, model: m ? m.name : "" });
  }

  const makeOptions = [{ value: "", label: "Pick the make" }, ...makes.map((m) => ({ value: m.id, label: m.name })), { value: OTHER, label: "Not listed" }];
  const modelOptions = [
    { value: "", label: make ? "Pick the model" : "Pick the make first" },
    ...(make?.models ?? []).map((m) => ({ value: m.id, label: m.name })),
    { value: OTHER, label: "Not listed" },
  ];

  return (
    <div className="cral-gar-grid">
      {typedMake ? (
        <Field label="Make" value={value.make} onChange={set("make")} placeholder="Toyota" autoComplete="off" />
      ) : (
        <Select label="Make" value={makeId} onChange={(e) => pickMake(e.target.value)} options={makeOptions} />
      )}
      {typedModel ? (
        <Field label="Model" value={value.model} onChange={set("model")} placeholder="Fielder" autoComplete="off" />
      ) : (
        <Select label="Model" value={modelId} disabled={!make} onChange={(e) => pickModel(e.target.value)} options={modelOptions} />
      )}
      {(makeId === OTHER || modelId === OTHER) && makes.length > 0 && (
        <div className="cral-gar-grid__full">
          <button type="button" className="cral-textbtn" onClick={() => (makeId === OTHER ? pickMake("") : pickModel(""))}>
            Back to the list
          </button>
        </div>
      )}
      <Field
        label="Year"
        value={value.year}
        onChange={(e) => onChange({ ...value, year: e.target.value.replace(/\D/g, "").slice(0, 4) })}
        inputMode="numeric"
        placeholder="2014"
      />
      <Field label="Number plate" value={value.plate} onChange={set("plate")} placeholder="KDA 123B" autoComplete="off" />
      <div className="cral-gar-grid__full">
        <Field
          label="Chassis number (optional)"
          hint="From the logbook. Only garages you ask see it, so they quote for your exact car."
          value={value.chassis_number}
          onChange={set("chassis_number")}
          autoComplete="off"
        />
      </div>
    </div>
  );
}
