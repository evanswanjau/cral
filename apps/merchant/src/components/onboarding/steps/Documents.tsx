import { useId, useRef, useState } from "react";
import { Button, Field, Icon } from "@cral/ui/v2";
import { formatFileSize } from "../../../lib/format.js";
import { FLEET_WORDS, type FleetKind } from "../../../lib/onboarding-offer.js";
import {
  attachedWords,
  docDeleteOutcome,
  NOT_THIS_SESSION,
  stillOnDraft,
  todayUtc,
  type DraftPatch,
  docGroups,
  errorWords,
  expiryError,
  OWNER_DOC_KEY,
  submitBlockers,
  VEHICLE_DOC_KEY,
  type DocGroup,
  type DocSlot,
  type OwnerDocKind,
  type VehicleDocKind,
} from "../../../lib/onboarding-view.js";
import {
  deleteDocument,
  loadDraftFromServer,
  updateVehicleOnServer,
  uploadOwnerDocument,
  uploadVehicleDocument,
  type DraftDocument,
  type OnboardingDraft,
} from "../../../lib/onboarding-draft.js";
import "../onboarding.css";

export const MAX_DOC_BYTES = 10 * 1024 * 1024;
const ACCEPTED_DOC_TYPES = ["application/pdf", "image/jpeg", "image/png"];
const ACCEPTED_DOC_LABEL = "PDF, JPG or PNG";

/**
 * Onboarding step 4 on v2 (Phase 7 M10c2): the company's papers (a
 * company only), yours, then each vehicle's, in `docGroups` order. Same
 * calls as v1, all on the assist allowlist: each file uploads at once
 * through `POST /merchant/onboarding/documents` (an owner kind, or a
 * vehicle kind with its `vehicle_id`; a second file replaces the first
 * server-side), Remove is `DELETE /merchant/onboarding/documents/:id`, and
 * the insurance expiry is `PATCH /merchant/onboarding/vehicles/:id`.
 * Every draft change after an await goes through the page's updater form
 * (`DraftPatch`), so two uploads finishing together both stay. Dates are
 * UTC calendar days, as the API's.
 *
 * Changes from v1: Remove waits for the server (v1 dropped the file at
 * once and ignored a failed delete); a 404 counts as removed, except
 * under an agent's assist, where it may be a file the agent didn't add:
 * the draft is reloaded and the row goes only if the file is gone
 * (`docDeleteOutcome`, `stillOnDraft`). A failed upload or expiry save shows the API's
 * words for an explained 4xx, else a friendly line (v1 ignored the
 * expiry save). Continue checks the papers with the submit's own rules
 * (`submitBlockers`, step 4) and lists what is missing in one alert.
 * Attach, Replace, Remove and the date are off offline with a reason;
 * Back and Continue never. Not from a canvas or preview screen: v2
 * tokens.
 */
