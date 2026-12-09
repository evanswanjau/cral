import { useEffect, useRef, useState } from "react";
import { Button, Icon, StatusBadge } from "@cral/ui/v2";
import { MAX_SALE_PHOTOS, MIN_SALE_PHOTOS, saleFileBlob, useDeleteSaleFile, useUploadSaleFile, type SaleListing } from "../../lib/sales-api.js";
import "../vehicles/vehicles.css";

/**
 * A sale listing's photos and logbook on v2 (Phase 7 M5b). Same calls as
 * before: files come through the API with bearer auth, so each is read as
 * a blob URL; photos and the logbook change only while the listing is
 * fully editable. Not from a canvas file: v2 tokens.
 */

type Flash = (msg: string, color: string) => void;

function Thumb({ listingId, fileId, alt }: { listingId: string; fileId: string; alt: string }): JSX.Element {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let url: string | null = null;
    let live = true;
    saleFileBlob(listingId, fileId)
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
  }, [listingId, fileId]);
  if (src) return <img src={src} alt={alt} />;
  return failed ? (
    <span className="m-vh__muted">Couldn't load</span>
  ) : (
    <span role="img" aria-label="Loading photo">
      <Icon name="camera" size={28} />
    </span>
  );
}

export function SaleFiles({ l, editable, flash }: { l: SaleListing; editable: boolean; flash: Flash }): JSX.Element {
  const photoRef = useRef<HTMLInputElement>(null);
  const logbookRef = useRef<HTMLInputElement>(null);
  const upload = useUploadSaleFile(l.id);
  const remove = useDeleteSaleFile(l.id);
  const [uploading, setUploading] = useState<"photo" | "logbook" | null>(null);
  const fail = (err: unknown) => flash(err instanceof Error ? err.message : "Something went wrong. Try again.", "#FF8A8A");
  const full = l.photos.length >= MAX_SALE_PHOTOS;
  const enough = l.photos.length >= MIN_SALE_PHOTOS;
  const name = `${l.make} ${l.model}`;

  function pick(kind: "photo" | "logbook") {
    return (e: { target: HTMLInputElement }) => {
      const file = e.target.files?.[0];
      if (file) {
        setUploading(kind);
        upload.mutate(
          { kind, file },
          {
            onSuccess: () => flash(kind === "photo" ? "Photo added." : "Logbook uploaded.", "#6FC8F0"),
            onError: fail,
            onSettled: () => setUploading(null),
          },
        );
      }
      e.target.value = "";
    };
  }

  return (
    <>
      <section className="m-vh-card">
        <div className="m-vh-card__head">
          <h2 className="m-vh-card__title">Photos</h2>
          <span className="m-vh__muted">
            {l.photos.length} of {MAX_SALE_PHOTOS}
          </span>
        </div>
        {(l.photos.length > 0 || editable) && (
          <div className="m-vh-photos">
            {l.photos.map((p) => (
              <div key={p.id} className="m-vh-photo">
                <Thumb listingId={l.id} fileId={p.id} alt={`${name}: ${p.original_name}`} />
                {editable && (
                  <button
                    type="button"
                    className="m-vh-photo__remove"
                    aria-label={`Remove ${p.original_name}`}
                    disabled={remove.isPending}
                    onClick={() => remove.mutate(p.id, { onSuccess: () => flash("Photo removed.", "#8C97A8"), onError: fail })}
                  >
                    <Icon name="x" size={14} />
                  </button>
                )}
              </div>
            ))}
            {editable && !full && (
              <button type="button" className="m-vh-photo m-vh-photo--add" disabled={upload.isPending} onClick={() => photoRef.current?.click()}>
                <Icon name="camera" size={22} />
                {uploading === "photo" ? "Uploading" : "Add a photo"}
              </button>
            )}
          </div>
        )}
        <input ref={photoRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={pick("photo")} />
        {editable && full && <p className="m-vh__muted">{MAX_SALE_PHOTOS} photos is the most.</p>}
        <p className={editable && !enough ? "m-vh__muted m-vh__row-line--warn" : "m-vh__muted"}>
          At least {MIN_SALE_PHOTOS}: front, back, both sides and the inside help buyers most. CRAL checks they are of this car.
        </p>
      </section>

      <section className="m-vh-card">
        <div className="m-vh-card__head">
          <h2 className="m-vh-card__title">Logbook</h2>
          <StatusBadge {...(l.logbook ? { tone: "pending" as const, label: "Uploaded" } : { tone: "pending" as const, label: "Missing" })} />
        </div>
        <div className="m-vh-doc">
          <div className="m-vh-doc__main">
            <span className="m-vh-doc__title">{l.logbook ? l.logbook.original_name : "Not uploaded yet"}</span>
            <span className="m-vh-doc__sub">Buyers never see it. CRAL checks it is in your name or your company's, and that the plate and details match.</span>
          </div>
          {editable && (
            <div className="m-vh-doc__acts">
              <input ref={logbookRef} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" hidden onChange={pick("logbook")} />
              <Button size="sm" variant={l.logbook ? "secondary" : "primary"} loading={uploading === "logbook"} disabled={upload.isPending} onClick={() => logbookRef.current?.click()}>
                {l.logbook ? "Replace logbook" : "Upload logbook"}
              </Button>
            </div>
          )}
        </div>
      </section>
    </>
  );
}
