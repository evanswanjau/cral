import type { ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { CaretLeft } from "@phosphor-icons/react/dist/ssr/CaretLeft";
import { Bank } from "@phosphor-icons/react/dist/ssr/Bank";
import { Info } from "@phosphor-icons/react/dist/ssr/Info";
import { Eye } from "@phosphor-icons/react/dist/ssr/Eye";
import { color, font } from "@cral/ui";
import { useSeo } from "../../lib/use-seo.js";
import { ApiClientError } from "../../lib/api.js";
import { formatMoney } from "../../lib/catalog-api.js";
import {
  ACCIDENT_LABELS,
  BODY_LABELS,
  IMPORT_LABELS,
  cap,
  getSaleListing,
  km,
  type SaleListingDetail,
} from "../../lib/sales-api.js";
import { Skeleton } from "../../components/site/Skeleton.js";
import { SampleTag } from "../../components/site/SampleTag.js";
import { ListError } from "../../components/hire/ListStates.js";
import { SaleGallery } from "../../components/buy/SaleGallery.js";
import { ReportListing } from "../../components/buy/ReportListing.js";
import { BEFORE_YOU_BUY, CHECKED_LINE, SellYourCarButton } from "../../components/buy/buy-copy.js";

/**
 * `/buy/:id` - one car for sale (Phase 6 CS3b, docs/plans/buy-and-sell-cars.md).
 * Photos, price, specs, then what the seller declared (import status,
 * accident history, known faults, a bank on the logbook when there is
 * one), the one sentence about CRAL's check, "Report this listing", and
 * "Before you buy".
 *
 * Asking to view the car is CS3c's: until it ships the panel says so and
 * offers no button that does nothing. There is no seller phone, plate or
 * surname here (the API never sends them), and nothing to reserve a car.
 * Not from a canvas; built from tokens.ts.
 */

const card = { background: "#FFFFFF", border: `1px solid ${color.neutral[200]}`, borderRadius: 12, padding: 18 } as const;
const h2 = { margin: "0 0 12px", font: `600 16px/1.3 ${font.sans}`, color: color.ink } as const;
const body = { margin: 0, font: `400 14px/1.6 ${font.sans}`, color: color.neutral[700] } as const;

function Row({ label, children }: { label: string; children: ReactNode }): JSX.Element {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 16, padding: "10px 0", borderTop: `1px solid ${color.neutral[100]}` }}>
      <span style={{ font: `400 13.5px/1.4 ${font.sans}`, color: color.neutral[600] }}>{label}</span>
      <span style={{ font: `500 13.5px/1.4 ${font.sans}`, color: color.ink, textAlign: "right" }}>{children}</span>
    </div>
  );
}

function carJsonLd(car: SaleListingDetail): object {
  return {
    "@context": "https://schema.org",
    "@type": "Car",
    name: `${car.make} ${car.model} ${car.year}`,
    brand: car.make,
    model: car.model,
    vehicleModelDate: String(car.year),
    mileageFromOdometer: { "@type": "QuantitativeValue", value: car.mileage_km, unitCode: "KMT" },
    vehicleTransmission: cap(car.transmission),
    fuelType: cap(car.fuel),
    offers: {
      "@type": "Offer",
      price: Math.round(car.asking_price.amount / 100),
      priceCurrency: car.asking_price.currency,
      availability: "https://schema.org/InStock",
      areaServed: car.county,
    },
  };
}