export function Documents({
  draft,
  fleet,
  assist,
  online,
  onChange,
  onBack,
  onContinue,
}: {
  draft: OnboardingDraft;
  /** "drivers", "premises" and "sales" ask for the owner's papers only: the rest come in the portal after submitting. */
  fleet: FleetKind;
  assist: boolean;
  online: boolean;
  onChange: (patch: DraftPatch) => void;
  onBack: () => void;
  onContinue: () => void;
}): JSX.Element {
  const [showErrors, setShowErrors] = useState(false);
  const summaryRef = useRef<HTMLDivElement>(null);
  const company = draft.ownerType === "company";
  const groups = docGroups(draft);
  const missing = submitBlockers(draft).filter((b) => b.step === 4);

  // Updater form: these run after an upload or delete resolves, so they read the latest draft.
  function setOwnerDoc(kind: OwnerDocKind, doc: DraftDocument | null) {
    onChange((d) => ({ ownerDocs: { ...d.ownerDocs, [OWNER_DOC_KEY[kind]]: doc } }));
  }
  function setVehicleDoc(vehicleId: string, kind: VehicleDocKind, doc: DraftDocument | null) {
    onChange((d) => ({
      vehicles: d.vehicles.map((x) => (x.id === vehicleId ? { ...x, docs: { ...x.docs, [VEHICLE_DOC_KEY[kind]]: doc } } : x)),
    }));
  }

  function handleContinue() {
    if (missing.length > 0) {
      setShowErrors(true);
      window.setTimeout(() => summaryRef.current?.focus(), 0);
      return;
    }
    onContinue();
  }

  const lede =
    fleet === "premises"
      ? company
        ? "Company papers, then the contact person's ID. Your premises come after you submit."
        : "Your own papers. Your premises come after you submit."
      : fleet === "sales"
        ? company
          ? "Company papers, then the contact person's ID. Each car's logbook comes with its listing, after you submit."
          : "Your own papers. Each car's logbook comes with its listing, after you submit."
        : fleet === "drivers"
          ? company
            ? "Company papers, then the contact person's ID. Each driver's papers come when you add them, after you submit."
            : "Your own papers. Each driver's papers come when you add them, after you submit."
          : company
            ? `Company papers, then the contact person's ID, then the papers for each ${FLEET_WORDS[fleet].one}.`
            : `Your own papers first, then the papers for each ${FLEET_WORDS[fleet].one}.`;

  return (
    <div className="m-ob__step">
      <p className="m-ob__eyebrow">Step 4 of 5</p>
      <h1 className="m-ob__h1">Documents</h1>
      <p className="m-ob__lede">
        {lede} Photos are fine if every corner is readable, expiry dates included. {ACCEPTED_DOC_LABEL}, up to 10 MB each.
      </p>

      {groups.map((g) => (
        <DocCard
          key={g.id}
          group={g}
          assist={assist}
          online={online}
          showErrors={showErrors}
          onDoc={(slot, doc) =>
            g.vehicle ? setVehicleDoc(g.vehicle.id, slot.kind as VehicleDocKind, doc) : setOwnerDoc(slot.kind as OwnerDocKind, doc)
          }
          onExpiry={(val) => {
            const vid = g.vehicle?.id;
            if (vid) onChange((d) => ({ vehicles: d.vehicles.map((x) => (x.id === vid ? { ...x, insuranceExpiry: val } : x)) }));
          }}
        />
      ))}

      {!online && <p className="m-ob__hint">Attaching or removing a file needs a connection.</p>}

      {showErrors && missing.length > 0 && (
        <div className="m-ob__error" role="alert" tabIndex={-1} ref={summaryRef}>
          Check these before you go on:
          <ul>
            {missing.map((b) => (
              <li key={b.key}>{b.words}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="m-ob__actions">
        <Button variant="ghost" icon="chevron-left" onClick={onBack}>
          Back
        </Button>
        <Button size="lg" trailingIcon="arrow-right" onClick={handleContinue}>
          Continue to review
        </Button>
      </div>
    </div>
  );
}

/** One group of papers: its title, how many are attached, a row per paper, and the insurance date for a vehicle. */
function DocCard({
  group,
  assist,
  online,
  showErrors,
  onDoc,
  onExpiry,
}: {
  group: DocGroup;
  assist: boolean;
  online: boolean;
  showErrors: boolean;
  onDoc: (slot: DocSlot, doc: DraftDocument | null) => void;
  onExpiry: (value: string) => void;
}): JSX.Element {
  const id = useId();
  const v = group.vehicle;
  return (
    <section className="m-ob__card m-ob__card--stack" aria-labelledby={`${id}-title`}>
      <div className="m-ob__card-head">
        <div>
          <h2 className="m-ob__card-title" id={`${id}-title`}>
            {group.title}
          </h2>
          <p className="m-ob__hint m-ob__hint--flush">{group.sub}</p>
        </div>
        <span className={`m-ob__count${group.complete ? " is-ok" : ""}`}>{attachedWords(group.slots)}</span>
      </div>
      <ul className="m-ob-docs">
        {group.slots.map((slot) => (
          <DocRow
            key={slot.kind}
            slot={slot}
            vehicleId={v?.id}
            whose={v ? ` for ${v.registration || group.title}` : ""}
            assist={assist}
            online={online}
            onChange={(doc) => onDoc(slot, doc)}
          />
        ))}
      </ul>
      {v && v.docs.comprehensiveInsurance && (
        <ExpiryField vehicleId={v.id} value={v.insuranceExpiry} online={online} showErrors={showErrors} onChange={onExpiry} />
      )}
    </section>
  );
}

/**
 * The insurance expiry. Every change is saved on the vehicle at once
 * (`PATCH .../vehicles/:id`, as v1); a refused date (422
 * `expiry_in_past`) shows the API's words. `min` stops the picker before
 * today but not a typed date, so `expiryError` catches that too.
 */
function ExpiryField({
  vehicleId,
  value,
  online,
  showErrors,
  onChange,
}: {
  vehicleId: string;
  value: string;
  online: boolean;
  showErrors: boolean;
  onChange: (value: string) => void;
}): JSX.Element {
  const [saveError, setSaveError] = useState<string | null>(null);
  // Only the latest PATCH may show its error: an older one resolving late is ignored.
  const seq = useRef(0);
  const today = todayUtc();
  const shown = value.slice(0, 10);
  // An empty date is only flagged after Continue; a past one at once.
  const ruleError = expiryError(shown, true, today);
  const error = saveError ?? (shown || showErrors ? ruleError : null);

  function change(next: string) {
    const n = ++seq.current;
    setSaveError(null);
    onChange(next);
    void updateVehicleOnServer(vehicleId, { insuranceExpiry: next }).catch((err: unknown) => {
      if (n === seq.current) setSaveError(errorWords(err, "Couldn't save the date. Check your connection and try again."));
    });
  }

  return (
    <div className="m-ob-docs__expiry">
      <Field
        type="date"
        label="Insurance expiry date"
        aria-required
        min={today}
        value={shown}
        disabled={!online}
        error={error ?? undefined}
        quietError
        hint="We flag the listing before the cover runs out."
        onChange={(e) => change(e.target.value)}
      />
    </div>
  );
}

/** One paper: attached or not, Attach or Replace, Remove. Remove waits for the server. */
function DocRow({
  slot,
  vehicleId,
  whose,
  assist,
  online,
  onChange,
}: {
  slot: DocSlot;
  /** Present for a vehicle's paper, absent for the owner's. */
  vehicleId: string | undefined;
  /** " for KDL 442N": two vehicles' Logbook buttons are told apart. */
  whose: string;
  assist: boolean;
  online: boolean;
  onChange: (doc: DraftDocument | null) => void;
}): JSX.Element {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"upload" | "remove" | null>(null);
  const doc = slot.doc;
  const off = !online || busy !== null;

  async function handleFile(file: File) {
    if (!ACCEPTED_DOC_TYPES.includes(file.type)) {
      setError(`${file.name} is not a supported file type. Use ${ACCEPTED_DOC_LABEL}.`);
      return;
    }
    if (file.size > MAX_DOC_BYTES) {
      setError(`${file.name} is ${formatFileSize(file.size)}. The limit is 10 MB.`);
      return;
    }
    setError(null);
    setBusy("upload");
    try {
      const uploaded = vehicleId
        ? await uploadVehicleDocument(vehicleId, slot.kind as VehicleDocKind, file)
        : await uploadOwnerDocument(slot.kind as OwnerDocKind, file);
      onChange(uploaded);
    } catch (err) {
      setError(errorWords(err, `Couldn't upload ${file.name}. Check your connection and try again.`));
    } finally {
      setBusy(null);
    }
  }

  async function handleRemove() {
    if (!doc) return;
    setError(null);
    setBusy("remove");
    try {
      await deleteDocument(doc.documentId);
      onChange(null);
    } catch (err) {
      const out = docDeleteOutcome(err, assist, "Couldn't remove the file. Check your connection and try again.");
      if (out.kind === "gone") onChange(null);
      else if (out.kind === "error") setError(out.error);
      else {
        // Under assist a 404 may be the owner's file, still there: ask the server.
        const cant = `${NOT_THIS_SESSION} Attach a new one to replace it.`;
        try {
          const fresh = await loadDraftFromServer();
          if (stillOnDraft(fresh, doc.documentId)) setError(cant);
          else onChange(null);
        } catch {
          setError(cant);
        }
      }
    } finally {
      setBusy(null);
    }
  }

  return (
    <li
      className={`m-ob-doc${dragOver ? " is-drag" : ""}${doc ? " is-done" : ""}`}
      onDragOver={(e) => {
        // Always claimed, so the browser never opens a dropped file; off, it shows no drop.
        e.preventDefault();
        if (off) {
          e.dataTransfer.dropEffect = "none";
          return;
        }
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        if (off) return;
        const file = e.dataTransfer.files?.[0];
        if (file) void handleFile(file);
      }}
    >
      <input
        ref={inputRef}
        type="file"
        hidden
        tabIndex={-1}
        accept={ACCEPTED_DOC_TYPES.join(",")}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleFile(file);
          e.target.value = "";
        }}
      />
      <span className="m-ob-doc__icon" aria-hidden="true">
        <Icon name={doc ? "check" : "doc"} size={18} />
      </span>
      <div className="m-ob-doc__main">
        <span className="m-ob-doc__title" id={`${id}-title`}>
          {slot.title}
        </span>
        <span className="m-ob-doc__body" id={`${id}-body`}>
          {doc ? (
            <>
              <span className="m-ob-doc__file" title={doc.name}>
                {doc.name}
              </span>
              , {formatFileSize(doc.size)}
            </>
          ) : (
            slot.body
          )}
        </span>
        {error && (
          <p className="m-ob__field-error" role="alert">
            {error}
          </p>
        )}
      </div>
      <div className="m-ob-doc__acts">
        <Button
          variant={doc ? "secondary" : "primary"}
          size="sm"
          loading={busy === "upload"}
          disabled={off}
          aria-label={`${doc ? "Replace" : "Attach"} ${slot.title}${whose}`}
          aria-describedby={`${id}-body`}
          onClick={() => inputRef.current?.click()}
        >
          {doc ? "Replace" : "Attach"}
        </Button>
        {doc && (
          <Button
            variant="ghost"
            size="sm"
            loading={busy === "remove"}
            disabled={off}
            aria-label={`Remove ${slot.title}${whose}`}
            onClick={() => void handleRemove()}
          >
            Remove
          </Button>
        )}
      </div>
    </li>
  );
}
