import { Link } from "react-router-dom";
import { StatusBadge, color, font } from "@cral/ui";
import { formatMoney, photoSrc } from "../../lib/catalog-api.js";
import { IMPORT_LABELS, cap, km, type SaleListingSummary } from "../../lib/sales-api.js";
import { SampleTag } from "../site/SampleTag.js";
import { CARD_TINTS } from "../site/VehicleCard.js";

/**
 * One car for sale in the `/buy` grid (Phase 6 CS3b). The hire card's
 * shape (`VehicleCard`): photo with the county, name and year, a spec
 * line, then the asking price and the seller. A link, not a button, so a
 * crawler and a middle-click both reach the car page.
 *
 * No "verified" or "inspected" mark: Ops compares each listing with its
 * logbook by eye before it goes live, and the car page says exactly that.
 * Not from a canvas; built from tokens.ts.
 */
export function SaleCard({ car, index }: { car: SaleListingSummary; index: number }): JSX.Element {
  const name = `${car.make} ${car.model}`;
  const spec = [km(car.mileage_km), cap(car.transmission), cap(car.fuel), IMPORT_LABELS[car.import_status]].join(" · ");
  return (
    <Link
      to={`/buy/${car.id}`}
      style={{
        display: "flex",
        flexDirection: "column",
        background: "#FFFFFF",
        border: `1px solid ${color.neutral[200]}`,
        borderRadius: 12,
        overflow: "hidden",
        textDecoration: "none",
        minWidth: 0,
      }}
    >
      <div style={{ position: "relative", height: 168, background: CARD_TINTS[index % CARD_TINTS.length] }}>
        {car.photo_url ? (
          <img
            src={photoSrc(car.photo_url)}
            alt={`${name} ${car.year}`}
            loading="lazy"
            style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", objectPosition: "center 58%" }}
          />
        ) : (
          <span
            style={{
              position: "absolute",
              inset: 0,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              font: `500 10px/1.5 ${font.mono}`,
              letterSpacing: ".1em",
              color: color.neutral[400],
            }}
          >
            NO PHOTO YET
          </span>
        )}
        {car.is_sample && <SampleTag style={{ position: "absolute", top: 10, right: 10 }} />}
        {/* CS4: angled = paid. Shown only for a boost a seller paid for. */}
        {car.boosted && !car.is_sample && (
          <span style={{ position: "absolute", top: 10, left: 12 }}>
            <StatusBadge tone="boosted" label="Boosted" />
          </span>
        )}
        <span
          style={{
            position: "absolute",
            bottom: 10,
            right: 10,
            padding: "4px 9px",
            background: "rgba(11,15,26,.86)",
            borderRadius: 6,
            font: `500 10px/1.4 ${font.mono}`,
            letterSpacing: ".05em",
            color: "#FFFFFF",
          }}
        >
          {car.county}
        </span>
      </div>
      <div style={{ padding: "14px 15px 15px", display: "flex", flexDirection: "column", flex: 1 }}>
        <div style={{ font: `600 14.5px/1.35 ${font.sans}`, color: color.ink, marginBottom: 6 }}>
          {name} <span style={{ fontWeight: 400, color: color.neutral[600] }}>{car.year}</span>
        </div>
        <div style={{ font: `400 12.5px/1.5 ${font.sans}`, color: color.neutral[600], marginBottom: 12 }}>{spec}</div>
        <div
          style={{
            marginTop: "auto",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-end",
            gap: 10,
            paddingTop: 11,
            borderTop: `1px solid ${color.neutral[100]}`,
          }}
        >
          <span style={{ display: "inline-flex", flexDirection: "column", gap: 3 }}>
            <span
              style={{
                whiteSpace: "nowrap",
                font: `700 16px/1.2 ${font.display}`,
                fontVariationSettings: "'wdth' 106",
                color: color.ink,
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {formatMoney(car.asking_price)}
            </span>
            {car.negotiable && <span style={{ font: `400 11.5px/1 ${font.sans}`, color: color.neutral[500] }}>Negotiable</span>}
          </span>
          <span
            style={{
              font: `500 11.5px/1.4 ${font.sans}`,
              color: color.neutral[600],
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              minWidth: 0,
            }}
          >
            {car.seller.kind === "dealer" ? car.seller.name : `${car.seller.name}, private seller`}
          </span>
        </div>
      </div>
    </Link>
  );
}
