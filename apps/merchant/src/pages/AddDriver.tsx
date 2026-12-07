import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button, Icon } from "@cral/ui/v2";
import { Toggle } from "../components/onboarding/primitives.js";
import { O } from "../components/onboarding/styles.js";
import { useToast } from "../components/portal/Toast.js";
import { DriverFields, EMPTY_DRIVER, driverFormMissing, type DriverFormValue } from "../components/driver/DriverFields.js";
import { PhotoTile, useFilePreview } from "../components/driver/DriverPhoto.js";
import { createDriver, setDriverPhoto, useDriverList } from "../lib/drivers-api.js";
import { ApiClientError } from "../lib/api.js";
import { useProfile } from "../lib/settings-api.js";
import { usePageTitle } from "../lib/use-page-title.js";
import "../components/drivers/drivers.css";
import "../components/vehicles/vehicles.css";

/**
 * Add a driver (owner's call, 2026-10-18 - docs/plans/drivers.md). The
 * frame is on v2 (Phase 7 M4); the fields, "This is me" toggle and photo
 * tile stay the shared components (v1 look) until the Onboarding PR. No
 * canvas for drivers. "This is me" prefills from the account and reuses
 * the account's own ID and KRA PIN documents.
 */
export function AddDriver(): JSX.Element {
  usePageTitle("Add a driver");
  const navigate = useNavigate();
  const flash = useToast();
  const { data: profile } = useProfile();
  const { data: list } = useDriverList();
  const [value, setValue] = useState<DriverFormValue>(EMPTY_DRIVER);
  const [isMe, setIsMe] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The photo waits for the driver to exist, then goes up straight after.
  const [photo, setPhoto] = useState<File | null>(null);
  const photoPreview = useFilePreview(photo);

  const canBeMe = profile?.owner_type === "individual" && !list?.data.some((d) => d.is_account_holder);

  function toggleMe() {
    const next = !isMe;
    setIsMe(next);
    if (next && profile) {
      setValue({
        ...value,
        full_name: [profile.first_name, profile.middle_name, profile.surname].filter(Boolean).join(" "),
        phone: profile.phone ?? "",
        national_id: profile.national_id ?? "",
        kra_pin: profile.kra_pin ?? "",
      });
    }
  }

  async function save() {
    if (driverFormMissing(value)) {
      setShowErrors(true);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const created = await createDriver({ ...value, is_account_holder: isMe });
      let photoFailed = false;
      if (photo) await setDriverPhoto(created.id, photo).catch(() => (photoFailed = true));
      flash(
        photoFailed
          ? "Driver added, but the photo didn't upload. Add it again on their page."
          : "Driver added. Upload their documents next.",
        photoFailed ? "#FFB020" : "#6FC8F0",
      );
      navigate(`/drivers/${created.id}`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Couldn't add that driver. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="m-dr">
      <Link to="/drivers" className="m-vh__back">
        <Icon name="chevron-left" size={18} /> All drivers
      </Link>
      <header>
        <h1 className="cr-title m-vh__h">Add a driver</h1>
        <p className="m-vh__muted">Hirers can book this driver with one of your cars, or to drive their own. You need their driving licence, national ID and KRA PIN.</p>
      </header>
      <div role="alert">{error && <p className="m-vh__error">{error}</p>}</div>

      <section className="m-vh-card">
        {canBeMe && (
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 18, paddingBottom: 16, borderBottom: "1px solid #E4E7EC" }}>
            <Toggle on={isMe} onToggle={toggleMe} />
            <div>
              <div style={{ font: "600 14px/1.3 'Instrument Sans',sans-serif", color: "#0B0F1A" }}>This is me</div>
              <div style={O.helper}>Uses your account details, ID and KRA PIN. You only add your licence.</div>
            </div>
          </div>
        )}
        <DriverFields value={value} onChange={setValue} showErrors={showErrors} />
        <div style={{ marginTop: 20, paddingTop: 18, borderTop: "1px solid #E4E7EC", display: "flex", gap: 20, flexWrap: "wrap", alignItems: "flex-start" }}>
          <PhotoTile
            name={value.full_name}
            preview={photoPreview}
            hasPhoto={!!photo}
            busy={saving}
            height={220}
            onPick={setPhoto}
            onRemove={() => setPhoto(null)}
          />
          <div style={{ flex: "1 1 220px", minWidth: 0, maxWidth: 380 }}>
            <div style={{ font: "600 14px/1.3 'Instrument Sans',sans-serif", color: "#0B0F1A", marginBottom: 4 }}>Photo of the driver</div>
            <div style={O.helper}>
              Optional. Use a clear, recent photo of their face, like a passport photo. It shows on the driver's card on CRAL. JPEG, PNG or WebP, up to 10 MB.
            </div>
          </div>
        </div>
      </section>

      <div className="m-vh__foot">
        <Link to="/drivers" className="cr-btn cr-btn--ghost cr-btn--md">
          <span className="cr-btn__face">
            <span className="cr-btn__label">Cancel</span>
          </span>
        </Link>
        <Button loading={saving} onClick={() => void save()}>
          Save driver
        </Button>
      </div>
      {showErrors && driverFormMissing(value) && (
        <p className="m-vh__error" role="status">
          Check the highlighted fields.
        </p>
      )}
    </div>
  );
}
