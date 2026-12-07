import { useState } from "react";
import { Button, Sheet } from "@cral/ui/v2";
import { useToast } from "../portal/Toast.js";
import { DriverFields, driverFormMissing, type DriverFormValue } from "../driver/DriverFields.js";
import { ApiClientError } from "../../lib/api.js";
import { useDeleteDriver, useUpdateDriver, type Driver } from "../../lib/drivers-api.js";
import { canEditIdentity, driverEditBody } from "../../lib/driver-view.js";
import "./drivers.css";
import "../vehicles/vehicles.css";

/**
 * The driver page's sheets on v2 (Phase 7 M4): edit and remove. Same
 * calls and rules as before M4. Not from a canvas file: v2 tokens.
 */

const errText = (err: unknown, fallback: string) => (err instanceof ApiClientError ? err.message : fallback);

function toForm(d: Driver): DriverFormValue {
  const kes = (m: { amount: number } | null) => (m ? String(Math.round(m.amount / 100)) : "");
  return {
    full_name: d.full_name,
    phone: d.phone.replace(/^\+254/, "0"),
    national_id: d.national_id,
    kra_pin: d.kra_pin,
    licence_number: d.licence_number,
    licence_expiry: d.licence_expiry,
    county: d.county,
    daily_rate: kes(d.rates.day),
    hourly_rate: kes(d.rates.hour),
    trip_rate: kes(d.rates.trip),
  };
}

export function EditDriverSheet({ d, onClose }: { d: Driver; onClose: () => void }): JSX.Element {
  const flash = useToast();
  const update = useUpdateDriver(d.id);
  const locked = !canEditIdentity(d.status);
  const [form, setForm] = useState<DriverFormValue>(() => toForm(d));
  const [showErrors, setShowErrors] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function save() {
    if (driverFormMissing(form)) {
      setShowErrors(true);
      return;
    }
    setError(null);
    // Once a reviewer has the identity details, only county and rates go up.
    update.mutate(driverEditBody(form, d.status), {
      onSuccess: () => {
        onClose();
        flash("Driver saved.", "#57D69E");
      },
      onError: (err) => setError(errText(err, "Couldn't save. Try again.")),
    });
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={locked ? "Rates and county" : "Driver details"}
      description={locked ? "A reviewer has their identity details, so those stay as submitted." : undefined}
      footer={
        <div className="m-vh-sheet__foot">
          <Button variant="secondary" onClick={onClose}>
            Back
          </Button>
          <Button loading={update.isPending} onClick={save}>
            Save
          </Button>
        </div>
      }
    >
      <div className="m-vh-sheet">
        <div role="alert">
          {error && <p className="m-vh__error">{error}</p>}
          {showErrors && driverFormMissing(form) && <p className="m-vh__error">Check the highlighted fields.</p>}
        </div>
        {/* The shared driver fields (v1 look) until the Onboarding PR moves the form primitives. */}
        <DriverFields value={form} onChange={setForm} showErrors={showErrors} identityLocked={locked} />
      </div>
    </Sheet>
  );
}

export function RemoveDriverSheet({ d, onClose, onRemoved }: { d: Driver; onClose: () => void; onRemoved: () => void }): JSX.Element {
  const flash = useToast();
  const remove = useDeleteDriver(d.id);
  const [error, setError] = useState<string | null>(null);
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Remove ${d.full_name}?`}
      description={
        d.is_account_holder
          ? "Your driver listing and licence go. Your account ID and KRA PIN stay. A driver with bookings can't be removed - pause them instead."
          : "Their documents are deleted too. A driver with bookings can't be removed - pause them instead."
      }
      footer={
        <div className="m-vh-sheet__foot">
          <Button variant="secondary" onClick={onClose} data-autofocus>
            Back
          </Button>
          <Button
            variant="danger"
            loading={remove.isPending}
            onClick={() =>
              remove.mutate(undefined, {
                onSuccess: () => {
                  flash("Driver removed.", "#8C97A8");
                  onRemoved();
                },
                // The API says why (a driver with bookings is a 409 with its own message).
                onError: (err) => setError(errText(err, "Couldn't remove them. Try again.")),
              })
            }
          >
            Remove driver
          </Button>
        </div>
      }
    >
      <div className="m-vh-sheet">
        <div role="alert">{error && <p className="m-vh__error">{error}</p>}</div>
        <p className="m-vh-sheet__note m-vh-sheet__note--warn">This can't be undone.</p>
      </div>
    </Sheet>
  );
}
