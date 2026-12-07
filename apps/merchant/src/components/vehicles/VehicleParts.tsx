import { useRef, useState } from "react";
import { Button, Icon, StatusBadge } from "@cral/ui/v2";
import { DOC_LABELS, OWNER_DOC_LABELS } from "../portal/status.js";
import { usePhotoPreview } from "../../lib/use-photo-preview.js";
import { docLine, docStatus } from "../../lib/vehicle-view.js";
import type { VehicleDocInfo, VehicleStatus } from "../../lib/vehicles-api.js";
import "./vehicles.css";

/**
 * The vehicle page's rows on v2 (Phase 7 M3b): a vehicle document (upload,
 * replace, remove on a draft; insurance asks for its expiry first), an
 * owner document (shown, never uploaded here), a photo tile. Props only.
 * Not from a canvas file: v2 tokens.
 */

export type DocKind = keyof typeof DOC_LABELS;
export type OwnerDocKind = keyof typeof OWNER_DOC_LABELS;

/** Today, local time, as the date input's `min` needs it (YYYY-MM-DD). */
function todayIso(): string {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export function DocRow({
  kind,
  info,
  vehicleStatus,
  onUpload,
  onRemove,
  uploading,
  removing,
}: {
  kind: DocKind;
  info: VehicleDocInfo | null;
  vehicleStatus: VehicleStatus;
  onUpload: (file: File, expiresAt?: string) => void;
  onRemove: (documentId: string) => void;
  uploading: boolean;
  removing: boolean;
}): JSX.Element {
  const inputRef = useRef<HTMLInputElement>(null);
  const [expiry, setExpiry] = useState(info?.expires_at?.slice(0, 10) ?? "");
  const state = info?.review_state ?? "missing";
  const [title, fallback] = DOC_LABELS[kind];
  // A draft keeps every document replaceable and removable; otherwise only one that needs something.
  const canManage = vehicleStatus === "draft";
  const needsBtn = canManage || state === "missing" || state === "rejected" || state === "expiring";
  const isInsurance = kind === "comprehensive_insurance";
  const showExpiry = isInsurance && needsBtn;
  const expiryMissing = showExpiry && !expiry;
  const busy = uploading || removing;

  return (
    <div className="m-vh-doc">
      <div className="m-vh-doc__main">
        <span className="m-vh-doc__title">{title}</span>
        <span className={`m-vh-doc__sub${state === "rejected" ? " is-bad" : state === "expiring" ? " is-warn" : ""}`}>{docLine(info, fallback)}</span>
        {showExpiry && (
          <label className="m-vh-doc__expiry">
            <span>Expiry date</span>
            <input type="date" value={expiry} min={todayIso()} onChange={(e) => setExpiry(e.target.value)} />
            <span className={expiryMissing ? "is-warn" : undefined}>{expiryMissing ? "Pick the expiry date first, then upload." : "We flag the listing before it runs out."}</span>
          </label>
        )}
      </div>
      <StatusBadge {...docStatus(state)} />
      {needsBtn && (
        <div className="m-vh-doc__acts">
          <input
            ref={inputRef}
            type="file"
            accept="application/pdf,image/jpeg,image/png"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onUpload(file, isInsurance ? expiry || undefined : undefined);
              e.target.value = "";
            }}
          />
          <Button size="sm" variant={state === "rejected" || state === "missing" ? "primary" : "secondary"} loading={uploading} disabled={busy || expiryMissing} onClick={() => inputRef.current?.click()}>
            {state === "missing" ? "Upload" : "Replace"}
          </Button>
          {canManage && info && (
            <Button size="sm" variant="ghost" loading={removing} disabled={busy} onClick={() => onRemove(info.document_id)}>
              Remove
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/** Owner documents come from onboarding: shown here, never uploaded here. */
export function OwnerDocRow({ kind, info }: { kind: OwnerDocKind; info: VehicleDocInfo | null }): JSX.Element {
  const state = info?.review_state ?? "missing";
  const [title, fallback] = OWNER_DOC_LABELS[kind];
  return (
    <div className="m-vh-doc">
      <div className="m-vh-doc__main">
        <span className="m-vh-doc__title">{title}</span>
        <span className={`m-vh-doc__sub${state === "rejected" ? " is-bad" : ""}`}>{docLine(info, fallback)}</span>
      </div>
      <StatusBadge {...docStatus(state)} />
    </div>
  );
}

/** One photo: the real thumbnail once its bytes are back, with Remove on a draft. */
export function PhotoTile({
  photo,
  canRemove,
  removing,
  onRemove,
}: {
  photo: { document_id: string; original_name: string };
  canRemove: boolean;
  removing: boolean;
  onRemove: () => void;
}): JSX.Element {
  const preview = usePhotoPreview(photo.document_id);
  return (
    <div className="m-vh-photo">
      {preview ? <img src={preview} alt={photo.original_name} /> : <Icon name="camera" size={28} />}
      {canRemove && (
        <button type="button" className="m-vh-photo__remove" aria-label="Remove photo" disabled={removing} onClick={onRemove}>
          <Icon name="x" size={14} />
        </button>
      )}
    </div>
  );
}
