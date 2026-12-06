import { useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiClientError } from "../lib/api.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { carName, createCar, deleteCar, listCars, updateCar, type Car } from "../lib/garage-api.js";
import { CarFields, EMPTY_CAR, OTHER, carDraftProblem, toCarInput, type CarDraft } from "../components/garage/CarFields.js";
import { VEHICLE_MAKES_KEY, listVehicleMakes, type VehicleMake } from "../lib/parts-catalog-api.js";
import { bodyText } from "../components/subsite/Section.js";
import { useLaunch } from "../lib/launch.js";

/**
 * `/my-cars`: the customer's own cars (Phase 4 GS2). Every garage request
 * names one of these, and each car's service record (GS4) is at
 * `/my-cars/:id`. A car with requests on it stays (its history does too).
 *
 * Not from a canvas; built from tokens.ts and the sub-site's idiom.
 */

/**
 * A car already on CRAL's list opens with its make and model picked. One
 * that isn't (added before the list, or typed) opens with its make picked
 * when the name matches one on the list, so the customer only picks the
 * model; a make the list doesn't have stays typed ("Not listed").
 */
function toDraft(c: Car, makes: VehicleMake[]): CarDraft {
  const rest = { make: c.make, model: c.model, year: String(c.year), plate: c.plate, chassis_number: c.chassis_number ?? "" };
  if (c.model_id && c.make_id) return { ...rest, make_id: c.make_id, model_id: c.model_id };
  if (!makes.length) return { ...rest, make_id: "", model_id: "" };
  const make = makes.find((m) => m.name.toLowerCase() === c.make.trim().toLowerCase());
  return make ? { ...rest, make_id: make.id, model_id: "" } : { ...rest, make_id: OTHER, model_id: OTHER };
}

export function MyCars(): JSX.Element {
  const garageOpen = useLaunch().services.garage;
  usePageTitle("My cars");
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["my-cars"], queryFn: listCars });
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [draft, setDraft] = useState<CarDraft>(EMPTY_CAR);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cars = data?.data ?? [];
  const { data: makesData } = useQuery({ queryKey: VEHICLE_MAKES_KEY, queryFn: listVehicleMakes, staleTime: 60 * 60 * 1000 });
  const makes = makesData?.data ?? [];

  function open(id: string | "new", d: CarDraft) {
    setEditing(id);
    setDraft(d);
    setError(null);
  }

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setEditing(null);
      await queryClient.invalidateQueries({ queryKey: ["my-cars"] });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "That didn't save. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function save() {
    const problem = carDraftProblem(draft);
    if (problem) return setError(problem);
    void run(() => (editing === "new" ? createCar(toCarInput(draft)) : updateCar(editing!, toCarInput(draft))));
  }

  const form = (
    <div style={S.card}>
      <CarFields value={draft} onChange={setDraft} />
      {error && <p role="alert" style={{ ...bodyText, color: "#A50E22", marginTop: 10 }}>{error}</p>}
      <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
        <button type="button" style={S.primary} disabled={busy} onClick={save}>{busy ? "Saving…" : "Save car"}</button>
        <button type="button" style={S.secondary} onClick={() => setEditing(null)}>Cancel</button>
      </div>
    </div>
  );

  return (
    <div style={S.wrap}>
      <h1 style={S.h1}>My cars</h1>
      <p style={{ ...bodyText, maxWidth: 600 }}>
        The cars you ask garages about. Your chassis number is shown only to the garages you ask to quote.
      </p>

      <div style={{ display: "grid", gap: 10, marginTop: 20 }}>
        {isLoading && <p style={bodyText}>Loading…</p>}
        {!isLoading && cars.length === 0 && editing !== "new" && <p style={bodyText}>No cars yet.</p>}
        {cars.map((c) =>
          editing === c.id ? (
            <div key={c.id}>{form}</div>
          ) : (
            <div key={c.id} style={{ ...S.card, display: "flex", gap: 12, alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
              <div style={{ minWidth: 0 }}>
                <div style={S.title}>{carName(c)}</div>
                <div style={{ ...bodyText, fontSize: 13, fontFamily: "'IBM Plex Mono',monospace" }}>
                  {c.plate}
                  {c.chassis_number ? ` · ${c.chassis_number}` : ""}
                </div>
                {c.needs_model && makes.length > 0 && (
                  <p style={{ ...bodyText, fontSize: 13, margin: "6px 0 0" }}>
                    Pick this car's model from our list so parts can be matched to it.{" "}
                    <button type="button" style={S.inlineLink} onClick={() => open(c.id, toDraft(c, makes))}>
                      Pick the model
                    </button>
                  </p>
                )}
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <Link to={`/my-cars/${c.id}`} style={{ ...S.secondary, display: "inline-flex", alignItems: "center", textDecoration: "none", boxSizing: "border-box" }}>
                  Service record
                </Link>
                <button type="button" style={S.secondary} onClick={() => open(c.id, toDraft(c, makes))}>Edit</button>
                <button type="button" style={{ ...S.secondary, color: "#A50E22" }} disabled={busy} onClick={() => void run(() => deleteCar(c.id))}>
                  Remove
                </button>
              </div>
            </div>
          ),
        )}
        {editing === "new" ? form : (
          <div>
            <button type="button" style={S.primary} onClick={() => open("new", EMPTY_CAR)}>Add a car</button>
          </div>
        )}
        {error && editing === null && <p role="alert" style={{ ...bodyText, color: "#A50E22" }}>{error}</p>}
      </div>

      {garageOpen && (
        <p style={{ ...bodyText, marginTop: 24 }}>
          Need work done? <Link to="/garage" style={{ color: "#0F23A8", fontWeight: 600 }}>Ask garages for a price</Link>.
        </p>
      )}
    </div>
  );
}

const S = {
  wrap: { maxWidth: 880, margin: "0 auto", padding: "clamp(24px,4vw,48px) clamp(16px,4vw,40px)" },
  h1: { margin: "0 0 10px", font: "700 clamp(26px,3.6vw,36px)/1.1 Archivo,sans-serif", fontVariationSettings: "'wdth' 108", letterSpacing: "-.02em", color: "#0B0F1A" },
  title: { font: "600 16px/1.3 Archivo,sans-serif", color: "#0B0F1A" },
  card: { padding: 16, background: "#FFFFFF", border: "1px solid #E4E7EC", borderRadius: 12 },
  primary: { height: 44, padding: "0 18px", background: "#0F23A8", border: "none", borderRadius: 8, font: "600 14px/1 'Instrument Sans',sans-serif", color: "#FFFFFF", cursor: "pointer" },
  inlineLink: { padding: 0, background: "none", border: "none", font: "600 13px/1.4 'Instrument Sans',sans-serif", color: "#0F23A8", cursor: "pointer" },
  secondary: { height: 44, padding: "0 16px", background: "#FFFFFF", border: "1px solid #CDD2DA", borderRadius: 8, font: "600 14px/1 'Instrument Sans',sans-serif", color: "#0F23A8", cursor: "pointer" },
} satisfies Record<string, CSSProperties>;
