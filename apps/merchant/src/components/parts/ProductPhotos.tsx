import { useEffect, useRef, useState } from "react";
import { Trash } from "@phosphor-icons/react/dist/ssr/Trash";
import { P } from "../portal/styles.js";
import {
  MAX_PRODUCT_PHOTOS,
  productPhotoBlob,
  useDeleteProductPhoto,
  useUploadProductPhoto,
  type Product,
} from "../../lib/parts-products-api.js";

/**
 * A product's photos (Phase 5 PT4). Read through the API with bearer auth,
 * so each is a blob URL. The first is the cover. Not from a canvas; built
 * from tokens.ts and the sale listing photo card.
 */

type Flash = (msg: string, color?: string) => void;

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
  const box = { width: "100%", aspectRatio: "1 / 1", borderRadius: 8, background: "#F1F3F6", objectFit: "cover" as const, display: "block" };
  if (src) return <img src={src} alt={alt} style={box} />;
  return (
    <div style={{ ...box, display: "flex", alignItems: "center", justifyContent: "center", font: "400 12px/1.4 'Instrument Sans',sans-serif", color: "#838C9B" }}>
      {failed ? "Couldn't load" : "Loading…"}
    </div>
  );
}

const removeBtn = {
  position: "absolute" as const,
  top: 6,
  right: 6,
  width: 44,
  height: 44,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  background: "#FFFFFF",
  border: "1px solid #CDD2DA",
  borderRadius: 8,
  cursor: "pointer",
};

export function ProductPhotos({ p, editable, flash }: { p: Product; editable: boolean; flash: Flash }): JSX.Element {
  const ref = useRef<HTMLInputElement>(null);
  const upload = useUploadProductPhoto(p.id);
  const remove = useDeleteProductPhoto(p.id);
  const fail = (err: unknown) => flash(err instanceof Error ? err.message : "Something went wrong. Try again.", "#FF8A8A");
  const full = p.photos.length >= MAX_PRODUCT_PHOTOS;

  return (
    <div style={{ ...P.card, marginTop: 16, maxWidth: 820 }}>
      <div style={P.cardHead}>
        <span style={P.cardTitle}>Photos</span>
        <span style={{ ...P.cardHeadTag, color: p.photos.length >= 1 ? "#5A6373" : "#8A5200" }}>
          {p.photos.length} OF {MAX_PRODUCT_PHOTOS}
        </span>
      </div>
      <div style={{ padding: 18 }}>
        {p.photos.length > 0 && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(140px,1fr))", gap: 12, marginBottom: 14 }}>
            {p.photos.map((ph, i) => (
              <div key={ph.id} style={{ position: "relative" }}>
                <Thumb productId={p.id} photoId={ph.id} alt={`${p.title}${i === 0 ? " (cover)" : ""}`} />
                {editable && (
                  <button
                    type="button"
                    aria-label={`Remove ${ph.original_name}`}
                    disabled={remove.isPending}
                    onClick={() => remove.mutate(ph.id, { onSuccess: () => flash("Photo removed.", "#8C97A8"), onError: fail })}
                    style={removeBtn}
                  >
                    <Trash size={18} color="#A50E22" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
        <input
          ref={ref}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          style={{ display: "none" }}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) upload.mutate(file, { onSuccess: () => flash("Photo added.", "#6FC8F0"), onError: fail });
            e.target.value = "";
          }}
        />
        {editable && (
          <button
            type="button"
            style={{ ...P.actionBtn, minHeight: 44, color: "#0F23A8" }}
            disabled={upload.isPending || full}
            onClick={() => ref.current?.click()}
          >
            {upload.isPending ? "Uploading…" : full ? `${MAX_PRODUCT_PHOTOS} photos is the most` : "Add a photo"}
          </button>
        )}
      </div>
      <div style={P.cardFoot}>
        At least one, of the part itself. The first is the cover. Show part numbers and labels where you can.
      </div>
    </div>
  );
}
