import { useEffect, useRef, useState } from "react";
import { Button, Icon, Sheet, useOnline } from "@cral/ui/v2";
import { ApiClientError } from "../../lib/api.js";
import { MAX_PHOTOS, MIN_PHOTOS, outletPhotoBlob, useDeleteOutletPhoto, useUploadOutletPhoto, type Outlet, type OutletPhoto } from "../../lib/outlets-api.js";
import { KEEP_PHOTOS_WORDS, canRemovePhoto } from "../../lib/premises-view.js";
import "../vehicles/vehicles.css";

/**
 * The premises' photos on v2 (Phase 7 M6a). Same calls as before: the
 * bytes come through the API with bearer auth, so each is a blob URL,
 * revoked on unmount. Remove is offered only where the API takes it
 * (`canRemovePhoto`) and asks first: it can't be undone. Not from a
 * canvas file: v2 tokens.
 */

type Flash = (msg: string, color: string) => void;
const errText = (err: unknown, fallback: string) => (err instanceof ApiClientError ? err.message : fallback);

function Thumb({ outletId, photoId, alt }: { outletId: string; photoId: string; alt: string }): JSX.Element {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let url: string | null = null;
    let live = true;
    outletPhotoBlob(outletId, photoId)
      .then((blob) => {
        if (!live) return;
        url = URL.createObjectURL(blob);
        setSrc(url);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [outletId, photoId]);
  if (src) return <img src={src} alt={alt} />;
  return failed ? (
    <span className="m-vh__muted">Couldn't load</span>
  ) : (
    <span role="img" aria-label="Loading photo">
      <Icon name="camera" size={28} />
    </span>
  );
}

function RemovePhotoSheet({
  o,
  photo,
  onClose,
  onRefresh,
  flash,
}: {
  o: Outlet;
  photo: OutletPhoto;
  onClose: () => void;
  onRefresh: () => void;
  flash: Flash;
}): JSX.Element {
  const online = useOnline();
  const remove = useDeleteOutletPhoto(o.id);
  const [error, setError] = useState<string | null>(null);
  // Stays open while removing, so the toast or the error lands.
  const close = () => {
    if (!remove.isPending) onClose();
  };
  return (
    <Sheet
      open
      onClose={close}
      title="Remove this photo?"
      description={photo.original_name}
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
              remove.mutate(photo.id, {
                onSuccess: () => {
                  onClose();
                  flash("Photo removed.", "#8C97A8");
                },
                onError: (err) => {
                  setError(errText(err, "Couldn't remove the photo. Try again."));
                  // A lost response may have landed: read the premises again.
                  onRefresh();
                },
              })
            }
          >
            Remove photo
          </Button>
        </div>
      }
    >
      <div className="m-vh-sheet">
        <div role="alert">{error && <p className="m-vh__error">{error}</p>}</div>
        <p className="m-vh-sheet__note m-vh-sheet__note--warn">It's deleted. This can't be undone.</p>
      </div>
    </Sheet>
  );
}

export function OutletPhotos({ o, flash, onRefresh }: { o: Outlet; flash: Flash; onRefresh: () => void }): JSX.Element {
  const inputRef = useRef<HTMLInputElement>(null);
  const online = useOnline();
  const upload = useUploadOutletPhoto(o.id);
  const [confirm, setConfirm] = useState<OutletPhoto | null>(null);
  const full = o.photos.length >= MAX_PHOTOS;
  const enough = o.photos.length >= MIN_PHOTOS;
  const removable = canRemovePhoto(o.status, o.photos.length);

  return (
    <section className="m-vh-card">
      <div className="m-vh-card__head">
        <h2 className="m-vh-card__title">Photos</h2>
        <span className="m-vh__muted">
          {o.photos.length} of {MAX_PHOTOS}
        </span>
      </div>
      <div className="m-vh-photos">
        {o.photos.map((p) => (
          <div key={p.id} className="m-vh-photo">
            <Thumb outletId={o.id} photoId={p.id} alt={`${o.name}: ${p.original_name}`} />
            {removable && (
              <button type="button" className="m-vh-photo__remove" aria-label={`Remove ${p.original_name}`} onClick={() => setConfirm(p)}>
                <Icon name="x" size={14} />
              </button>
            )}
          </div>
        ))}
        {!full && (
          <button type="button" className="m-vh-photo m-vh-photo--add" disabled={upload.isPending || !online} onClick={() => inputRef.current?.click()}>
            <Icon name="camera" size={22} />
            {upload.isPending ? "Uploading" : "Add a photo"}
          </button>
        )}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            upload.mutate(file, {
              onSuccess: () => flash("Photo added.", "#6FC8F0"),
              onError: (err) => {
                flash(errText(err, "Couldn't add the photo. Try again."), "#FF8A8A");
                onRefresh();
              },
            });
          }
          e.target.value = "";
        }}
      />
      {full && <p className="m-vh__muted">{MAX_PHOTOS} photos is the most. Remove one to add another.</p>}
      {!removable && o.photos.length > 0 && <p className="m-vh__muted">{KEEP_PHOTOS_WORDS}</p>}
      <p className={enough ? "m-vh__muted" : "m-vh__muted m-vh__row-line--warn"}>
        At least {MIN_PHOTOS}: the front with your sign, and where the work is done. Photos from your phone are fine. CRAL checks they are of these premises.
      </p>
      {confirm && <RemovePhotoSheet o={o} photo={confirm} onClose={() => setConfirm(null)} onRefresh={onRefresh} flash={flash} />}
    </section>
  );
}
