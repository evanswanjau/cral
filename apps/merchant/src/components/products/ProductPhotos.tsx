import { useEffect, useRef, useState } from "react";
import { Button, Icon, Sheet, useOnline } from "@cral/ui/v2";
import { ApiClientError } from "../../lib/api.js";
import { MAX_PRODUCT_PHOTOS, productPhotoBlob, useDeleteProductPhoto, useUploadProductPhoto, type Product } from "../../lib/parts-products-api.js";
import { canRemoveProductPhoto, productActions } from "../../lib/product-view.js";
import "../vehicles/vehicles.css";

/**
 * A product's photos on v2 (Phase 7 M7a, moved from `components/parts`).
 * Same calls as before: the bytes come through the API with bearer auth,
 * so each is a blob URL, revoked on unmount. The first is the cover. Add
 * and remove only where the API takes them; remove asks first (it can't
 * be undone) and is hidden on a product's last photo once it has left
 * draft (422 `photos_required`). Not from a canvas file: v2 tokens.
 */

type Flash = (msg: string, color: string) => void;
type Photo = Product["photos"][number];
const errText = (err: unknown, fallback: string) => (err instanceof ApiClientError ? err.message : fallback);

function Thumb({ productId, photoId, alt }: { productId: string; photoId: string; alt: string }): JSX.Element {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let url: string | null = null;
    let live = true;
    productPhotoBlob(productId, photoId)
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
  }, [productId, photoId]);
  if (src) return <img src={src} alt={alt} />;
  return failed ? (
    <span className="m-vh__muted">Couldn't load</span>
  ) : (
    <span role="img" aria-label="Loading photo">
      <Icon name="camera" size={28} />
    </span>
  );
}

function RemovePhotoSheet({ p, photo, onClose, onRefresh, flash }: { p: Product; photo: Photo; onClose: () => void; onRefresh: () => void; flash: Flash }): JSX.Element {
  const online = useOnline();
  const remove = useDeleteProductPhoto(p.id);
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
                  // A lost response may have landed: read the product again.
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

export function ProductPhotos({ p, flash, onRefresh }: { p: Product; flash: Flash; onRefresh: () => void }): JSX.Element {
  const inputRef = useRef<HTMLInputElement>(null);
  const online = useOnline();
  const upload = useUploadProductPhoto(p.id);
  const [confirm, setConfirm] = useState<Photo | null>(null);
  const changeable = productActions(p).photos;
  const full = p.photos.length >= MAX_PRODUCT_PHOTOS;
  const removable = changeable && canRemoveProductPhoto(p.status, p.photos.length);

  return (
    <section className="m-vh-card">
      <div className="m-vh-card__head">
        <h2 className="m-vh-card__title">Photos</h2>
        <span className={p.photos.length ? "m-vh__muted" : "m-vh__muted m-vh__row-line--warn"}>
          {p.photos.length} of {MAX_PRODUCT_PHOTOS}
        </span>
      </div>
      {p.photos.length === 0 && !changeable ? (
        <p className="m-vh__muted">No photos.</p>
      ) : (
        <div className="m-vh-photos">
          {p.photos.map((ph, i) => (
            <div key={ph.id} className="m-vh-photo">
              <Thumb productId={p.id} photoId={ph.id} alt={`${p.title}${i === 0 ? " (cover)" : ""}: ${ph.original_name}`} />
              {removable && (
                <button type="button" className="m-vh-photo__remove" aria-label={`Remove ${ph.original_name}`} onClick={() => setConfirm(ph)}>
                  <Icon name="x" size={14} />
                </button>
              )}
            </div>
          ))}
          {changeable && !full && (
            <button type="button" className="m-vh-photo m-vh-photo--add" disabled={upload.isPending || !online} onClick={() => inputRef.current?.click()}>
              <Icon name="camera" size={22} />
              {upload.isPending ? "Uploading" : "Add a photo"}
            </button>
          )}
        </div>
      )}
      {changeable && (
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
      )}
      {changeable && full && <p className="m-vh__muted">{MAX_PRODUCT_PHOTOS} photos is the most. Remove one to add another.</p>}
      {changeable && !removable && p.photos.length === 1 && <p className="m-vh__muted">Keep at least one photo. Add the new one first, then remove this one.</p>}
      {changeable && <p className="m-vh__muted">At least one, of the part itself. The first is the cover. Show part numbers and labels where you can.</p>}
      {confirm && <RemovePhotoSheet p={p} photo={confirm} onClose={() => setConfirm(null)} onRefresh={onRefresh} flash={flash} />}
    </section>
  );
}
