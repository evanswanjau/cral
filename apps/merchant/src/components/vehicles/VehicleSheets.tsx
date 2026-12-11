import { useState } from "react";
import { Button, Chip, ChipRow, Field, Select, Sheet, formatKes } from "@cral/ui/v2";
import { useToast } from "../portal/Toast.js";
import { ApiClientError } from "../../lib/api.js";
import { COUNTIES } from "../../lib/kenya.js";
import { HIRING_UNIT_LABELS, isQuoteUnit, selectableUnitsFor, type HiringUnit } from "../../lib/hiring-units.js";
import {
  isPlaceholderRegistration,
  useDeleteVehicle,
  useMessageReviewer,
  useUpdatePriceAvailability,
  useUpdateVehicleDetails,
  type VehicleDetail,
} from "../../lib/vehicles-api.js";
import {
  tonnesFromKg,
  truckDetailsMissing,
  truckPayload,
  classDetailsMissing,
  classPayload,
  VehicleDetailsFields,
  type VehicleDetailsValue,
} from "../vehicle/VehicleDetailsFields.js";
import { rateSplit } from "../../lib/rate-view.js";
import "../form/form.css";
import "./vehicles.css";

/**
 * The vehicle page's sheets on v2 (Phase 7 M3b): price and availability,
 * logbook details, message the reviewer, delete. Same
 * calls and rules as before M3b; only the surface moved from the portal
 * modal to the v2 `Sheet`. Shilling amounts only, never a percentage.
 * M10a2: the logbook fields are v2, the fee comes from `rateSplit` (the
 * same `commissionOn` sum) and is called "CRAL's service fee".
 */

const errText = (err: unknown, fallback: string) => (err instanceof ApiClientError ? err.message : fallback);
const RED = "#FF8A8A";
const digits = (s: string) => s.replace(/\D/g, "");

interface Base {
  v: VehicleDetail;
  onClose: () => void;
}

function Foot({ onClose, children }: { onClose: () => void; children: JSX.Element }): JSX.Element {
  return (
    <div className="m-vh-sheet__foot">
      <Button variant="secondary" onClick={onClose}>
        Back
      </Button>
      {children}
    </div>
  );
}

function Toggle({ label, sub, on, onToggle }: { label: string; sub: string; on: boolean; onToggle: () => void }): JSX.Element {
  return (
    <label className="m-vh-sheet__toggle">
      <span>
        <span className="m-vh-sheet__toggle-title">{label}</span>
        <span className="m-vh-sheet__toggle-sub">{sub}</span>
      </span>
      <input type="checkbox" role="switch" checked={on} onChange={onToggle} />
    </label>
  );
}

// ---------------------------------------------------------------- price and availability

