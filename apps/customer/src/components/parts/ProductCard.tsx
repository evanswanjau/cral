import { Star } from "@phosphor-icons/react/dist/ssr/Star";
import { color, font } from "@cral/ui";
import { photoSrc, formatMoney } from "../../lib/catalog-api.js";
import { CONDITION_LABEL, type ProductSummary } from "../../lib/parts-store-api.js";
import { SampleTag } from "../site/SampleTag.js";

/**
 * A parts store tile (Phase 5 PT6), the listing card's shape (VehicleCard):
 * photo, name, condition, what it fits as the seller says it, the shop and
 * its county, the price. Stock reads "Only N left" at 3 or fewer and "Out
 * of stock" at none: real counts, never a nudge that isn't true. Not from a
 * canvas; built from tokens.ts and the hire card.
 */
export function ProductCard({ p, tint, onOpen }: { p: ProductSummary; tint: string; onOpen: () => void }): JSX.Element {
  const fits = p.universal_fit ? "Fits any car" : p.fits_summary ? `Fits ${p.fits_summary}` : null;
  return (
    <button
      type="button"
      onClick={onOpen}
      style={{
        width: "100%",
        display: "flex",
        flexDirection: "column",
        alignItems: "stretch",
        textAlign: "left",
        padding: 0,
        background: "#FFFFFF",
        border: `1px solid ${color.neutral[200]}`,
        borderRadius: 12,
        overflow: "hidden",
        cursor: "pointer",
        minWidth: 0,
      }}
    >
      <div style={{ flex: "none", position: "relative", height: 150, background: tint, display: "flex", alignItems: "center", justifyContent: "center" }}>
        {p.primary_photo_url ? (
          <img
            src={photoSrc(p.primary_photo_url)}
            alt={p.title}
            loading="lazy"
            style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain", background: "#FFFFFF" }}
          />
        ) : (
          <span style={{ font: `500 10px/1.5 ${font.mono}`, letterSpacing: ".1em", color: color.neutral[400], padding: "0 16px", textAlign: "center" }}>
            PHOTO · {p.title}
          </span>
        )}
        {p.sample && <SampleTag style={{ position: "absolute", top: 10, right: 10 }} />}
        <span
          style={{
            position: "absolute",
            top: 10,
            left: 10,
            padding: "3px 8px",
            background: "rgba(255,255,255,.94)",
            border: `1px solid ${color.neutral[200]}`,
            borderRadius: 999,
            font: `600 10.5px/1.4 ${font.sans}`,
            color: color.ink,
          }}
        >
          {CONDITION_LABEL[p.condition]}
        </span>
      </div>
      <div style={{ padding: "12px 14px 14px", display: "flex", flexDirection: "column", gap: 6, flex: 1 }}>
        <span style={{ font: `600 15px/1.3 ${font.display}`, fontVariationSettings: "'wdth' 104", color: color.ink }}>
          {p.title}
          {p.brand ? <span style={{ font: `400 13px/1.3 ${font.sans}`, color: color.neutral[600] }}> · {p.brand}</span> : null}
        </span>
        {fits && <span style={{ font: `400 12.5px/1.4 ${font.sans}`, color: color.neutral[600] }}>{fits}</span>}
        {p.rating && (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 4, font: `600 12px/1 ${font.sans}`, color: color.ink }}>
            <Star size={13} weight="fill" color="#C77400" aria-hidden="true" />
            {p.rating.average.toFixed(1)} <span style={{ fontWeight: 400, color: color.neutral[600] }}>({p.rating.count})</span>
          </span>
        )}
        {p.shop && (
          <span style={{ font: `400 12px/1.4 ${font.sans}`, color: color.neutral[500] }}>
            {p.shop.name} · {p.shop.county}
          </span>
        )}
        <span style={{ marginTop: "auto", display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8, paddingTop: 6 }}>
          <span style={{ font: `700 16px/1.2 ${font.display}`, fontVariationSettings: "'wdth' 106", color: color.ink, fontVariantNumeric: "tabular-nums" }}>
            {formatMoney(p.price)}
          </span>
          {p.available <= 0 ? (
            <span style={{ font: `600 11.5px/1 ${font.sans}`, color: "#A50E22" }}>Out of stock</span>
          ) : p.available <= 3 ? (
            <span style={{ font: `600 11.5px/1 ${font.sans}`, color: "#8A5200" }}>Only {p.available} left</span>
          ) : null}
        </span>
      </div>
    </button>
  );
}
