import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button, Field, Icon, Select } from "@cral/ui/v2";
import { RateField } from "../components/form/RateField.js";
import {
  EMPTY_VEHICLE_DETAILS,
  truckDetailsMissing,
  truckPayload,
  classDetailsMissing,
  classPayload,
  VehicleDetailsFields,
  type VehicleDetailsValue,
} from "../components/vehicle/VehicleDetailsFields.js";
import { customerLegalUrl } from "../lib/customer-site.js";
import { COUNTIES } from "../lib/kenya.js";
import { useToast } from "../components/portal/Toast.js";
import { createVehicle } from "../lib/vehicles-api.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { useOffering } from "../lib/use-offering.js";
import "../components/form/form.css";
import "../components/vehicles/vehicles.css";

const COUNTY_OPTIONS = [{ value: "", label: "Select a county" }, ...COUNTIES.map((c) => ({ value: c, label: c }))];

/**
 * A standalone "add a vehicle to an already-submitted fleet" screen - the
 * design's own prototype punts this ("lives in the onboarding flow"), but
 * onboarding is a one-time wizard that's already been submitted by the
 * time a merchant reaches this screen, so it needs its own home. Reuses
 * onboarding's field primitives for the same look, but talks to the
 * vehicles module rather than the onboarding draft. The logbook fields
 * are the shared `VehicleDetailsFields` (also used by the edit modal on
 * VehicleDetail).
 *
 * Phase 7 M3a put the frame (back link, head, error, buttons) on v2;
 * M10a2 the fields and the v2 `RateField`. The onboarding "What you
 * earn" aside is gone from this page: the rate field shows the same
 * three shilling amounts (hirer pays, CRAL fee, you keep), never a
 * percentage. Not from a canvas or preview screen: v2 tokens.
 */
export function AddVehicle(): JSX.Element {
  const { fleet } = useOffering();
  usePageTitle(`Add a ${fleet.one}`);
  const navigate = useNavigate();
  const flash = useToast();
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [details, setDetails] = useState<VehicleDetailsValue>(EMPTY_VEHICLE_DETAILS);
  const [county, setCounty] = useState("");
  const [pickupAddress, setPickupAddress] = useState("");
  const [dailyRate, setDailyRate] = useState("");
  const [rateMode, setRateMode] = useState<"list" | "net">("list");

  const requiredFilled =
    details.make.trim() &&
    details.model.trim() &&
    details.year.trim() &&
    details.registration.trim() &&
    !truckDetailsMissing(details) &&
    !classDetailsMissing(details) &&
    county.trim() &&
    pickupAddress.trim() &&
    dailyRate.trim();

  async function handleSave() {
    if (!requiredFilled) {
      setShowErrors(true);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const created = await createVehicle({
        type: details.type,
        make: details.make.trim(),
        model: details.model.trim(),
        year: details.year.trim(),
        registration: details.registration.trim(),
        transmission: details.transmission,
        fuel: details.fuel,
        colour: details.colour.trim() || undefined,
        ...truckPayload(details),
        ...classPayload(details),
        county: county.trim(),
        pickup_address: pickupAddress.trim(),
        daily_rate: dailyRate.trim(),
        rate_mode: rateMode,
      });
      flash("Draft created. Add its documents and photos next.", "#6FC8F0");
      navigate(`/vehicles/${created.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Couldn't add that ${fleet.one}. Try again.`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="m-vh m-vh--add">
      <Link to="/vehicles" className="m-vh__back">
        <Icon name="chevron-left" size={18} /> All {fleet.many}
      </Link>
      <header>
        <h1 className="cr-title m-vh__h">Add a {fleet.one}</h1>
        <p className="m-vh__muted">Copy the make, model and registration straight from the logbook. Documents and photos come next.</p>
      </header>

      <div role="alert">{error && <p className="m-vh__error">{error}</p>}</div>

      <section className="m-vh-card">
        <div className="m-form">
          <VehicleDetailsFields value={details} onChange={setDetails} showErrors={showErrors} />
          <Select
            label="County"
            aria-required
            error={showErrors && !county.trim() ? "Required." : undefined}
            hint="Where this vehicle is based."
            value={county}
            onChange={(e) => setCounty(e.target.value)}
            options={COUNTY_OPTIONS}
          />
          <Field
            label="Pickup address"
            aria-required
            error={showErrors && !pickupAddress.trim() ? "Required." : undefined}
            hint="Road or estate, plus town - hirers see the area only."
            value={pickupAddress}
            onChange={(e) => setPickupAddress(e.target.value)}
            placeholder="Westlands, Nairobi"
          />
          <div className="m-form__full">
            <RateField
              grossValue={dailyRate}
              mode={rateMode}
              onChange={(g, m) => {
                setDailyRate(g);
                setRateMode(m);
              }}
              error={showErrors && !dailyRate.trim()}
            />
            {/* No fee rules on screen: the terms say how the fee works. */}
            <p className="m-vh__muted m-vh-add__terms">
              See the{" "}
              <a href={customerLegalUrl()} target="_blank" rel="noreferrer">
                merchant terms
              </a>{" "}
              for how CRAL's service fee works.
            </p>
          </div>
        </div>
      </section>

      <div className="m-vh__foot">
        <Button variant="secondary" onClick={() => navigate("/vehicles")}>
          Cancel
        </Button>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
          {showErrors && !requiredFilled && <span className="m-vh__error" style={{ padding: "8px 12px" }}>Check the highlighted fields.</span>}
          <Button loading={saving} onClick={() => void handleSave()}>
            Save {fleet.one}
          </Button>
        </div>
      </div>
    </div>
  );
}