export function BuyCar(): JSX.Element {
  const { id = "" } = useParams();
  const q = useQuery({ queryKey: ["sales", "listing", id], queryFn: () => getSaleListing(id), retry: false });
  const car = q.data;
  const name = car ? `${car.make} ${car.model} ${car.year}` : "Car for sale";
  useSeo({
    title: car ? `${name} for sale in ${car.county}` : "Car for sale",
    description: car
      ? `${name}, ${km(car.mileage_km)}, ${cap(car.transmission)}, ${formatMoney(car.asking_price)}${car.negotiable ? " negotiable" : ""}. For sale in ${car.county}, checked against its logbook by CRAL before it went live.`
      : undefined,
    path: `/buy/${id}`,
    jsonLd: car ? carJsonLd(car) : undefined,
  });

  const gone = q.error instanceof ApiClientError && q.error.status === 404;

  return (
    <div style={{ padding: "clamp(16px,2.6vw,28px) 16px clamp(40px,6vw,72px)" }}>
      <div style={{ maxWidth: 1120, margin: "0 auto", minWidth: 0 }}>
        <Link to="/buy" className="cral-text-btn" style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: 0, color: color.cruzBlue, textDecoration: "none" }}>
          <CaretLeft size={16} aria-hidden="true" />
          Cars for sale
        </Link>

        {q.isLoading && (
          <div className="cral-buy-grid" style={{ marginTop: 12 }}>
            <Skeleton height={320} radius={12} />
            <div>
              <Skeleton height={28} width="70%" style={{ marginBottom: 12 }} />
              <Skeleton height={22} width="40%" style={{ marginBottom: 24 }} />
              <Skeleton height={160} radius={12} />
            </div>
          </div>
        )}

        {gone && (
          <div style={{ ...card, marginTop: 12, textAlign: "center", padding: "40px 20px" }}>
            <div style={{ font: `600 17px/1.3 ${font.sans}`, color: color.ink, marginBottom: 8 }}>This car isn't for sale any more.</div>
            <p style={{ ...body, marginBottom: 18 }}>It may have been sold or taken down by the seller.</p>
            <Link to="/buy" style={{ color: color.cruzBlue, font: `600 14px/1 ${font.sans}` }}>
              See other cars for sale
            </Link>
          </div>
        )}

        {q.isError && !gone && (
          <div style={{ marginTop: 12 }}>
            <ListError onRetry={() => void q.refetch()} />
          </div>
        )}

        {car && (
          <div className="cral-buy-grid" style={{ marginTop: 12 }}>
            <div className="cral-buy-g" style={{ minWidth: 0 }}>
              <SaleGallery photos={car.photo_urls} alt={name} />
            </div>

            <div className="cral-buy-d" style={{ display: "grid", gap: 16, alignContent: "start", minWidth: 0 }}>

              <section style={card}>
                <h2 style={h2}>The car</h2>
                <Row label="Year">{car.year}</Row>
                <Row label="Mileage">{km(car.mileage_km)}</Row>
                <Row label="Body">{BODY_LABELS[car.body_type]}</Row>
                <Row label="Gearbox">{cap(car.transmission)}</Row>
                <Row label="Fuel">{cap(car.fuel)}</Row>
                {car.engine_cc && <Row label="Engine">{car.engine_cc.toLocaleString("en-KE")} cc</Row>}
                {car.colour && <Row label="Colour">{car.colour}</Row>}
                <Row label="Can be seen in">
                  {car.viewing_area}, {car.county}
                </Row>
              </section>

              <section style={card}>
                <h2 style={h2}>Declared by the seller</h2>
                <Row label="Import status">{IMPORT_LABELS[car.import_status]}</Row>
                <Row label="Accident history">{ACCIDENT_LABELS[car.accident_history]}</Row>
                <div style={{ paddingTop: 10, borderTop: `1px solid ${color.neutral[100]}` }}>
                  <div style={{ font: `400 13.5px/1.4 ${font.sans}`, color: color.neutral[600], marginBottom: 4 }}>Known faults</div>
                  <p style={{ ...body, whiteSpace: "pre-line" }}>{car.known_faults}</p>
                </div>
                {car.encumbered && (
                  <p style={{ ...body, display: "flex", gap: 8, marginTop: 12, padding: 12, borderRadius: 8, background: color.neutral[50] }}>
                    <Bank size={18} aria-hidden="true" style={{ flex: "none", marginTop: 2 }} />
                    A bank has a claim on this logbook. The seller has to clear it with the bank before ownership can be
                    transferred to you.
                  </p>
                )}
              </section>

              {car.description && (
                <section style={card}>
                  <h2 style={h2}>From the seller</h2>
                  <p style={{ ...body, whiteSpace: "pre-line" }}>{car.description}</p>
                </section>
              )}
            </div>

            <div className="cral-buy-p" style={{ display: "grid", gap: 16, alignContent: "start", minWidth: 0 }}>
              <section style={card}>
                {car.is_sample && <SampleTag style={{ marginBottom: 12 }} />}
                <h1
                  style={{
                    margin: "0 0 6px",
                    font: `700 clamp(22px,2.6vw,28px)/1.15 ${font.display}`,
                    fontVariationSettings: "'wdth' 108",
                    letterSpacing: "-.02em",
                    color: color.ink,
                  }}
                >
                  {name}
                </h1>
                <div style={{ font: `400 13.5px/1.5 ${font.sans}`, color: color.neutral[600], marginBottom: 14 }}>
                  {car.seller.kind === "dealer" ? `Sold by ${car.seller.name}, a dealer` : `Sold by ${car.seller.name}, a private seller`} · {car.county}
                </div>
                <div style={{ font: `700 26px/1.1 ${font.display}`, fontVariationSettings: "'wdth' 106", color: color.ink, fontVariantNumeric: "tabular-nums" }}>
                  {formatMoney(car.asking_price)}
                </div>
                <div style={{ font: `400 13px/1.5 ${font.sans}`, color: color.neutral[600], marginTop: 4 }}>
                  {car.negotiable ? "Asking price, negotiable" : "Asking price, not negotiable"}
                </div>

                <div style={{ marginTop: 16, padding: 14, borderRadius: 8, background: color.neutral[50], display: "flex", gap: 10 }}>
                  <Eye size={20} aria-hidden="true" color={color.neutral[600]} style={{ flex: "none", marginTop: 1 }} />
                  <p style={{ ...body, fontSize: 13.5 }}>
                    {car.is_sample
                      ? "This is a sample listing. It shows what CRAL offers and can't be bought."
                      : "Asking to view this car through CRAL opens soon. The seller confirms a time and place, and only then do you both get each other's number."}
                  </p>
                </div>

                <p style={{ ...body, display: "flex", gap: 8, marginTop: 14, fontSize: 13.5 }}>
                  <Info size={18} aria-hidden="true" color={color.neutral[600]} style={{ flex: "none", marginTop: 1 }} />
                  {CHECKED_LINE}
                </p>
                <div style={{ marginTop: 8 }}>
                  <ReportListing listingId={car.id} />
                </div>
              </section>

              <section style={card}>
                <h2 style={h2}>Before you buy</h2>
                <ol style={{ margin: 0, paddingLeft: 20, display: "grid", gap: 10 }}>
                  {BEFORE_YOU_BUY.map((b) => (
                    <li key={b.title} style={{ font: `400 13.5px/1.55 ${font.sans}`, color: color.neutral[700] }}>
                      <strong style={{ fontWeight: 600, color: color.ink }}>{b.title}.</strong> {b.body}
                    </li>
                  ))}
                </ol>
              </section>

              <section style={{ ...card, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                <span style={{ font: `500 14px/1.4 ${font.sans}`, color: color.ink }}>Selling a car?</span>
                <SellYourCarButton />
              </section>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
