import { useEffect, useId, useRef, useState } from "react";
import { Button, Field, Select, Sheet } from "@cral/ui/v2";
import { PhotoUpload } from "../PhotoUpload.js";
import { RateField } from "../../form/RateField.js";
import { VehicleDetailsFields } from "../../vehicle/VehicleDetailsFields.js";
import { COUNTIES } from "../../../lib/kenya.js";
import { customerLegalUrl } from "../../../lib/customer-site.js";
import { FLEET_WORDS, type FleetKind } from "../../../lib/onboarding-offer.js";
import {
  deleteOutcome,
  detailsOf,
  detailsPatch,
  ensureVehicleId,
  errorWords,
  fleetLine,
  fleetRate,
  MIN_PHOTOS,
  photoCountWords,
  vehicleFormMissing,
} from "../../../lib/onboarding-view.js";
import { formWords } from "../vehicle-form-words.js";
import {
  createVehicleOnServer,
  deleteVehicleOnServer,
  emptyVehicle,
  updateVehicleOnServer,
  type DraftVehicle,
  type OnboardingDraft,
  type VehicleType,
} from "../../../lib/onboarding-draft.js";
import "../../form/form.css";
import "../onboarding.css";

const COUNTY_OPTIONS = [{ value: "", label: "Select a county" }, ...COUNTIES.map((c) => ({ value: c, label: c }))];

/**
 * Onboarding step 3 for vehicles, trucks and machines on v2 (Phase 7
 * M10c1): the fleet list and the vehicle form. Same calls as v1, all on
 * the assist allowlist: `POST /merchant/onboarding/vehicles` once the
 * required fields are in (so photos can attach), a debounced `PATCH
 * /merchant/onboarding/vehicles/:id` while typing and on Save, `DELETE
 * .../vehicles/:id` on Cancel of a new one and on Remove, and the photo
 * calls in `PhotoUpload`. The form's fields are the shared v2
 * `VehicleDetailsFields` (M10a2) through `detailsOf`/`detailsPatch`, so
 * the draft keys patched are v1's; the gate is `vehicleFormMissing`
 * (v1's `requiredFilled`, fixture-tested).
 *
 * Changes from v1: Remove asks first in a Sheet and waits for the
 * server; a failed Save shows an error (v1 swallowed it); Save, Remove
 * and the photo slots are off offline, Back and Cancel never are. The
 * "What you earn" aside is gone (as on Add a vehicle, M10a2): the rate
 * field shows the three shilling amounts, and its "nothing is charged
 * while the vehicle sits idle" lines are dropped. Not from a canvas or
 * preview screen: v2 tokens.
 */
