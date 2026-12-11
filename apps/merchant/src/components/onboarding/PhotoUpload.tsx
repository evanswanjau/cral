import { useRef, useState } from "react";
import { Icon } from "@cral/ui/v2";
import { formatFileSize } from "../../lib/format.js";
import { docDeleteOutcome, NOT_THIS_SESSION, photoSlots, photoUploadError, stillOnDraft } from "../../lib/onboarding-view.js";
import { revokePhotoPreview, setPhotoPreview } from "../../lib/photo-preview-cache.js";
import { usePhotoPreview } from "../../lib/use-photo-preview.js";
import { deleteDocument, loadDraftFromServer, uploadVehiclePhoto, type DraftPhoto } from "../../lib/onboarding-draft.js";
import { MAX_PHOTOS } from "../../lib/vehicle-view.js";
import "./onboarding.css";

/** One filled slot: the real thumbnail once its bytes are back (after a reload they come from the server), the file, Remove. */
function PhotoTile({
  photo,
  index,
  disabled,
  onRemove,
}: {
  photo: DraftPhoto;
  index: number;
  /** Offline, or its delete is in flight. */
  disabled: boolean;
  onRemove: () => void;
}): JSX.Element {
  const preview = usePhotoPreview(photo.documentId);
  return (
    <li className="m-ob-photo">
      <span className="m-ob-photo__img">
        {preview ? <img src={preview} alt={photo.name} /> : <Icon name="camera" size={24} />}
      </span>
      <span className="m-ob-photo__file">
        <span className="m-ob-photo__name" title={photo.name}>
          {photo.name}
        </span>
        <span>{formatFileSize(photo.size)}</span>
      </span>
      <button type="button" className="m-ob-photo__remove" aria-label={`Remove photo ${index + 1}`} disabled={disabled} onClick={onRemove}>
        <Icon name="x" size={16} />
      </button>
    </li>
  );
}

export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const ACCEPTED_LABEL = "JPG, PNG or WEBP";
const CAR_CAPTIONS = ["Front three-quarter", "Interior and dashboard", "Rear or side"];

/**
 * The vehicle form's photo picker on v2 (Phase 7 M10c1): the required
 * slots still empty, then one optional slot at a time up to `MAX_PHOTOS`.
 * Same calls as v1: each accepted file uploads at once through `POST
 * /merchant/onboarding/documents` (kind `vehicle_photo`, on the assist
 * allowlist), which needs the vehicle's server id, so the slots are off
 * until the vehicle exists (the form creates it once its required fields
 * are in). Remove is `DELETE /merchant/onboarding/documents/:id`; the
 * tile goes once it succeeds (a 404 counts: already gone, except under an
 * agent's assist, where the API also 404s a photo the agent didn't add:
 * the draft is reloaded and the tile goes only if the photo is gone, M10c2),
 * and stays with an error otherwise. Remove is off offline.
 *
 * Previews come from the page-level blob-URL cache while the file is in
 * hand and are revoked on remove; after a reload they come back from the
 * server (`usePhotoPreview`), so photos already uploaded are kept when a
 * step is revisited. Offline the slots are off and say why. Not from a
 * canvas or preview screen: v2 tokens.
 */
