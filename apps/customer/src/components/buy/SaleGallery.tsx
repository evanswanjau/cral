import { useState } from "react";
import { CaretLeft } from "@phosphor-icons/react/dist/ssr/CaretLeft";
import { CaretRight } from "@phosphor-icons/react/dist/ssr/CaretRight";
import { color, font } from "@cral/ui";
import { photoSrc } from "../../lib/catalog-api.js";

/**
 * The car page's photos (Phase 6 CS3b): one large photo with previous and
 * next, and a row of thumbnails that scrolls on its own on a phone (the
 * page never scrolls sideways). 44px controls.
 * Not from a canvas; built from tokens.ts.
 */
export function SaleGallery({ photos, alt }: { photos: string[]; alt: string }): JSX.Element {
  const [i, setI] = useState(0);
  if (photos.length === 0) {
    return (
      <div
        style={{
          aspectRatio: "4 / 3",
          background: color.neutral[100],
          borderRadius: 12,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          font: `500 11px/1 ${font.mono}`,
          letterSpacing: ".1em",
          color: color.neutral[500],
        }}
      >
        NO PHOTOS YET
      </div>
    );
  }
  const n = photos.length;
  const go = (d: number) => setI((x) => (x + d + n) % n);
  const nav = (side: "left" | "right") =>
    ({
      position: "absolute",
      top: "50%",
      [side]: 10,
      transform: "translateY(-50%)",
      width: 44,
      height: 44,
      borderRadius: 999,
      border: "none",
      background: "rgba(11,15,26,.72)",
      color: "#FFFFFF",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      cursor: "pointer",
    }) as const;

  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ position: "relative", aspectRatio: "4 / 3", background: color.neutral[100], borderRadius: 12, overflow: "hidden" }}>
        <img
          src={photoSrc(photos[i] as string)}
          alt={`${alt}, photo ${i + 1} of ${n}`}
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }}
        />
        {n > 1 && (
          <>
            <button type="button" aria-label="Previous photo" onClick={() => go(-1)} style={nav("left")}>
              <CaretLeft size={20} weight="bold" aria-hidden="true" />
            </button>
            <button type="button" aria-label="Next photo" onClick={() => go(1)} style={nav("right")}>
              <CaretRight size={20} weight="bold" aria-hidden="true" />
            </button>
            <span
              style={{
                position: "absolute",
                bottom: 10,
                right: 10,
                padding: "4px 9px",
                background: "rgba(11,15,26,.86)",
                borderRadius: 6,
                font: `500 11px/1.4 ${font.mono}`,
                color: "#FFFFFF",
              }}
            >
              {i + 1} / {n}
            </span>
          </>
        )}
      </div>
      {n > 1 && (
        <div className="cral-rail" style={{ display: "flex", gap: 8, overflowX: "auto", marginTop: 8, paddingBottom: 2 }}>
          {photos.map((p, k) => (
            <button
              key={p}
              type="button"
              aria-label={`Show photo ${k + 1}`}
              aria-current={k === i ? "true" : undefined}
              onClick={() => setI(k)}
              style={{
                flex: "none",
                width: 76,
                height: 56,
                padding: 0,
                borderRadius: 8,
                overflow: "hidden",
                border: `2px solid ${k === i ? color.cruzBlue : "transparent"}`,
                background: color.neutral[100],
                cursor: "pointer",
              }}
            >
              <img src={photoSrc(p)} alt="" loading="lazy" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
