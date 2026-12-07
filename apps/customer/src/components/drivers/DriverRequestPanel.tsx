import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { BookingRoad, Button, Chip, DateField, Field, formatKes, useOnline } from "@cral/ui/v2";
import { ApiClientError } from "../../lib/api.js";
import { useIsAuthenticated } from "../../lib/auth.js";
import { createBooking } from "../../lib/bookings-api.js";
import { DRIVER_ROAD } from "../../lib/booking-road.js";
import { UNIT_WORD, type DriverUnit, type PublicDriver } from "../../lib/drivers-api.js";
import { driverRequestBody, driverWindow, isTimed, windowProblem, type DriverChoice } from "../../lib/driver-params.js";
import { useDriverQuote } from "../../lib/hire-quote.js";
import { createKeyedAttempt, type KeyedAttempt } from "../../lib/keyed-attempt.js";
import { clearSessionDraft, readSessionDraft, writeSessionDraft } from "../../lib/session-draft.js";
import { PhoneVerify } from "../subsite/PhoneVerify.js";
import { HireSlip, canRequest, slipState } from "../booking/HireSlip.js";
import { offeredUnits } from "./DriverIntro.js";
import "../booking/booking.css";
import "./drivers.css";

/** What rides through sign-in: the rate and times live in the address. */
interface DriverDraft {
  car?: string;
  note?: string;
}

/**
 * The request on `/drivers/:id` (Phase 7 C4; it was `DriverBook`'s form):
 * the rate chips, the day or the times, the car they'll drive, a note, the
 * price slip from `GET /catalog/drivers/{id}/quote` and the booking road.
 * The rate and times are the page's (`choice`, in the address); the car
 * and note ride through sign-in in a session draft.
 *
 * "Send request" is one keyed attempt (`lib/keyed-attempt.ts`): a double
 * tap is one request, a lost response retries under the same key, a
 * changed form is a new key. The server runs every gate (a verified
 * phone, an ID on file, the driver free then); this panel shows its words.
 * Then the booking's page owns waiting and paying (C3).
 */