export function PhotoUpload({
  photos,
  onChange,
  vehicleId,
  online,
  captions = CAR_CAPTIONS,
  describedBy,
  assist = false,
}: {
  photos: DraftPhoto[];
  onChange: (photos: DraftPhoto[]) => void;
  vehicleId: string | null;
  online: boolean;
  /** What the first slots ask for; a truck or a machine is shot differently from a car. */
  captions?: readonly string[];
  /** The photo card's hint (and its error), for the slot buttons. */
  describedBy?: string;
  /** An agent's assist session: a 404 on Remove is not "removed". */
  assist?: boolean;
}): JSX.Element {
  const [, forceUpdate] = useState(0);
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // How many files are in flight: they fill the first empty slots, so only those say "Uploading".
  const [uploadingCount, setUploadingCount] = useState(0);
  // The photo whose delete is in flight.
  const [removingId, setRemovingId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const off = !vehicleId || !online;

  async function addFiles(fileList: FileList | File[]) {
    if (!vehicleId) {
      setError("Fill in the details above first.");
      return;
    }
    if (!online) return;
    const files = Array.from(fileList);
    const room = MAX_PHOTOS - photos.length;
    if (room <= 0) {
      setError(`Up to ${MAX_PHOTOS} photos. Remove one to add another.`);
      return;
    }

    const toUpload: File[] = [];
    let rejectionMessage: string | null = null;
    for (const file of files) {
      if (toUpload.length >= room) {
        rejectionMessage = `Up to ${MAX_PHOTOS} photos - the rest weren't added.`;
        break;
      }
      if (!ACCEPTED_TYPES.includes(file.type)) {
        rejectionMessage = `${file.name} isn't a supported image type. Use ${ACCEPTED_LABEL}.`;
        continue;
      }
      if (file.size > MAX_PHOTO_BYTES) {
        rejectionMessage = `${file.name} is ${formatFileSize(file.size)} - the limit is 2MB.`;
        continue;
      }
      toUpload.push(file);
    }

    setError(rejectionMessage);
    if (toUpload.length === 0) return;

    setUploadingCount(toUpload.length);
    // Accumulated outside the try: a file that uploaded before a later one
    // failed is already stored server-side; dropping it here would leave
    // the merchant retrying into `too_many_photos` with fewer tiles shown.
    const uploaded: DraftPhoto[] = [];
    try {
      for (const file of toUpload) {
        try {
          const photo = await uploadVehiclePhoto(vehicleId, file);
          setPhotoPreview(photo.id, URL.createObjectURL(file));
          uploaded.push(photo);
          onChange([...photos, ...uploaded]);
          setUploadingCount((n) => Math.max(0, n - 1));
        } catch (err) {
          setError(photoUploadError(err, file.name, uploaded.length));
          break;
        }
      }
    } finally {
      if (uploaded.length > 0) forceUpdate((n) => n + 1);
      setUploadingCount(0);
    }
  }

  /** The tile goes only once the server's delete succeeded (or says it's already gone, 404); otherwise it stays, with words. */
  async function removePhoto(photo: DraftPhoto) {
    setError(null);
    setRemovingId(photo.id);
    try {
      await deleteDocument(photo.documentId);
    } catch (err) {
      const out = docDeleteOutcome(err, assist, `Couldn't remove ${photo.name}. Check your connection and try again.`);
      if (out.kind === "error") {
        setError(out.error);
        setRemovingId(null);
        return;
      }
      if (out.kind === "recheck") {
        // Under assist a 404 may be the owner's photo, still there: ask the server.
        let still = true;
        try {
          still = stillOnDraft(await loadDraftFromServer(), photo.documentId);
        } catch {
          // Unknown: keep the tile.
        }
        if (still) {
          setError(NOT_THIS_SESSION);
          setRemovingId(null);
          return;
        }
      }
    }
    revokePhotoPreview(photo.id);
    onChange(photos.filter((p) => p.id !== photo.id));
    setRemovingId(null);
  }

  const slots = photoSlots(photos.length, captions);

  return (
    <div className="m-ob-photos">
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPTED_TYPES.join(",")}
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files) void addFiles(e.target.files);
          e.target.value = "";
        }}
      />

      {/* Drop is handled on the grid, not the slot: a disabled button gets no drop event. */}
      <ul
        className={`m-ob-photos__grid${dragOver && !off ? " is-drag" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          // No drop outline while the slots are off: the drop would only explain why.
          if (!off) setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          if (e.dataTransfer.files.length > 0) void addFiles(e.dataTransfer.files);
        }}
      >
        {photos.map((photo, i) => (
          <PhotoTile
            key={photo.id}
            photo={photo}
            index={i}
            disabled={!online || removingId !== null}
            onRemove={() => void removePhoto(photo)}
          />
        ))}
        {slots.map((caption, slot) => (
          <li key={`empty-${slot}`}>
            <button
              type="button"
              className="m-ob-photo m-ob-photo--add"
              disabled={uploadingCount > 0 || off}
              aria-describedby={describedBy}
              onClick={() => inputRef.current?.click()}
            >
              <Icon name="camera" size={22} />
              <span className="m-ob-photo__add">{slot < uploadingCount ? "Uploading" : "Add photo"}</span>
              <span className="m-ob-photo__caption">{caption}</span>
            </button>
          </li>
        ))}
      </ul>

      {!online ? (
        <p className="m-ob__hint m-ob__hint--flush">Adding photos needs a connection.</p>
      ) : !vehicleId ? (
        <p className="m-ob__hint m-ob__hint--flush">Photos can be added once the required details above are filled in.</p>
      ) : null}
      {error && (
        <p className="m-ob__field-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