export function Vehicles({
  draft,
  fleet,
  newVehicleType,
  assist = false,
  online,
  onChange,
  onBack,
  onContinue,
}: {
  draft: OnboardingDraft;
  /** What step 3 is about (lib/onboarding-offer.ts); sets the nouns. */
  fleet: FleetKind;
  /** Category a new vehicle form opens on, from "What do you offer?". */
  newVehicleType: VehicleType;
  /** An agent's assist session (a photo 404 is not "removed"). */
  assist?: boolean;
  online: boolean;
  onChange: (patch: Partial<OnboardingDraft>) => void;
  onBack: () => void;
  onContinue: () => void;
}): JSX.Element {
  const [removing, setRemoving] = useState<DraftVehicle | null>(null);

  if (draft.screen === "vehicle-form") {
    const saved = draft.vehicles.find((v) => v.id === draft.editingVehicleId);
    // Resume whatever was typed before the reload, as long as it belongs to
    // the vehicle being edited.
    const inProgress =
      draft.vehicleDraft && draft.vehicleDraft.id === draft.editingVehicleId ? draft.vehicleDraft : null;
    const base = { ...emptyVehicle(draft.editingVehicleId ?? ""), type: newVehicleType };
    // Spread over the empty vehicle so a draft saved before a field existed
    // (seats, machine type - PR H1) still opens with every field set.
    const editing: DraftVehicle = { ...base, ...(inProgress ?? saved ?? {}) };
    return (
      <VehicleForm
        key={editing.id}
        vehicle={editing}
        isNew={!draft.vehicles.some((v) => v.id === editing.id)}
        assist={assist}
        online={online}
        onDraftChange={(v) => onChange({ vehicleDraft: v })}
        onCancel={() => onChange({ screen: "fleet", editingVehicleId: null, vehicleDraft: null })}
        onSave={(v) => {
          const exists = draft.vehicles.some((x) => x.id === v.id);
          const vehicles = exists ? draft.vehicles.map((x) => (x.id === v.id ? v : x)) : [...draft.vehicles, v];
          onChange({ vehicles, screen: "fleet", editingVehicleId: null, vehicleDraft: null });
        }}
      />
    );
  }

  const words = FLEET_WORDS[fleet === "drivers" ? "vehicles" : fleet];
  const count = draft.vehicles.length;
  return (
    <div className="m-ob__step">
      <p className="m-ob__eyebrow">Step 3 of 5</p>
      <h1 className="m-ob__h1">Your {words.many}</h1>
      <p className="m-ob__lede">
        {count === 0
          ? `Add your first ${words.one}. You can add the rest now or come back to them later.`
          : "Add as many as you like now, or come back for the rest later. Papers for each one come in the next step."}
      </p>

      {count > 0 && (
        <section className="m-ob__card" aria-labelledby="m-ob-fleet-count">
          <h2 className="m-ob__card-title" id="m-ob-fleet-count">
            {count} {count === 1 ? words.one : words.many} added
          </h2>
          <ul className="m-ob-fleet">
            {draft.vehicles.map((v) => {
              const name = [v.make, v.model].filter(Boolean).join(" ") || `This ${formWords(v).noun}`;
              // Two of the same model are told apart by their registration.
              const named = [name, v.registration].filter(Boolean).join(" ");
              return (
                <li key={v.id} className="m-ob-fleet__row">
                  <div className="m-ob-fleet__main">
                    <span className="m-ob-fleet__name">
                      {name}
                      {v.registration && <span className="m-ob-fleet__reg"> - {v.registration}</span>}
                    </span>
                    <span className="m-ob-fleet__line">{fleetLine(v, formWords(v))}</span>
                    <span className="m-ob-fleet__line">{fleetRate(v)}</span>
                  </div>
                  <div className="m-ob-fleet__acts">
                    <Button
                      variant="secondary"
                      size="sm"
                      aria-label={`Edit ${named}`}
                      onClick={() => onChange({ screen: "vehicle-form", editingVehicleId: v.id })}
                    >
                      Edit
                    </Button>
                    <Button variant="ghost" size="sm" aria-label={`Remove ${named}`} onClick={() => setRemoving(v)}>
                      Remove
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <Button
        variant="secondary"
        className="m-ob__add"
        id="m-ob-fleet-add"
        onClick={() => onChange({ screen: "vehicle-form", editingVehicleId: `v_${Date.now()}` })}
      >
        {count === 0 ? `Add your first ${words.one}` : `Add another ${words.one}`}
      </Button>

      <div className="m-ob__actions">
        <Button variant="ghost" icon="chevron-left" onClick={onBack}>
          Back
        </Button>
        <Button
          size="lg"
          trailingIcon="arrow-right"
          disabled={count === 0}
          aria-describedby={count === 0 ? "m-ob-fleet-need" : undefined}
          onClick={onContinue}
        >
          Continue to documents
        </Button>
      </div>
      {count === 0 && (
        <p className="m-ob__hint" id="m-ob-fleet-need">
          Add at least one {words.one} to go on.
        </p>
      )}

      {removing && (
        <RemoveSheet
          vehicle={removing}
          online={online}
          onClose={() => setRemoving(null)}
          onRemoved={() => {
            onChange({ vehicles: draft.vehicles.filter((x) => x.id !== removing.id) });
            setRemoving(null);
            // The row's Remove button is gone: focus moves to the add button
            // (after the Sheet hands focus back to its opener).
            window.setTimeout(() => document.getElementById("m-ob-fleet-add")?.focus(), 0);
          }}
        />
      )}
    </div>
  );
}

/** Remove asks first, then waits for `DELETE /merchant/onboarding/vehicles/:id` (v1 removed at once and ignored a failure). */
function RemoveSheet({
  vehicle,
  online,
  onClose,
  onRemoved,
}: {
  vehicle: DraftVehicle;
  online: boolean;
  onClose: () => void;
  onRemoved: () => void;
}): JSX.Element {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = [vehicle.make, vehicle.model, vehicle.registration].filter(Boolean).join(" ") || `this ${formWords(vehicle).noun}`;

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await deleteVehicleOnServer(vehicle.id);
      onRemoved();
    } catch (err) {
      // A 404 means it is already gone on the server: take it off the list too.
      const out = deleteOutcome(err, "Couldn't remove it. Check your connection and try again.");
      if (out.gone) {
        onRemoved();
        return;
      }
      setError(out.error);
      setBusy(false);
    }
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={`Remove ${name}?`}
      description="It comes off this list. Its photos and papers are removed too. You can add it again later."
      footer={
        <div className="m-ob__sheet-foot">
          <Button variant="secondary" onClick={onClose} data-autofocus>
            Back
          </Button>
          <Button variant="danger" loading={busy} disabled={!online} onClick={() => void remove()}>
            Remove
          </Button>
        </div>
      }
    >
      <div role="alert">{error && <p className="m-ob__error">{error}</p>}</div>
      {!online && <p className="m-ob__hint m-ob__hint--flush">Removing needs a connection.</p>}
    </Sheet>
  );
}

function VehicleForm({
  vehicle,
  isNew,
  assist,
  online,
  onCancel,
  onSave,
  onDraftChange,
}: {
  vehicle: DraftVehicle;
  isNew: boolean;
  assist: boolean;
  online: boolean;
  onCancel: () => void;
  onSave: (v: DraftVehicle) => void;
  onDraftChange: (v: DraftVehicle) => void;
}): JSX.Element {
  const id = useId();
  const [v, setV] = useState<DraftVehicle>(vehicle);
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // The real server-side vehicle id, once one exists - needed before photos
  // can be uploaded (they need a real vehicle_id). Existing vehicles start
  // with one; a new vehicle gets one lazily, the first moment its required
  // fields are filled in, via the effect below.
  const [serverVehicleId, setServerVehicleId] = useState<string | null>(isNew ? null : vehicle.id);
  // The lazy create in flight, so Save awaits it instead of sending a second POST.
  const creatingRef = useRef<Promise<string> | null>(null);
  const updateTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Every keystroke is mirrored up to the draft so a reload resumes here.
  const patch = (p: Partial<DraftVehicle>) => {
    setSaveError(null);
    setV((prev) => {
      const next = { ...prev, ...p };
      onDraftChange(next);
      return next;
    });
  };

  const requiredFilled = !vehicleFormMissing(v);
  const photosOk = v.photos.length >= MIN_PHOTOS;
  const words = formWords(v);
  const photoHintId = `${id}-photos-hint`;
  const photoErrorId = `${id}-photos-error`;

  // Lazily create the vehicle on the server the first moment it's saveable
  // in principle - this is what lets PhotoUpload attach photos to a real
  // vehicle_id before the merchant presses Save.
  useEffect(() => {
    if (!isNew || serverVehicleId || creatingRef.current || !requiredFilled) return;
    const pending = createVehicleOnServer(v).then((created) => created.id);
    creatingRef.current = pending;
    pending
      .then((vid) => setServerVehicleId(vid))
      .catch(() => {
        // Stays null - the photo slots stay off and the next field edit
        // retries via this effect.
      })
      .finally(() => {
        if (creatingRef.current === pending) creatingRef.current = null;
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isNew, serverVehicleId, requiredFilled]);

  // Debounced sync of field edits once the vehicle exists server-side.
  useEffect(() => {
    if (!serverVehicleId) return;
    if (updateTimer.current) clearTimeout(updateTimer.current);
    updateTimer.current = setTimeout(() => {
      void updateVehicleOnServer(serverVehicleId, v).catch(() => {
        // Save sends the whole vehicle again.
      });
    }, 800);
    return () => {
      if (updateTimer.current) clearTimeout(updateTimer.current);
    };
  }, [v, serverVehicleId]);

  async function handleSave() {
    if (!requiredFilled || !photosOk) {
      setShowErrors(true);
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      // The id it has, else the lazy create in flight, else a new create (never two POSTs).
      const vid = await ensureVehicleId(serverVehicleId, creatingRef.current, () =>
        createVehicleOnServer(v).then((created) => created.id),
      );
      // Known before the PATCH: a failed PATCH then retries on the same vehicle.
      setServerVehicleId(vid);
      // The server's response is authoritative for docs/photos - they were
      // uploaded directly via PhotoUpload, not through this PATCH body.
      const saved = await updateVehicleOnServer(vid, v);
      onSave(saved);
    } catch (err) {
      setSaveError(errorWords(err, `Couldn't save this ${words.noun}. Check your connection and try again.`));
    } finally {
      setSaving(false);
    }
  }

  function handleCancel() {
    // Nothing has been committed to the draft's vehicle list yet - a
    // vehicle created during this session by the lazy-create effect above
    // is an orphan the merchant explicitly walked away from.
    if (isNew && serverVehicleId) void deleteVehicleOnServer(serverVehicleId).catch(() => {});
    onCancel();
  }

  const many = words.noun === "vehicle" ? "vehicles" : `${words.noun}s`;
  const failed = showErrors && (!requiredFilled || !photosOk);

  return (
    <div className="m-ob__step">
      <Button variant="ghost" size="sm" icon="chevron-left" className="m-ob__back" onClick={handleCancel}>
        All {many}
      </Button>
      <h1 className="m-ob__h1">{isNew ? `Add a ${words.noun}` : `Edit ${vehicle.registration || words.noun}`}</h1>
      <p className="m-ob__lede">{words.lede}</p>

      <section className="m-ob__card" aria-label="Details">
        <div className="m-form">
          <VehicleDetailsFields
            value={detailsOf(v)}
            onChange={(d) => patch(detailsPatch(d))}
            showErrors={showErrors}
            quietErrors
            placeholders={{ make: words.makePlaceholder, model: words.modelPlaceholder }}
          />
          <Select
            label="County"
            aria-required
            error={showErrors && !v.county.trim() ? "Required." : undefined}
            quietError
            hint="Where this vehicle is based."
            value={v.county}
            onChange={(e) => patch({ county: e.target.value })}
            options={COUNTY_OPTIONS}
          />
          <Field
            label="Pickup address"
            aria-required
            error={showErrors && !v.pickupAddress.trim() ? "Required." : undefined}
            quietError
            hint="Road or estate, plus town - hirers see the area only."
            value={v.pickupAddress}
            onChange={(e) => patch({ pickupAddress: e.target.value })}
            placeholder="Westlands, Nairobi"
          />
          <Select
            label={words.crewLabel}
            hint={words.crewHelper}
            value={v.chauffeured ? "chauffeured" : "self_drive"}
            onChange={(e) => patch({ chauffeured: e.target.value === "chauffeured" })}
            options={[
              { value: "chauffeured", label: words.withCrew },
              { value: "self_drive", label: words.withoutCrew },
            ]}
          />
          <div className="m-form__full">
            <RateField
              grossValue={v.dailyRate}
              mode={v.rateMode}
              onChange={(g, m) => patch({ dailyRate: g, rateMode: m })}
              error={showErrors && !v.dailyRate.trim()}
              quietError
            />
            {/* No fee rules on screen: the terms say how the fee works (as Add a vehicle). */}
            <p className="m-ob__hint">
              See the{" "}
              <a href={customerLegalUrl()} target="_blank" rel="noreferrer">
                merchant terms
              </a>{" "}
              for how CRAL&apos;s service fee works.
            </p>
          </div>
        </div>
      </section>

      <section className="m-ob__card m-ob__card--stack" aria-labelledby={`${id}-photos`}>
        <div className="m-ob__card-head">
          <h2 className="m-ob__card-title" id={`${id}-photos`}>
            Photos
          </h2>
          <span className={`m-ob__count${photosOk ? " is-ok" : ""}`}>{photoCountWords(v.photos.length)}</span>
        </div>
        <p className="m-ob__hint m-ob__hint--flush" id={photoHintId}>
          {words.photoHint}
        </p>
        <PhotoUpload
          photos={v.photos}
          onChange={(photos) => patch({ photos })}
          vehicleId={serverVehicleId}
          assist={assist}
          online={online}
          captions={words.captions}
          describedBy={showErrors && !photosOk ? `${photoHintId} ${photoErrorId}` : photoHintId}
        />
        {showErrors && !photosOk && (
          <p className="m-ob__field-error" id={photoErrorId}>
            Add at least three photos before saving.
          </p>
        )}
        <p className="m-ob__hint m-ob__hint--flush">{words.photoTips}</p>
      </section>

      <div role="alert">
        {failed ? (
          <p className="m-ob__error">Check the highlighted fields.</p>
        ) : saveError ? (
          <p className="m-ob__error">{saveError}</p>
        ) : null}
      </div>
      {!online && <p className="m-ob__hint">Saving a {words.noun} needs a connection.</p>}

      <div className="m-ob__actions">
        <Button variant="secondary" onClick={handleCancel}>
          Cancel
        </Button>
        <Button loading={saving} disabled={!online} onClick={() => void handleSave()}>
          Save {words.noun}
        </Button>
      </div>
    </div>
  );
}