export function PriceSheet({ v, onClose }: Base): JSX.Element {
  const flash = useToast();
  const update = useUpdatePriceAvailability(v.id);
  const shillings = (m: { amount: number } | null) => (m ? String(Math.round(m.amount / 100)) : "");
  const [rate, setRate] = useState(shillings(v.daily_rate));
  const [minDays, setMinDays] = useState(String(v.minimum_hire_days));
  const [county, setCounty] = useState(v.county ?? "");
  const [loc, setLoc] = useState(v.pickup_address ?? "");
  const [driver, setDriver] = useState(v.chauffeured);
  // Per hour can't be chosen yet (no time picker in the booking flow); per km and per tonne are trucks only.
  const units = selectableUnitsFor(v.type);
  const [unit, setUnit] = useState<HiringUnit>(units.includes(v.hiring_unit) ? v.hiring_unit : "day");
  const [tripRate, setTripRate] = useState(shillings(v.trip_rate));
  const [kmRate, setKmRate] = useState(shillings(v.km_rate));
  const [tonneRate, setTonneRate] = useState(shillings(v.tonne_rate));
  const [minCharge, setMinCharge] = useState(shillings(v.minimum_charge));
  const [quoteFirst, setQuoteFirst] = useState(v.quote_required);
  const [error, setError] = useState<string | null>(null);

  const isTrip = unit === "trip";
  const quoteUnit = isQuoteUnit(unit);
  const typed = unit === "trip" ? tripRate : unit === "km" ? kmRate : unit === "tonne" ? tonneRate : rate;
  const rateNum = parseInt(digits(typed), 10) || 0;
  // Unchanged from before M3b: the shilling preview of what you keep. Never the percentage.
  const { fee: comm, net } = rateSplit(rateNum, "list");
  const days = Math.max(1, parseInt(minDays, 10) || 1);
  const per = `per ${unit}`;

  return (
    <Sheet
      open
      onClose={onClose}
      title="Price and availability"
      description="A live listing shows the change straight away. Bookings already confirmed keep their agreed rate."
      footer={
        <Foot onClose={onClose}>
          <Button
            loading={update.isPending}
            onClick={() => {
              setError(null);
              update.mutate(
                {
                  hiring_unit: unit,
                  ...(unit === "trip"
                    ? { trip_rate: String(rateNum) }
                    : unit === "km"
                      ? { km_rate: String(rateNum), minimum_charge: minCharge }
                      : unit === "tonne"
                        ? { tonne_rate: String(rateNum), minimum_charge: minCharge }
                        : { daily_rate: String(rateNum), minimum_hire_days: days }),
                  // km / tonne are always quoted; the switch only means something on day / trip.
                  quote_required: quoteUnit ? false : quoteFirst,
                  county,
                  pickup_address: loc,
                  chauffeured: driver,
                },
                {
                  onSuccess: () => {
                    onClose();
                    flash(`Saved. ${formatKes(rateNum * 100)} ${per}.`);
                  },
                  onError: (err) => setError(errText(err, "Couldn't save. Try again.")),
                },
              );
            }}
          >
            Save changes
          </Button>
        </Foot>
      }
    >
      <div className="m-vh-sheet">
        <div role="alert">{error && <p className="m-vh__error">{error}</p>}</div>
        <div>
          <ChipRow label="Price it">
            {units.map((u) => (
              <Chip key={u} selected={unit === u} onClick={() => setUnit(u)}>
                {HIRING_UNIT_LABELS[u]}
              </Chip>
            ))}
          </ChipRow>
          <p className="m-vh__muted" style={{ marginTop: 6 }}>
            {quoteUnit
              ? "Hirers see this rate as a guide. Every request comes to you with the route and load, and you send the price."
              : "Per trip suits trucks and transport: one flat price, whatever the dates."}
          </p>
        </div>

        {quoteUnit ? (
          <div className="m-vh-sheet__pair">
            <Field label={`Rate per ${unit} (KES)`} inputMode="numeric" value={unit === "km" ? kmRate : tonneRate} onChange={(e) => (unit === "km" ? setKmRate : setTonneRate)(digits(e.target.value))} />
            <Field label="Minimum charge (KES), optional" inputMode="numeric" value={minCharge} onChange={(e) => setMinCharge(digits(e.target.value))} />
          </div>
        ) : isTrip ? (
          <Field label="Trip rate (KES)" inputMode="numeric" value={tripRate} onChange={(e) => setTripRate(digits(e.target.value))} />
        ) : (
          <div className="m-vh-sheet__pair">
            <Field label="Daily rate (KES)" inputMode="numeric" value={rate} onChange={(e) => setRate(digits(e.target.value))} />
            <Field label="Minimum hire (days)" inputMode="numeric" value={minDays} onChange={(e) => setMinDays(digits(e.target.value))} />
          </div>
        )}
        <div className="m-vh-sheet__pair">
          <Select label="County" value={county} onChange={(e) => setCounty(e.target.value)} options={[{ value: "", label: "Select a county" }, ...COUNTIES.map((c) => ({ value: c, label: c }))]} />
          <Field label="Pickup address" value={loc} onChange={(e) => setLoc(e.target.value)} />
        </div>
        {!quoteUnit && (
          <Toggle
            label="Always quote me first"
            sub={quoteFirst ? "Hirers send a request and you reply with a price. They accept it to book." : "Hirers see this price and book it. Turn on to price each request yourself."}
            on={quoteFirst}
            onToggle={() => setQuoteFirst((q) => !q)}
          />
        )}
        <Toggle
          label="Chauffeured"
          sub={driver ? "Only your driver can drive this vehicle." : "The hirer drives this vehicle themselves. No driver is included."}
          on={driver}
          onToggle={() => setDriver((d) => !d)}
        />
        <dl className="m-vh-sheet__pay">
          <div>
            <dt>Hirer pays, {per}</dt>
            <dd className="cr-money">{rateNum ? formatKes(rateNum * 100) : "-"}</dd>
          </div>
          <div>
            <dt>CRAL's service fee</dt>
            <dd className="cr-money">{rateNum ? `- ${formatKes(comm * 100)}` : "-"}</dd>
          </div>
          <div className="m-vh-sheet__keep">
            <dt>You keep, {per}</dt>
            <dd className="cr-money">{rateNum ? formatKes(net * 100) : "-"}</dd>
          </div>
        </dl>
        <p className="m-vh__muted">
          {!rateNum
            ? `Type a ${isTrip ? "trip" : quoteUnit ? `per-${unit}` : "daily"} rate to see what you keep.`
            : quoteUnit
              ? "A guide only. You see what you keep on each quote before you send it."
              : isTrip
                ? `Each trip pays you ${formatKes(net * 100)}: ${formatKes(rateNum * 100)} less ${formatKes(comm * 100)} service fee.`
                : `A ${days}-day hire pays you ${formatKes(net * days * 100)}: ${formatKes(rateNum * days * 100)} less ${formatKes(comm * days * 100)} service fee.`}
        </p>
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------- logbook details

export function DetailsSheet({ v, onClose }: Base): JSX.Element {
  const flash = useToast();
  const update = useUpdateVehicleDetails(v.id);
  const [value, setValue] = useState<VehicleDetailsValue>({
    type: v.type as VehicleDetailsValue["type"],
    make: v.make,
    model: v.model,
    year: v.year,
    registration: isPlaceholderRegistration(v.registration) ? "" : v.registration,
    transmission: (v.transmission as VehicleDetailsValue["transmission"]) || "Automatic",
    fuel: (v.fuel as VehicleDetailsValue["fuel"]) || "Petrol",
    colour: v.colour ?? "",
    truck_type: (v.truck_type as VehicleDetailsValue["truck_type"]) ?? "",
    payload_t: tonnesFromKg(v.payload_kg),
    machine_type: (v.machine_type as VehicleDetailsValue["machine_type"]) ?? "",
    registration_kind: v.registration_kind === "serial" ? "serial" : "plate",
    seats: String(v.seats),
  });
  const [showErrors, setShowErrors] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const filled = value.make.trim() && value.model.trim() && value.year.trim() && value.registration.trim() && !truckDetailsMissing(value) && !classDetailsMissing(value);

  return (
    <Sheet
      open
      onClose={onClose}
      title="Logbook details"
      description="You can change these while the listing is a draft or back with you."
      footer={
        <Foot onClose={onClose}>
          <Button
            loading={update.isPending}
            onClick={() => {
              if (!filled) {
                setShowErrors(true);
                return;
              }
              setError(null);
              update.mutate(
                {
                  type: value.type,
                  make: value.make.trim(),
                  model: value.model.trim(),
                  year: value.year.trim(),
                  registration: value.registration.trim(),
                  transmission: value.transmission,
                  fuel: value.fuel,
                  ...(value.colour.trim() ? { colour: value.colour.trim() } : {}),
                  ...truckPayload(value),
                  ...classPayload(value),
                },
                {
                  onSuccess: () => {
                    onClose();
                    flash("Details updated.");
                  },
                  onError: (err) => setError(errText(err, "Couldn't save those details. Try again.")),
                },
              );
            }}
          >
            Save changes
          </Button>
        </Foot>
      }
    >
      <div className="m-vh-sheet">
        <div role="alert">{error && <p className="m-vh__error">{error}</p>}</div>
        <div className="m-form">
          <VehicleDetailsFields value={value} onChange={setValue} showErrors={showErrors} />
        </div>
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------- message the reviewer

export function MessageSheet({ v, onClose }: Base): JSX.Element {
  const flash = useToast();
  const send = useMessageReviewer(v.id);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <Sheet
      open
      onClose={onClose}
      title="Message the reviewer"
      description={`Goes to CRAL's review team with ${v.listing_ref ? `the reference ${v.listing_ref}` : "the listing reference"}.`}
      footer={
        <Foot onClose={onClose}>
          <Button
            loading={send.isPending}
            disabled={!msg.trim()}
            onClick={() =>
              send.mutate(msg.trim(), {
                onSuccess: () => {
                  onClose();
                  flash("Sent to CRAL's review team.", "#6FC8F0");
                },
                onError: (err) => setError(errText(err, "Couldn't send. Try again.")),
              })
            }
          >
            Send message
          </Button>
        </Foot>
      }
    >
      <div className="m-vh-sheet">
        <div role="alert">{error && <p className="m-vh__error">{error}</p>}</div>
        <label className="m-vh-sheet__text">
          Your message
          <textarea value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="The insurance is being renewed this week. The broker emails it by Friday." data-autofocus />
        </label>
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------- delete

export function DeleteSheet({ v, onClose, onDeleted }: Base & { onDeleted: () => void }): JSX.Element {
  const flash = useToast();
  const del = useDeleteVehicle(v.id);
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const normalize = (s: string) => s.trim().toUpperCase().replace(/\s+/g, "");
  const ok = normalize(confirm) === normalize(v.registration);
  return (
    <Sheet
      open
      onClose={onClose}
      title="Delete this listing?"
      description={`${v.make} ${v.model} - ${v.registration}`}
      footer={
        <Foot onClose={onClose}>
          <Button
            variant="danger"
            loading={del.isPending}
            disabled={!ok}
            onClick={() =>
              del.mutate(confirm, {
                onSuccess: () => {
                  flash(`${v.registration} deleted.`, RED);
                  onDeleted();
                },
                // A 4xx carries its own message (a wrong registration). A listing that has had bookings
                // fails as a 500: the bookings foreign key is RESTRICT and the API doesn't check first.
                onError: (err) =>
                  setError(
                    !(err instanceof ApiClientError)
                      ? "Couldn't delete it. Try again."
                      : err.status < 500
                        ? err.message
                        : "Couldn't delete it. A listing that has had bookings can't be deleted - take it down instead.",
                  ),
              })
            }
          >
            Delete for good
          </Button>
        </Foot>
      }
    >
      <div className="m-vh-sheet">
        <div role="alert">{error && <p className="m-vh__error">{error}</p>}</div>
        <p className="m-vh-sheet__note m-vh-sheet__note--warn">Its documents, photos and review history go with it. This can't be undone.</p>
        <Field label="Type the registration to confirm" value={confirm} placeholder={v.registration} onChange={(e) => setConfirm(e.target.value)} data-autofocus />
      </div>
    </Sheet>
  );
}
