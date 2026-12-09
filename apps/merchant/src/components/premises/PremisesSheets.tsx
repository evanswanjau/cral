import { useState } from "react";
import { Button, Sheet, useOnline } from "@cral/ui/v2";
import { useToast } from "../portal/Toast.js";
import { OutletFields, outletFormMissing, type OutletFormValue } from "../outlet/OutletFields.js";
import { ApiClientError } from "../../lib/api.js";
import { useDeleteOutlet, useUpdateOutlet, type Outlet } from "../../lib/outlets-api.js";
import { detailsLocked, lockWords, outletEditBody } from "../../lib/premises-view.js";
import "../vehicles/vehicles.css";

/**
 * The premises page's sheets on v2 (Phase 7 M6a): edit and remove. Same
 * calls and payloads as before; errors show in the sheet. Not from a
 * canvas file: v2 tokens.
 */

const errText = (err: unknown, fallback: string) => (err instanceof ApiClientError ? err.message : fallback);

export function toOutletForm(o: Outlet): OutletFormValue {
  return {
    kind: o.kind,
    name: o.name,
    address: o.address,
    county: o.county,
    phone: o.phone ?? "",
    opening_hours: o.opening_hours,
    service_types: o.service_types,
  };
}

export function EditPremisesSheet({ o, onClose, onRefresh }: { o: Outlet; onClose: () => void; onRefresh: () => void }): JSX.Element {
  const flash = useToast();
  const online = useOnline();
  const update = useUpdateOutlet(o.id);
  // Stays open while saving, so the toast or the error lands.
  const close = () => {
    if (!update.isPending) onClose();
  };
  const locked = detailsLocked(o.status);
  const [form, setForm] = useState<OutletFormValue>(() => toOutletForm(o));
  const [showErrors, setShowErrors] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function save() {
    if (outletFormMissing(form)) {
      setShowErrors(true);
      return;
    }
    setError(null);
    // Locked: only phone, hours and services go up (the API's 409 `outlet_locked` otherwise).
    update.mutate(outletEditBody(form, o.status), {
      onSuccess: () => {
        onClose();
        flash("Premises saved.", "#57D69E");
      },
      onError: (err) => {
        setError(errText(err, "Couldn't save. Try again."));
        // A lost response may have landed: read the premises again.
        onRefresh();
      },
    });
  }

  return (
    <Sheet
      open
      onClose={close}
      title={locked ? (o.kind === "parts" ? "Hours and phone" : "Hours, phone and services") : "Premises details"}
      description={lockWords(o.status) ?? undefined}
      footer={
        <div className="m-vh-sheet__foot">
          <Button variant="secondary" disabled={update.isPending} onClick={close}>
            Back
          </Button>
          <Button loading={update.isPending} disabled={!online} onClick={save}>
            Save
          </Button>
        </div>
      }
    >
      <div className="m-vh-sheet">
        <div role="alert">
          {error && <p className="m-vh__error">{error}</p>}
          {showErrors && outletFormMissing(form) && <p className="m-vh__error">Check the highlighted fields.</p>}
        </div>
        {/* The shared premises fields (v2 since M10a); a locked edit still sends only `outletEditBody`. */}
        <OutletFields value={form} onChange={setForm} showErrors={showErrors} detailsLocked={locked} />
        {/* The API clears the visit when the name, address or county changes. */}
        {!locked && o.visited && <p className="m-vh__muted">Changing the name, address or county means CRAL visits again.</p>}
      </div>
    </Sheet>
  );
}

export function RemovePremisesSheet({
  o,
  onClose,
  onRemoved,
  onRefresh,
}: {
  o: Outlet;
  onClose: () => void;
  onRemoved: () => void;
  onRefresh: () => void;
}): JSX.Element {
  const flash = useToast();
  const online = useOnline();
  const remove = useDeleteOutlet(o.id);
  const [error, setError] = useState<string | null>(null);
  // Stays open while removing, so the toast and the way back land.
  const close = () => {
    if (!remove.isPending) onClose();
  };
  return (
    <Sheet
      open
      onClose={close}
      title={`Remove ${o.name}?`}
      description="Its photos are deleted too."
      footer={
        <div className="m-vh-sheet__foot">
          <Button variant="secondary" disabled={remove.isPending} onClick={close} data-autofocus>
            Back
          </Button>
          <Button
            variant="danger"
            loading={remove.isPending}
            disabled={!online}
            onClick={() =>
              remove.mutate(undefined, {
                onSuccess: () => {
                  flash("Premises removed.", "#8C97A8");
                  onRemoved();
                },
                // The API says why (approved premises are a 409 with its own message).
                onError: (err) => {
                  setError(errText(err, "Couldn't remove them. Try again."));
                  // A lost response may have landed: read the premises again.
                  onRefresh();
                },
              })
            }
          >
            Remove premises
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
