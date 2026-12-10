import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { useNavigate, useParams, useSearchParams, Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  BookingRoad,
  Button,
  DateField,
  EmptyState,
  ErrorState,
  Field,
  Icon,
  OfflineState,
  Select,
  Skeleton,
  SlowBar,
  useOnline,
} from "@cral/ui/v2";
import { usePageTitle } from "../lib/use-page-title.js";
import { useSlow } from "../lib/use-slow.js";
import { getCatalogVehicle, photoSrc } from "../lib/catalog-api.js";
import { listingBase, vehicleNoun } from "../lib/vehicle-categories.js";
import { createBooking, listMyBookings } from "../lib/bookings-api.js";
import { driversForCar, rateLine } from "../lib/drivers-api.js";
import { register as registerAccount, login, getMe } from "../lib/auth-api.js";
import { uploadRenterDocument, type RenterDocKind } from "../lib/documents-api.js";
import { useIsAuthenticated, setSession, deviceId, TERMS_VERSION } from "../lib/auth.js";
import { ApiClientError } from "../lib/api.js";
import { PhoneVerify } from "../components/subsite/PhoneVerify.js";
import { PapersBeforeRequest, documentsLink, papersNeeded } from "../components/hire/RenterPapers.js";
import { routeFromParams } from "../lib/truck-route.js";
import { earliestPickupDay, earliestReturnDay, formatHireDate, hireInstants } from "../lib/hire-dates.js";
import { detailState } from "../lib/listing-detail.js";
import { useHireQuote } from "../lib/hire-quote.js";
import { isDay, quoteDates } from "../lib/booking-params.js";
import { createKeyedAttempt, type KeyedAttempt } from "../lib/keyed-attempt.js";
import { HIRE_ROAD, QUOTE_ROAD } from "../lib/booking-road.js";
import { HireSlip, canRequest, slipState } from "../components/booking/HireSlip.js";
import {
  TruckRouteFields,
  truckRequestFields,
  truckRouteProblem,
  type TruckRouteDraft,
} from "../components/site/TruckRouteFields.js";
import "../components/booking/booking.css";

/**
 * `/cars/:id/book`, `/trucks/:id/request`, `/machinery/:id/book` - the
 * pre-booking half of a hire, on v2 since Phase 7 C3 (the approved
 * preview's components: the booking road at "Asked", the live price slip
 * priced by the API, v2 fields).
 *
 * **This page ends the moment a booking exists.** Everything after the
 * request - waiting on the owner, paying, the confirmed hire - lives at
 * `/bookings/:bookingId`, because that has a URL a renter can reload,
 * bookmark, and arrive at from a notification (2026-09-19). Arriving here
 * for a car you already have a live booking on is a resume, not a new
 * request, so it redirects instead of letting you build a duplicate.
 *
 * Stages: `account` (signed-out first-timers only) -> `verify` (prove the
 * phone) -> `review` -> redirect to the trip. Nothing is charged here, and
 * nothing on the trip page either until the owner accepts (2026-09-21).
 *
 * "Send request" is one keyed attempt (`lib/keyed-attempt.ts`): a double
 * tap is one request, and a retry after a lost response replays the same
 * key, which the API answers with the booking it already made - never a
 * second one.
 */

/** The renter's typed-but-unsent note, kept across a reload. */
function draftKey(vehicleId: string, from: string, to: string): string {
  return `cral:booking-draft:${vehicleId}:${from}:${to}`;
}