export function DriverRequestPanel({
  driver: d,
  choice,
  minDay,
  onChange,
}: {
  driver: PublicDriver;
  choice: DriverChoice;
  minDay: string;
  onChange: (patch: Partial<Record<keyof DriverChoice, string>>) => void;
}): JSX.Element {
  const navigate = useNavigate();
  const location = useLocation();
  const online = useOnline();
  const isAuthenticated = useIsAuthenticated();
  const draftKey = `cral.driver-request.${d.id}`;
  // An older draft also held the rate and dates; only these two are read.
  const [draft] = useState<DriverDraft | null>(() => readSessionDraft<DriverDraft>(draftKey));
  const [car, setCar] = useState(typeof draft?.car === "string" ? draft.car : "");
  const [note, setNote] = useState(typeof draft?.note === "string" ? draft.note : "");
  const [carError, setCarError] = useState<string | null>(null);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [phoneStep, setPhoneStep] = useState<null | "verify" | "add">(null);
  const [submitting, setSubmitting] = useState(false);

  const offered = offeredUnits(d);
  const unit = (choice.unit || offered[0]) as DriverUnit;
  const timed = isTimed(unit);
  const window = driverWindow({ ...choice, unit });
  const problem = windowProblem({ ...choice, unit });
  const here = `/drivers/${d.id}${location.search}`;

  const q = useDriverQuote(d, unit, window);
  const slip = slipState({ enabled: !!window, data: q.data, error: q.error, isPlaceholderData: q.isPlaceholderData, isFetching: q.isFetching });

  // The exact body "Send request" posts; a changed body is a new key.
  const body = useMemo(() => (window ? driverRequestBody(d.id, unit, window, car, note) : null), [d.id, unit, window?.pickup_at, window?.dropoff_at, car, note]); // eslint-disable-line react-hooks/exhaustive-deps
  const bodyNow = useRef(body);
  bodyNow.current = body;
  const attempt = useRef<KeyedAttempt<{ id: string }> | null>(null);
  attempt.current ??= createKeyedAttempt((k) => createBooking(bodyNow.current!, k));
  const sending = useRef(false);
  const bodyKey = JSON.stringify(body);
  useEffect(() => {
    // Not mid-send: a lost response must retry under the key it went out with.
    if (!sending.current) attempt.current?.reset();
  }, [bodyKey]);

  const carId = `drv-car-${d.id}`;
  const focusCar = () => document.getElementById(carId)?.focus();
  const saveDraft = () => writeSessionDraft(draftKey, { car, note } satisfies DriverDraft);
  const canSend = !!body && canRequest(slip) && online && !submitting;

  async function send() {
    if (!bodyNow.current) return;
    setError(null);
    setSubmitting(true);
    sending.current = true;
    try {
      const result = await attempt.current!.run();
      clearSessionDraft(draftKey);
      navigate(`/bookings/${result.id}`, { replace: true });
    } catch (e) {
      if (e instanceof ApiClientError && (e.code === "phone_required" || e.code === "phone_verification_required")) {
        setPhoneStep(e.code === "phone_required" ? "add" : "verify");
        return;
      }
      if (e instanceof ApiClientError && e.code === "hire_car_details_required") {
        setCarError(e.message);
        focusCar();
      }
      else if (e instanceof ApiClientError && e.status >= 400 && e.status < 500 && e.status !== 429) setError({ code: e.code ?? "", message: e.message });
      else setError({ code: "", message: "Couldn't send that. Try again." });
    } finally {
      sending.current = false;
      setSubmitting(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!car.trim()) {
      // Before sign-in, so nobody signs in only to be told this.
      setCarError("Tell the driver what car they'll be driving.");
      focusCar();
      return;
    }
    setCarError(null);
    if (!canSend) return;
    if (!isAuthenticated) {
      saveDraft();
      navigate(`/sign-in?next=${encodeURIComponent(here)}`);
      return;
    }
    void send();
  }

  return (
    <form className="cral-book" onSubmit={onSubmit} noValidate>
      <div>
        <h2 className="cral-book__h">
          <span className="cr-money">{formatKes(d.rates[unit]!.amount)}</span> <span className="cr-muted">/ {UNIT_WORD[unit]}</span>
        </h2>
      </div>

      {/* Locked while sending: a lost response retries this exact body under its key. */}
      <fieldset className="cral-drv-fields" disabled={submitting}>
      {offered.length > 1 && (
        <div className="cral-drv-units" role="group" aria-label="Rate">
          {offered.map((u) => (
            <Chip key={u} selected={unit === u} onClick={() => onChange({ unit: u })}>
              Per {UNIT_WORD[u]}
            </Chip>
          ))}
        </div>
      )}

      {timed ? (
        <div className="cral-drv-times">
          <DateField label="Date" value={choice.from} min={minDay} onChange={(e) => onChange({ from: e.target.value })} />
          <Field label="Start" type="time" step={1800} value={choice.start} onChange={(e) => e.target.value && onChange({ start: e.target.value })} />
          <Field
            label={unit === "trip" ? "Back by" : "Until"}
            type="time"
            step={1800}
            value={choice.end}
            onChange={(e) => e.target.value && onChange({ end: e.target.value })}
          />
        </div>
      ) : (
        <div className="cral-book__dates">
          <DateField
            label="First day"
            value={choice.from}
            min={minDay}
            onChange={(e) => {
              const v = e.target.value;
              onChange({ from: v, to: choice.to && v && choice.to < v ? v : choice.to });
            }}
          />
          <DateField label="Last day" value={choice.to} min={choice.from || minDay} onChange={(e) => onChange({ to: e.target.value })} />
        </div>
      )}

      <Field
        id={carId}
        label="The car they'll drive"
        value={car}
        maxLength={200}
        placeholder="White Toyota Fielder, KDA 123A"
        error={carError ?? undefined}
        onChange={(e) => {
          setCar(e.target.value);
          if (carError) setCarError(null);
        }}
      />
      <div>
        <label className="cral-bk__label" htmlFor={`drv-note-${d.id}`}>
          Where to, and anything else (optional)
        </label>
        <textarea
          id={`drv-note-${d.id}`}
          className="cral-bk__textarea"
          value={note}
          maxLength={1000}
          rows={3}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>

      </fieldset>

      {problem ? (
        <p className="cral-book__note cral-book__note--warn" role="alert">
          {problem}
        </p>
      ) : (
        <HireSlip state={slip} onRetry={() => void q.refetch()} />
      )}

      {error && (
        <p className="cral-book__note cral-book__note--warn" role="alert">
          {error.message}{" "}
          {error.code === "documents_required" && (
            <Link to={`/documents?next=${encodeURIComponent(here)}&needs=national_id`} onClick={saveDraft}>
              Add your ID
            </Link>
          )}
        </p>
      )}

      <BookingRoad label="Booking progress" stops={DRIVER_ROAD} current={0} vehicle="driver" />

      {phoneStep ? (
        <PhoneVerify
          startEditing={phoneStep === "add"}
          onVerified={() => {
            setPhoneStep(null);
            void send();
          }}
        />
      ) : (
        <Button type="submit" size="lg" block disabled={!canSend} loading={submitting}>
          {isAuthenticated ? "Send request" : "Sign in to send"}
        </Button>
      )}
      {!online && <p className="cral-drv-foot">You're offline. Send once you're back.</p>}
      <p className="cral-drv-foot">
        Free to send. {d.merchant_name} has 12 hours to say yes, then you pay by M-Pesa. Your insurance needs to cover another driver.
      </p>
    </form>
  );
}
