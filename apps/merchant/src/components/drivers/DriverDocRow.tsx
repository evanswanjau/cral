import { useRef, useState } from "react";
import { Button, StatusBadge } from "@cral/ui/v2";
import { DRIVER_DOC_LABELS, type Driver, type DriverDocKind } from "../../lib/drivers-api.js";
import { canEditIdentity, canUploadDriverDoc, driverDocLine, todayIso } from "../../lib/driver-view.js";
import { docStatus } from "../../lib/vehicle-view.js";
import "../vehicles/vehicles.css";

/**
 * One driver document on v2 (Phase 7 M4), props only. The account
 * holder's ID and KRA PIN come from the account documents and have no
 * upload here. Not from a canvas file: v2 tokens.
 */
export function DriverDocRow({
  kind,
  driver,
  uploading,
  onUpload,
}: {
  kind: DriverDocKind;
  driver: Pick<Driver, "documents" | "status" | "is_account_holder" | "licence_expiry">;
  uploading: boolean;
  /** The licence carries an expiry date (the API patches `licence_expiry` from it). */
  onUpload: (file: File, expiresAt?: string) => void;
}): JSX.Element {
  const inputRef = useRef<HTMLInputElement>(null);
  const slot = driver.documents[kind];
  const state = slot?.review_state ?? "missing";
  const canUpload = canUploadDriverDoc(kind, slot, driver);
  const isLicence = kind === "driving_licence";
  const today = todayIso();
  const [expiry, setExpiry] = useState(driver.licence_expiry >= today ? driver.licence_expiry : "");
  // The date is asked only while the details are editable. On a live driver a new date would put an
  // expired licence back in the catalog before a reviewer sees the copy, so the stored date goes, as before.
  const askDate = isLicence && canUpload && canEditIdentity(driver.status);
  const expiryMissing = askDate && !expiry;
  return (
    <div className="m-vh-doc">
      <div className="m-vh-doc__main">
        <span className="m-vh-doc__title">{DRIVER_DOC_LABELS[kind]}</span>
        <span className={`m-vh-doc__sub${state === "rejected" ? " is-bad" : state === "expiring" ? " is-warn" : ""}`}>
          {driverDocLine(kind, slot, driver.is_account_holder)}
        </span>
        {askDate && (
          <label className="m-vh-doc__expiry">
            <span>Expiry date on this licence</span>
            <input type="date" value={expiry} min={today} onChange={(e) => setExpiry(e.target.value)} />
            {expiryMissing && <span className="is-warn">Pick the expiry date first, then upload.</span>}
          </label>
        )}
      </div>
      <StatusBadge {...docStatus(state)} />
      {canUpload && (
        <div className="m-vh-doc__acts">
          <input
            ref={inputRef}
            type="file"
            accept="application/pdf,image/jpeg,image/png"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onUpload(file, isLicence ? (askDate ? expiry : driver.licence_expiry) : undefined);
              e.target.value = "";
            }}
          />
          <Button size="sm" variant={state === "rejected" || state === "missing" ? "primary" : "secondary"} loading={uploading} disabled={expiryMissing} onClick={() => inputRef.current?.click()}>
            {slot ? "Replace" : "Upload"}
          </Button>
        </div>
      )}
    </div>
  );
}