function readDraft(key: string): string {
  try {
    return sessionStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function writeDraft(key: string, value: string): void {
  try {
    if (value) sessionStorage.setItem(key, value);
    else sessionStorage.removeItem(key);
  } catch {
    // A private window with storage blocked still books fine - the draft
    // is a convenience, never a requirement.
  }
}

/** One of the identity documents, picked before the account exists. */
function DocPicker({
  title,
  hint,
  file,
  onChange,
}: {
  title: string;
  hint: string;
  file: File | null;
  onChange: (e: ChangeEvent<HTMLInputElement>) => void;
}): JSX.Element {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className={`cral-bk__doc${file ? " is-set" : ""}`} onClick={() => input.current?.click()}>
        <Icon name={file ? "check" : "camera"} size={20} />
        <span style={{ minWidth: 0 }}>
          <span style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {file ? file.name : title}
          </span>
          <span className="cr-muted" style={{ display: "block", fontWeight: 400, fontSize: 13 }}>
            {file ? "Tap to choose another" : hint}
          </span>
        </span>
      </button>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp,application/pdf"
        onChange={onChange}
        style={{ display: "none" }}
      />
    </>
  );
}

export function Booking(): JSX.Element {
  const { id } = useParams<{ id: string }>();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const online = useOnline();
  // A mangled day in the address counts as none: the page sends the
  // renter back to the listing rather than handing it to a date function.
  const rawFrom = params.get("from") ?? "";
  const rawTo = params.get("to") ?? "";
  const from = isDay(rawFrom) ? rawFrom : "";
  const to = from && isDay(rawTo) && rawTo >= from ? rawTo : "";

  const isAuthenticated = useIsAuthenticated();
  const [stage, setStage] = useState<"account" | "verify" | "review">(isAuthenticated ? "review" : "account");

  const key = draftKey(id ?? "", from, to);
  const [note, setNote] = useState(() => readDraft(key));
  // Truck listings only (PR T2): where from, where to, and what - filled
  // in from the query `/trucks/:id` sends (UI2a, lib/truck-route.ts).
  const [route, setRoute] = useState<TruckRouteDraft>(() => routeFromParams(params));
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // Every paper this hire needs is collected here, so the request gate
  // (`documents_required`) never bounces them to `/documents` at the last
  // step (2026-09-21): the ID always, the licence only for self-drive (H5).
  const [docFiles, setDocFiles] = useState<Record<RenterDocKind, File | null>>({
    national_id: null,
    driving_licence: null,
  });
  // The licence's own expiry, typed rather than read off the photo.
  const [licenceExpiry, setLicenceExpiry] = useState("");
  const licenceExpired = licenceExpiry !== "" && licenceExpiry < new Date().toISOString().slice(0, 10);

  // The dates are editable here, in place: sending someone back to the
  // listing threw away the account, papers and note they had filled in.
  const [editingDates, setEditingDates] = useState(false);
  const [draftFrom, setDraftFrom] = useState(from);
  const [draftTo, setDraftTo] = useState(to);

  const [accountExists, setAccountExists] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);

  const carQ = useQuery({
    queryKey: ["catalog", "vehicle", id],
    queryFn: () => getCatalogVehicle(id!),
    enabled: !!id,
  });
  const car = carQ.data;
  const screen = detailState({ hasData: !!car, isPending: carQ.isPending, fetchStatus: carQ.fetchStatus, error: carQ.error, online });
  const slow = useSlow(screen === "loading");

  // Already holding this car for these dates? Then this is a resume.
  const { data: mine } = useQuery({
    queryKey: ["bookings", "mine", "upcoming"],
    queryFn: () => listMyBookings({ filter: "upcoming", limit: 50 }),
    enabled: isAuthenticated && !!id,
    retry: false,
  });

  // The car's own merchant's drivers, offered as an add-on (owner's call,
  // 2026-10-18). `?driver=` preselects one.
  const driversQ = useQuery({
    queryKey: ["catalog", "vehicle-drivers", id],
    queryFn: () => driversForCar(id!),
    enabled: !!id && !!car && !car.chauffeured,
    retry: false,
  });
  const carDrivers = driversQ.data;
  const driverId = params.get("driver") ?? "";
  const setDriverId = (next: string) => {
    const p = new URLSearchParams(params);
    if (next) p.set("driver", next);
    else p.delete("driver");
    setParams(p, { replace: true });
  };

  // The price: the API's own quote for exactly what would be sent.
  const asked = car ? quoteDates(car, from, to) : { from: "", to: "", belowMinimum: false };
  // A chauffeured car takes no added driver, so none is priced either.
  const pricedDriverId = car?.chauffeured ? "" : driverId;
  const quote = useHireQuote(car, asked.from, asked.to, pricedDriverId);
  const slip = slipState({
    enabled: !!car && !car.quoted && !!asked.from,
    data: quote.data,
    error: quote.error,
    isPlaceholderData: quote.isPlaceholderData,
    isFetching: quote.isFetching,
  });

  usePageTitle(car ? `Book ${car.make} ${car.model}` : "Book");

  useEffect(() => writeDraft(key, note), [key, note]);

  // A truck is requested at `/trucks/:id/request`, machinery at
  // `/machinery/:id/book`, a car at `/cars/:id/book`; the wrong one
  // forwards, query kept. No dates: back to the listing's page.
  const base = `${car ? listingBase(car.category) : "/cars"}/${id}`;
  const own = car?.category === "truck" ? `${base}/request` : `${base}/book`;
  useEffect(() => {
    if (!id || screen === "loading") return;
    if (!from || !to) navigate(base, { replace: true });
    else if (car && !window.location.pathname.startsWith(own)) navigate(`${own}?${params}`, { replace: true });
  }, [screen, from, to, id, car, base, own, params, navigate]);

  useEffect(() => {
    if (!mine || !id) return;
    const existing = mine.data.find((b) => b.vehicle?.id === id && (b.status === "requested" || b.status === "confirmed"));
    if (existing) navigate(`/bookings/${existing.id}`, { replace: true });
  }, [mine, id, navigate]);

  // A signed-in renter skips the account step, but still needs a proven phone.
  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    void getMe()
      .then((me) => {
        if (!cancelled) setStage(me.phone && me.phone_verified ? "review" : "verify");
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated]);

  const isTruck = car?.category === "truck";
  const driver = carDrivers?.data.find((d) => d.id === driverId) ?? null;
  // A `?driver=` that isn't offered (an old link, a chauffeured car, a list
  // that failed to load) is dropped once that is known, so Send never
  // waits on it for good.
  const driversKnown = !!car && (car.chauffeured || driversQ.isFetched || driversQ.isError);
  useEffect(() => {
    if (driverId && driversKnown && !driver) setDriverId("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [driverId, driversKnown, driver]);
  // The exact body "Send request" posts. A changed body is a new attempt
  // (a new key): one key for two bodies is `idempotency_conflict`.
  const body = useMemo(
    () =>
      car && from && to
        ? {
            vehicle_id: car.id,
            ...(driver ? { driver_id: driver.id } : {}),
            ...hireInstants(from, to),
            ...(note ? { note_from_hirer: note } : {}),
            ...(isTruck ? truckRequestFields(route) : {}),
          }
        : null,
    [car, driver, from, to, note, isTruck, route],
  );
  const bodyNow = useRef(body);
  bodyNow.current = body;
  const attempt = useRef<KeyedAttempt<{ id: string }> | null>(null);
  attempt.current ??= createKeyedAttempt((k) => createBooking(bodyNow.current!, k));
  const bodyKey = JSON.stringify(body);
  // Not while a send is in flight: a lost response must retry under the
  // key it went out with. The form is locked while sending anyway.
  const sending = useRef(false);
  useEffect(() => {
    if (!sending.current) attempt.current?.reset();
  }, [bodyKey]);

  if (screen !== "ready" || !car || !from || !to) {
    const retry = () => void carQ.refetch();
    return (
      <div className="cral-bk" aria-busy={screen === "loading" || undefined}>
        {screen === "loading" || screen === "ready" ? (
          <>
            {slow && <SlowBar />}
            <Skeleton h={70} r={12} />
            <div className="cral-bk__grid">
              <Skeleton h={320} r={16} />
              <Skeleton h={220} r={16} />
            </div>
          </>
        ) : screen === "offline" ? (
          <OfflineState onRetry={retry} />
        ) : screen === "not-found" ? (
          <EmptyState
            title="That listing isn't available"
            action={
              <Link to="/hire" className="cr-btn cr-btn--secondary cr-btn--md">
                <span className="cr-btn__face">
                  <span className="cr-btn__label">See what's on hire</span>
                </span>
              </Link>
            }
          />
        ) : (
          <ErrorState onRetry={retry} />
        )}
      </div>
    );
  }

  const name = `${car.make} ${car.model} ${car.year}`;
  const noun = vehicleNoun(car.category);
  // A licence only when the renter drives (H5, owner's decision 3).
  const needs = papersNeeded({ chauffeured: car.chauffeured, withDriver: !!driver });
  const needsLicence = needs.includes("driving_licence");
  const belowMinimum = asked.belowMinimum;
  const routeProblem = isTruck ? truckRouteProblem(route, car.payload_kg) : null;
  const here = `${own}?${params}`;
  // The driver priced on the slip must be the one sent: wait for the list.
  const driverSettled = !pricedDriverId || !!driver;
  const canSend = !belowMinimum && !routeProblem && driverSettled && (car.quoted || canRequest(slip));

  const failWith = (e: unknown) => {
    if (e instanceof ApiClientError) setError({ code: e.code, message: e.message });
    else setError({ code: "unknown", message: "Couldn't send that. Check your connection and try again." });
  };

  const onDocChange = (kind: RenterDocKind) => (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) setDocFiles((prev) => ({ ...prev, [kind]: file }));
  };

  const createAccount = async () => {
    setError(null);
    setAccountExists(false);
    if (!fullName || !phone || !email || !password) {
      setError({ code: "account_required", message: "Fill in your name, phone, email and password." });
      return;
    }
    if (password.length < 10) {
      setError({ code: "account_required", message: "Use at least 10 characters for your password." });
      return;
    }
    // Asked for here: the API blocks a request until they are on file.
    if (!docFiles.national_id || (needsLicence && !docFiles.driving_licence)) {
      setError({ code: "account_required", message: needsLicence ? "Add a photo of your ID and your licence." : "Add a photo of your ID." });
      return;
    }
    if (needsLicence && !licenceExpiry) {
      setError({ code: "account_required", message: "Enter your licence's expiry date." });
      return;
    }
    if (needsLicence && licenceExpired) {
      setError({ code: "account_required", message: "That licence has expired. Use one that's still in date." });
      return;
    }

    setSubmitting(true);
    try {
      try {
        await registerAccount({
          email,
          password,
          role: "customer",
          full_name: fullName,
          phone,
          accepted_terms_version: TERMS_VERSION,
        });
      } catch (e) {
        if (e instanceof ApiClientError && e.code === "account_exists") {
          setAccountExists(true);
          // The server says which field collided.
          setError({
            code: "account_exists",
            message: e.field === "phone" ? "That phone number is already on a CRAL account." : "That email already has a CRAL account.",
          });
          return;
        }
        throw e;
      }
      setSession(await login(email, password, deviceId()));
      for (const kind of needs) {
        const file = docFiles[kind];
        if (!file) continue;
        try {
          await uploadRenterDocument(kind, file, kind === "driving_licence" ? licenceExpiry : undefined);
        } catch {
          // Non-fatal: the review step's documents_required path still
          // offers /documents, and either can be added there.
        }
      }
      // PhoneVerify sends the first code itself as it mounts. Only from the
      // account step: a slow paper upload must not bring the code step back
      // for someone who has already confirmed their phone meanwhile.
      setStage((s) => (s === "account" ? "verify" : s));
    } catch (e) {
      failWith(e);
    } finally {
      setSubmitting(false);
    }
  };

  const openDateEditor = () => {
    setDraftFrom(from);
    setDraftTo(to);
    setEditingDates(true);
  };

  /** The dates live in the address, so saving is a query-string change. */
  const saveDates = () => {
    if (!draftFrom || !draftTo) return;
    const p = new URLSearchParams(params);
    p.set("from", draftFrom);
    p.set("to", draftTo);
    setParams(p, { replace: true });
    setEditingDates(false);
  };

  const submitRequest = async () => {
    if (!canSend || !body) return;
    setError(null);
    setSubmitting(true);
    sending.current = true;
    try {
      const result = await attempt.current!.run();
      writeDraft(key, "");
      // The booking now owns the URL: waiting and paying happen there.
      navigate(`/bookings/${result.id}`, { replace: true });
    } catch (e) {
      if (e instanceof ApiClientError && e.code === "phone_verification_required") {
        setStage("verify");
        return;
      }
      failWith(e);
    } finally {
      sending.current = false;
      setSubmitting(false);
    }
  };

  const minHire = car.hiring_unit === "day" ? car.minimum_hire_days : 1;

  // What is being hired and its price, at every stage: first on a phone,
  // alongside on a wide screen.
  const aside = (
    <aside className="cral-bk__card cral-bk__aside" aria-label="Your hire">
      <div className="cral-bk__car">
        {car.photo_urls[0] ? (
          <img src={photoSrc(car.photo_urls[0])} alt={name} />
        ) : (
          <div className="cr-muted" style={{ aspectRatio: "16 / 10", display: "grid", placeItems: "center", borderRadius: 12, background: "var(--cr-n100)" }}>
            No photo yet
          </div>
        )}
        <p className="cral-bk__car-name">{name}</p>
        {car.county && <p className="cral-book__note">{car.county}</p>}
        <p className="cral-book__note">
          {formatHireDate(from)} to {formatHireDate(to)}
        </p>
        {driver && <p className="cral-book__note">With {driver.display_name}</p>}
      </div>
      {!car.quoted && !belowMinimum && slip.kind !== "refused" && (
        <HireSlip state={slip} onRetry={() => void quote.refetch()} footnote={<>Pay by M-Pesa once the owner says yes.</>} />
      )}
    </aside>
  );

  return (
    <div className="cral-bk">
      {/* The road starts once there is something to send ("Asked"). */}
      {stage === "review" && (
        <BookingRoad label="Booking progress" stops={car.quoted ? QUOTE_ROAD : HIRE_ROAD} current={0} vehicle={isTruck ? "truck" : car.category === "machinery" ? "machinery" : "car"} />
      )}

      <div className="cral-bk__grid">
        {aside}

        <div className="cral-bk__card cral-bk__main">
          {/* ---- account: first-time hirers only ---- */}
          {stage === "account" && (
            <>
              <h1 className="cr-title cral-bk__h">Set up your account</h1>
              <p className="cral-bk__lede">
                Once, and you're ready to hire.{" "}
                <Link to={`/sign-in?next=${encodeURIComponent(here)}`}>Sign in instead</Link>
              </p>
              <Field label="Full name, as on your ID" autoComplete="name" value={fullName} onChange={(e) => setFullName(e.target.value)} />
              <div className="cral-bk__row">
                <Field label="Phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="0722 000 000" value={phone} onChange={(e) => setPhone(e.target.value)} />
                <Field label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
              <Field
                label="Password"
                type="password"
                autoComplete="new-password"
                hint="At least 10 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />

              <div>
                <span className="cral-bk__label">{needsLicence ? "Your ID and licence" : "Your ID"}</span>
                <div style={{ display: "grid", gap: 10 }}>
                  <DocPicker title="Add a photo of your national ID" hint="The clearer side is fine" file={docFiles.national_id} onChange={onDocChange("national_id")} />
                  {needsLicence && (
                    <>
                      <DocPicker title="Add a photo of your driving licence" hint="The whole card, expiry readable" file={docFiles.driving_licence} onChange={onDocChange("driving_licence")} />
                      <DateField
                        label="Licence expiry date"
                        min={new Date().toISOString().slice(0, 10)}
                        value={licenceExpiry}
                        onChange={(e) => setLicenceExpiry(e.target.value)}
                        error={licenceExpired ? `That licence expired on ${formatHireDate(licenceExpiry)}.` : undefined}
                      />
                    </>
                  )}
                </div>
              </div>

              {error && (
                <p className="cral-bk__alert" role="alert">
                  {error.message}
                  {accountExists && (
                    <>
                      {" "}
                      <Link to={`/sign-in?next=${encodeURIComponent(here)}`}>Sign in instead</Link>
                    </>
                  )}
                </p>
              )}

              <Button size="lg" block loading={submitting} disabled={!online} onClick={() => void createAccount()}>
                Create account and continue
              </Button>
              <p className="cral-bk__small">
                Creating an account accepts our <Link to="/legal">terms and privacy policy</Link>.
              </p>
            </>
          )}

          {/* ---- verify the phone (components/subsite/PhoneVerify.tsx) ---- */}
          {stage === "verify" && <PhoneVerify headingLevel="h1" onVerified={() => setStage("review")} />}

          {/* ---- review and send ---- */}
          {stage === "review" && (
            <>
              <h1 className="cr-title cral-bk__h">Check and send</h1>
              <p className="cral-bk__lede">{car.owner.display_name} gets your request and answers here.</p>

              {editingDates ? (
                <div style={{ display: "grid", gap: 10 }}>
                  <div className="cral-bk__row">
                    <DateField
                      label="Pickup"
                      value={draftFrom}
                      min={earliestPickupDay()}
                      onChange={(e) => {
                        setDraftFrom(e.target.value);
                        const soonest = earliestReturnDay(e.target.value, minHire);
                        if (draftTo && soonest && draftTo < soonest) setDraftTo(soonest);
                      }}
                    />
                    <DateField
                      label="Return"
                      value={draftTo}
                      min={earliestReturnDay(draftFrom, minHire) || earliestPickupDay()}
                      onChange={(e) => setDraftTo(e.target.value)}
                    />
                  </div>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <Button onClick={saveDates} disabled={!draftFrom || !draftTo}>
                      Use these dates
                    </Button>
                    <Button variant="ghost" onClick={() => setEditingDates(false)}>
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="cral-book__retry">
                  <p className="cral-book__note">
                    <Icon name="calendar" size={16} /> {formatHireDate(from)} to {formatHireDate(to)}
                  </p>
                  <Button variant="ghost" size="sm" onClick={openDateEditor}>
                    Change dates
                  </Button>
                </div>
              )}

              {belowMinimum ? (
                <p className="cral-bk__alert" role="alert">
                  This {noun} is hired for {car.minimum_hire_days} days at a time. Change the dates above.
                </p>
              ) : car.quoted ? (
                <p className="cral-book__note">{car.owner.display_name} sends a price after seeing your request.</p>
              ) : slip.kind === "refused" ? (
                <p className="cral-bk__alert" role="alert">
                  {slip.message}
                </p>
              ) : null}

              {carDrivers && carDrivers.data.length > 0 && (
                <Select
                  disabled={submitting}
                  label="Add a driver"
                  icon="driver"
                  value={driverId}
                  onChange={(e) => setDriverId(e.target.value)}
                  hint={carDrivers.source === "other_owners" ? "From other owners, paid separately." : undefined}
                  options={[
                    { value: "", label: "No driver" },
                    ...carDrivers.data.map((d) => ({ value: d.id, label: `${d.display_name} · ${rateLine(d)}` })),
                  ]}
                />
              )}

              {isTruck && <TruckRouteFields value={route} onChange={setRoute} payloadKg={car.payload_kg} />}

              <div>
                <label className="cral-bk__label" htmlFor="cral-bk-note">
                  Anything {car.owner.display_name} should know
                </label>
                <textarea
                  disabled={submitting}
                  id="cral-bk-note"
                  className="cral-bk__textarea"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={1000}
                  rows={3}
                  placeholder={isTruck ? "Need hands to load? Say so here." : "Driving to Naivasha on Saturday, back Sunday."}
                />
              </div>

              <PapersBeforeRequest needs={needs} here={here} />

              {error && (
                <p className="cral-bk__alert" role="alert">
                  {error.message}
                  {error.code === "documents_required" && (
                    <>
                      {" "}
                      <Link to={documentsLink(here, needs)}>Add them now</Link>
                    </>
                  )}
                  {error.code === "dates_unavailable" && (
                    <>
                      {" "}
                      <Link to="/bookings">See your bookings</Link>
                    </>
                  )}
                </p>
              )}
              {routeProblem && <p className="cral-book__note">{routeProblem}</p>}
              {!online && <p className="cral-book__note">You're offline. Send once you're back.</p>}

              <Button size="lg" block loading={submitting} disabled={!canSend || !online} onClick={() => void submitRequest()}>
                {car.quoted ? "Ask for a price" : "Send request"}
              </Button>
              <p className="cral-bk__small">Nothing is charged until {car.quoted ? "you accept a price" : "the owner says yes"}.</p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
