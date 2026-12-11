import { useEffect, useRef, useState } from "react";
import { Icon } from "@cral/ui/v2";
import { DRIVER_PHOTO_ACCEPT, driverPhotoProblem, useDriverPhotoSrc } from "../../lib/drivers-api.js";
import "../drivers/drivers.css";
import "../vehicles/vehicles.css";

/**
 * The driver's photo in the merchant portal (DR2,
 * docs/plans/drivers-that-work.md). One optional picture, shown to hirers
 * on the driver's card and page. It is not a document and is not checked
 * by a reviewer, so nothing here calls it verified.
 *
 * On v2 since Phase 7 M10a2: v2 tokens and icons (`m-dr-ph*` in
 * `drivers.css`), same props, same upload checks. `DriverAvatar`,
 * `PhotoTile` and `useFilePreview` stay here: they hold state and fetch,
 * so they are not pure enough for `lib/driver-view.ts`. Not from a canvas
 * or preview screen: there is none for drivers.
 */

/** A local image (an object URL) or the first letter of the name. */
export function PhotoView({ src, name, size, radius = 999 }: { src: string | undefined; name: string; size: number; radius?: number }): JSX.Element {
  return (
    <span className="m-dr-ph__frame" style={{ width: size, height: size, borderRadius: radius, fontSize: Math.round(size * 0.38) }}>
      {src ? <img src={src} alt={name} /> : <span aria-hidden="true">{name.trim().charAt(0).toUpperCase() || "?"}</span>}
    </span>
  );
}

/** A stored driver's photo, fetched with the merchant's token. */
export function DriverAvatar({
  driverId,
  photoId,
  name,
  size,
  radius,
}: {
  driverId: string;
  photoId: string | null;
  name: string;
  size: number;
  radius?: number;
}): JSX.Element {
  const { data } = useDriverPhotoSrc(driverId, photoId);
  return <PhotoView src={photoId ? data : undefined} name={name} size={size} {...(radius !== undefined ? { radius } : {})} />;
}

/**
 * The photo tile, in the vehicle page's photo style: an "Add a photo"
 * tile while empty, the picture with a remove button once there is one,
 * and "Change photo" under it. `preview` is what to show now (an object
 * URL); the parent decides whether a pick uploads at once (the driver's
 * page) or waits for the driver to be saved (add a driver).
 */
export function PhotoTile({
  name,
  preview,
  hasPhoto,
  busy,
  onPick,
  onRemove,
  height = 260,
}: {
  name: string;
  preview: string | undefined;
  hasPhoto: boolean;
  busy: boolean;
  onPick: (file: File) => void;
  onRemove: () => void;
  height?: number;
}): JSX.Element {
  const inputRef = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const pick = () => inputRef.current?.click();

  return (
    <div className="m-dr-ph">
      <input
        ref={inputRef}
        type="file"
        accept={DRIVER_PHOTO_ACCEPT}
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          const why = driverPhotoProblem(file);
          setProblem(why);
          if (!why) onPick(file);
        }}
      />
      {hasPhoto ? (
        <div className="m-dr-ph__main" style={{ height }}>
          {preview ? <img src={preview} alt={name || "Driver"} /> : <Icon name="driver" size={40} />}
          {!busy && (
            <button type="button" className="m-vh-photo__remove" aria-label="Remove photo" onClick={onRemove}>
              <Icon name="x" size={14} />
            </button>
          )}
        </div>
      ) : (
        <button type="button" className="m-dr-ph__add" style={{ height }} onClick={pick} disabled={busy}>
          <Icon name="camera" size={28} />
          <span className="m-dr-ph__add-label">{busy ? "Uploading" : "Add a photo"}</span>
          <span className="m-dr-ph__add-hint">Optional. Face and shoulders.</span>
        </button>
      )}
      {hasPhoto && (
        <button type="button" className="m-dr-ph__change" onClick={pick} disabled={busy}>
          {busy ? "Saving" : "Change photo"}
        </button>
      )}
      {problem && (
        <p className="m-dr-ph__problem" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}

/** An object URL for a picked File, revoked when the file changes or the component goes. */
export function useFilePreview(file: File | null): string | undefined {
  const [url, setUrl] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (!file) {
      setUrl(undefined);
      return;
    }
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url;
}
