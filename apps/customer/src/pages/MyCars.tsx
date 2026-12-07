import { useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiClientError } from "../lib/api.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { carName, createCar, deleteCar, listCars, updateCar, type Car } from "../lib/garage-api.js";
import { CarFields, EMPTY_CAR, OTHER, carDraftProblem, toCarInput, type CarDraft } from "../components/garage/CarFields.js";
import { VEHICLE_MAKES_KEY, listVehicleMakes, type VehicleMake } from "../lib/parts-catalog-api.js";
import { Button, EmptyState, ErrorState, Icon, OfflineState, Skeleton, SlowBar, useOnline } from "@cral/ui/v2";
import { useSlow } from "../lib/use-slow.js";
import "../components/account/account.css";
import "../components/garage/garage.css";
import { useLaunch } from "../lib/launch.js";

/**
 * `/my-cars`: the customer's own cars (Phase 4 GS2). Every garage request
 * names one of these, and each car's service record (GS4) is at
 * `/my-cars/:id`. A car with requests on it stays (its history does too).
 *
 * On v2 in Phase 7 C7a. Never behind the launch switch (R2); the link
 * to ask garages shows only while garage is open. Not from a canvas file.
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
  const online = useOnline();
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: ["my-cars"], queryFn: listCars });
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [draft, setDraft] = useState<CarDraft>(EMPTY_CAR);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const cars = q.data?.data ?? [];
  const { data: makesData } = useQuery({ queryKey: VEHICLE_MAKES_KEY, queryFn: listVehicleMakes, staleTime: 60 * 60 * 1000 });
  const makes = makesData?.data ?? [];
  const loading = q.isPending && q.fetchStatus === "fetching";
  const slow = useSlow(loading);

  function open(id: string | "new", d: CarDraft) {
    setEditing(id);
    setRemoving(null);
    setDraft(d);
    setError(null);
  }

  async function run(fn: () => Promise<unknown>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await fn();
      setEditing(null);
      setRemoving(null);
      await queryClient.invalidateQueries({ queryKey: ["my-cars"] });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "That didn't save. Try again.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  function save() {
    const problem = carDraftProblem(draft);
    if (problem) return setError(problem);
    void run(() => (editing === "new" ? createCar(toCarInput(draft)) : updateCar(editing!, toCarInput(draft))));
  }

  const form = (
    <div className="cral-gar-form">
      <h2 className="cral-gar-form__h">{editing === "new" ? "Add a car" : "Edit this car"}</h2>
      <CarFields value={draft} onChange={setDraft} />
      {error && (
        <p className="cral-acct__error" role="alert">
          {error}
        </p>
      )}
      <div className="cral-row__actions">
        <Button loading={busy} disabled={busy || !online} onClick={save}>
          Save car
        </Button>
        <Button variant="ghost" disabled={busy} onClick={() => setEditing(null)}>
          Cancel
        </Button>
      </div>
    </div>
  );

  let body: ReactNode;
  if (cars.length === 0 && q.isPending && q.fetchStatus === "paused") {
    body = <OfflineState onRetry={() => void q.refetch()} />;
  } else if (cars.length === 0 && q.isError) {
    body = online ? <ErrorState onRetry={() => void q.refetch()} /> : <OfflineState onRetry={() => void q.refetch()} />;
  } else if (loading) {
    body = (
      <div className="cral-acct__list" aria-busy="true">
        <Skeleton h={96} r={12} />
        <Skeleton h={96} r={12} />
      </div>
    );
  } else {
    body = (
      <>
        {cars.length === 0 && editing !== "new" && <EmptyState title="No cars yet">Add the car you want work on or parts for.</EmptyState>}
        {cars.length > 0 && (
          <ul className="cral-acct__list">
            {cars.map((c) =>
              editing === c.id ? (
                <li key={c.id}>{form}</li>
              ) : (
                <li key={c.id} className="cral-row">
                  <div className="cral-row__top">
                    <div className="cral-row__main">
                      <h2 className="cral-row__title">{carName(c)}</h2>
                      <p className="cral-car__plate">
                        {c.plate}
                        {c.chassis_number ? ` · ${c.chassis_number}` : ""}
                      </p>
                    </div>
                  </div>
                  {c.needs_model && makes.length > 0 && (
                    <p className="cral-row__text">
                      Pick this car's model from our list so parts can be matched to it.{" "}
                      <button type="button" className="cral-textbtn" onClick={() => open(c.id, toDraft(c, makes))}>
                        Pick the model
                      </button>
                    </p>
                  )}
                  {removing === c.id ? (
                    <div className="cral-row__ask">
                      <p className="cral-row__strong">Remove {carName(c)} from My cars?</p>
                      <div className="cral-row__actions">
                        <Button variant="danger" loading={busy} disabled={busy || !online} onClick={() => void run(() => deleteCar(c.id))}>
                          Yes, remove it
                        </Button>
                        <Button variant="ghost" disabled={busy} onClick={() => setRemoving(null)}>
                          Keep it
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="cral-row__actions">
                      <Link to={`/my-cars/${c.id}`} className="cr-btn cr-btn--secondary cr-btn--sm">
                        <span className="cr-btn__face">
                          <span className="cr-btn__label">Service record</span>
                        </span>
                      </Link>
                      <Button variant="ghost" size="sm" onClick={() => open(c.id, toDraft(c, makes))}>
                        Edit
                      </Button>
                      <button type="button" className="cral-textbtn" onClick={() => setRemoving(c.id)}>
                        Remove
                      </button>
                    </div>
                  )}
                </li>
              ),
            )}
          </ul>
        )}
        {editing === "new" ? (
          form
        ) : (
          <div>
            <Button variant="secondary" icon="car" onClick={() => open("new", EMPTY_CAR)}>
              Add a car
            </Button>
          </div>
        )}
        {error && editing === null && (
          <p className="cral-acct__error" role="alert">
            {error}
          </p>
        )}
      </>
    );
  }

  return (
    <div className="cral-acct">
      <div>
        <h1 className="cr-title cral-acct__h">My cars</h1>
        <p className="cral-acct__lede">The cars you ask garages and parts dealers about. Your chassis number is shown only to the ones you ask.</p>
      </div>
      {slow && <SlowBar />}
      {body}
      {garageOpen && (
        <p className="cral-acct__lede">
          Need work done?{" "}
          <Link to="/garage" className="cral-row__link" style={{ display: "inline-flex" }}>
            Ask garages for a price <Icon name="arrow-right" size={16} />
          </Link>
        </p>
      )}
    </div>
  );
}
