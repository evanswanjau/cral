import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiClientError } from "../../lib/api.js";
import { useIsAuthenticated } from "../../lib/auth.js";
import { COUNTIES } from "../../lib/kenya.js";
import { clearSessionDraft, readSessionDraft, writeSessionDraft } from "../../lib/session-draft.js";
import {
  SERVICE_LABELS,
  SERVICE_TYPES,
  carName,
  createCar,
  createGarageRequest,
  listCars,
  type ServiceType,
} from "../../lib/garage-api.js";
import { Button, Select, useOnline } from "@cral/ui/v2";
import { CarFields, EMPTY_CAR, carDraftProblem, toCarInput, type CarDraft } from "./CarFields.js";
import { TextArea } from "./TextArea.js";
import "./garage.css";

/**
 * The garage request, in the garage hero (Phase 4 GS2). Public to fill
 * in, like the tow form: a signed-out visitor's request is kept in
 * `sessionStorage` through sign-in (`?next=/garage`) and sent the moment
 * they land back. A signed-in customer picks one of My cars or adds
 * another here; a new car is saved to My cars first.
 *
 * On v2 in Phase 7 C7a (same rules, same draft key). Not from a canvas
 * file.
 */

const DRAFT_KEY = "cral.garage-request";
const NEW_CAR = "new";

interface Draft {
  carId: string;
  car: CarDraft;
  service: ServiceType;
  county: string;
  description: string;
}

function plateKey(p: string): string {
  return p.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function GarageRequestForm(): JSX.Element {
  const isAuthenticated = useIsAuthenticated();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [kept] = useState(() => readSessionDraft<Draft>(DRAFT_KEY));
  const { data: cars } = useQuery({ queryKey: ["my-cars"], queryFn: listCars, enabled: isAuthenticated });
  const myCars = cars?.data ?? [];

  const [carId, setCarId] = useState(kept?.carId ?? NEW_CAR);
  const [car, setCar] = useState<CarDraft>(kept?.car ?? EMPTY_CAR);
  const [service, setService] = useState<ServiceType>(kept?.service ?? "service");
  const [county, setCounty] = useState(kept?.county ?? "");
  const [description, setDescription] = useState(kept?.description ?? "");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const resumed = useRef(false);
  const inFlight = useRef(false);
  const online = useOnline();

  // A signed-in customer with cars starts on their newest one.
  useEffect(() => {
    if (!kept && carId === NEW_CAR && myCars[0]) setCarId(myCars[0].id);
  }, [myCars.length]); // eslint-disable-line react-hooks/exhaustive-deps

  async function send(d: Draft) {
    if (inFlight.current) return;
    inFlight.current = true;
    setError(null);
    setSending(true);
    try {
      let id = d.carId;
      if (id === NEW_CAR) {
        try {
          id = (await createCar(toCarInput(d.car))).id;
        } catch (err) {
          // Already in My cars: use that one.
          if (!(err instanceof ApiClientError) || err.code !== "car_exists") throw err;
          const existing = (await listCars()).data.find((c) => plateKey(c.plate) === plateKey(d.car.plate));
          if (!existing) throw err;
          id = existing.id;
        }
        await queryClient.invalidateQueries({ queryKey: ["my-cars"] });
      }
      const created = await createGarageRequest({ car_id: id, service_type: d.service, county: d.county, description: d.description });
      clearSessionDraft(DRAFT_KEY);
      await queryClient.invalidateQueries({ queryKey: ["garage-requests"] });
      navigate(`/garage/requests/${created.id}`);
    } catch (err) {
      clearSessionDraft(DRAFT_KEY);
      setError(err instanceof ApiClientError ? err.message : "Couldn't send that. Try again.");
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  }

  // Back from sign-in with a kept request: send it, once.
  useEffect(() => {
    if (!isAuthenticated || !kept || resumed.current) return;
    resumed.current = true;
    void send(kept);
  }, [isAuthenticated]); // eslint-disable-line react-hooks/exhaustive-deps

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const usingNew = carId === NEW_CAR;
    const problem = usingNew ? carDraftProblem(car) : null;
    if (problem) return setError(problem);
    if (!county) return setError("Pick the county the car is in.");
    if (description.trim().length < 10) return setError("Say a little more about what the car needs.");
    const draft: Draft = { carId, car, service, county, description: description.trim() };
    if (!isAuthenticated) {
      writeSessionDraft(DRAFT_KEY, draft);
      navigate(`/sign-in?next=${encodeURIComponent("/garage")}`);
      return;
    }
    void send(draft);
  }

  const carOptions = [...myCars.map((c) => ({ value: c.id, label: `${carName(c)} · ${c.plate}` })), { value: NEW_CAR, label: "Another car" }];
  return (
    <form onSubmit={onSubmit} className="cral-gar-form" noValidate>
      <h2 className="cral-gar-form__h">Ask garages for a price</h2>
      {isAuthenticated && myCars.length > 0 && <Select label="Your car" value={carId} onChange={(e) => setCarId(e.target.value)} options={carOptions} />}
      {carId === NEW_CAR && <CarFields value={car} onChange={setCar} />}
      <div className="cral-gar-grid">
        <Select
          label="What it needs"
          value={service}
          onChange={(e) => setService(e.target.value as ServiceType)}
          options={SERVICE_TYPES.map((t) => ({ value: t, label: SERVICE_LABELS[t] }))}
        />
        <Select
          label="County"
          icon="pin"
          value={county}
          onChange={(e) => setCounty(e.target.value)}
          options={[{ value: "", label: "Select a county" }, ...COUNTIES.map((c) => ({ value: c, label: c }))]}
        />
      </div>
      <TextArea
        label="Describe the problem"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        rows={3}
        maxLength={2000}
        placeholder="Full service due, and a squeak from the front left when braking."
      />
      {error && (
        <p className="cral-acct__error" role="alert">
          {error}
        </p>
      )}
      <Button type="submit" size="lg" block loading={sending} disabled={sending || !online}>
        Ask garages for a price
      </Button>
      {!online && <p className="cral-gar-form__foot">You're offline. Send it once you're back.</p>}
      <p className="cral-gar-form__foot">Up to 5 garages CRAL has visited in your county get your request. Asking is free.</p>
    </form>
  );
}
