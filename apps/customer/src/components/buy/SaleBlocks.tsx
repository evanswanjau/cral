import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { EmptyState, ErrorState, Icon, OfflineState, Plate, formatKes } from "@cral/ui/v2";
import { ACCIDENT_LABELS, BODY_LABELS, IMPORT_LABELS, cap, km, type SaleListingDetail } from "../../lib/sales-api.js";
import { SITE_URL } from "../../lib/seo-pages.js";
import { ShareOnWhatsApp } from "../detail/DetailBlocks.js";
import { SampleTag } from "../site/SampleTag.js";
import { BEFORE_YOU_BUY, CHECKED_LINE, SellYourCarLink } from "./buy-copy.js";
import "./buy.css";

/**
 * The blocks of `/buy/:id` on v2 (Phase 7 C5), props only so their words
 * are tested as markup. Only what `customer-sales.yaml` sends: never the
 * plate, logbook, surname or phone, and no fee or boost figure. The one
 * line about CRAL's check is `CHECKED_LINE`, verbatim, and only on a car
 * that went through it (not a sample). A car's page has no boost mark:
 * paid placement is a list thing.
 */

export const saleTitle = (car: Pick<SaleListingDetail, "make" | "model" | "year">): string => `${car.make} ${car.model} ${car.year}`;

export const saleUrl = (id: string): string => `${SITE_URL}/buy/${encodeURIComponent(id)}`;

export function sellerLine(car: Pick<SaleListingDetail, "seller">): string {
  return car.seller.kind === "dealer" ? `Sold by ${car.seller.name}, a dealer` : `Sold by ${car.seller.name}, a private seller`;
}

/** The top: the sale ref as a plate (with "CRAL ref", so it never reads as the registration), name, price, place, share. */
export function SaleSummary({ car }: { car: SaleListingDetail }): JSX.Element {
  const title = saleTitle(car);
  return (
    <div>
      <p className="cral-sale__ref">
        <Plate value={car.ref} kind="CRAL ref" />
        <span aria-hidden="true">CRAL ref</span>
        {car.is_sample && <SampleTag />}
      </p>
      <h1 className="cr-title cral-detail__h">{title}</h1>
      <p className="cr-money cral-sale__price">{formatKes(car.asking_price.amount)}</p>
      <p className="cral-sale__sub">{car.negotiable ? "Asking price, negotiable" : "Asking price, not negotiable"}</p>
      <p className="cr-muted cral-detail__place">
        <Icon name="pin" size={16} /> {car.county} · {sellerLine(car)}
      </p>
      {!car.is_sample && (
        <div className="cral-sale__block">
          <ShareOnWhatsApp title={title} url={saleUrl(car.id)} />
        </div>
      )}
    </div>
  );
}

function Rows({ rows }: { rows: Array<[string, ReactNode]> }): JSX.Element {
  return (
    <dl className="cral-sale__rows">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Everything else: the car, what the seller declared, their words, the check line, report, before you buy, sell. */
export function SaleDetails({ car, report }: { car: SaleListingDetail; report?: ReactNode }): JSX.Element {
  const facts: Array<[string, ReactNode]> = [
    ["Year", car.year],
    ["Mileage", km(car.mileage_km)],
    ["Body", BODY_LABELS[car.body_type]],
    ["Gearbox", cap(car.transmission)],
    ["Fuel", cap(car.fuel)],
  ];
  if (car.engine_cc) facts.push(["Engine", `${car.engine_cc.toLocaleString("en-KE")} cc`]);
  if (car.colour) facts.push(["Colour", car.colour]);
  facts.push(["Can be seen in", `${car.viewing_area}, ${car.county}`]);

  return (
    <div>
      <section className="cral-sale__block" aria-labelledby="sale-car">
        <h2 id="sale-car">The car</h2>
        <Rows rows={facts} />
      </section>

      <section className="cral-sale__block" aria-labelledby="sale-declared">
        <h2 id="sale-declared">Declared by the seller</h2>
        <Rows
          rows={[
            ["Import status", IMPORT_LABELS[car.import_status]],
            ["Accident history", ACCIDENT_LABELS[car.accident_history]],
          ]}
        />
        <p className="cral-sale__text" style={{ marginTop: 10 }}>
          <span className="cr-muted">Known faults: </span>
          {car.known_faults}
        </p>
        {car.encumbered && (
          <p className="cral-sale__note">
            <Icon name="alert" size={18} />
            <span>A bank has a claim on this logbook. The seller has to clear it before the car can be transferred to you.</span>
          </p>
        )}
      </section>

      {car.description && (
        <section className="cral-sale__block" aria-labelledby="sale-seller">
          <h2 id="sale-seller">From the seller</h2>
          <p className="cral-sale__text">{car.description}</p>
        </section>
      )}

      {!car.is_sample && (
        <div className="cral-sale__block">
          <p className="cral-sale__note">
            <Icon name="doc" size={18} />
            <span>{CHECKED_LINE}</span>
          </p>
          {report}
        </div>
      )}

      <section className="cral-sale__block" aria-labelledby="sale-before">
        <h2 id="sale-before">Before you buy</h2>
        <ol className="cral-sale__list">
          {BEFORE_YOU_BUY.map((b) => (
            <li key={b.title}>
              <strong>{b.title}.</strong> {b.body}
            </li>
          ))}
        </ol>
      </section>

      <div className="cral-sale__sell">
        <span>Selling a car?</span>
        <SellYourCarLink />
      </div>
    </div>
  );
}

/** Offline, error, or no longer for sale (sold, paused, held, taken down): said plainly, with a way back. */
export function SaleUnavailable({
  screen,
  backTo,
  onRetry,
}: {
  screen: "offline" | "error" | "not-found" | "ready";
  backTo: string;
  onRetry: () => void;
}): JSX.Element {
  if (screen === "offline") return <OfflineState onRetry={onRetry} />;
  if (screen === "error") return <ErrorState onRetry={onRetry} />;
  return (
    <EmptyState
      title="This car isn't for sale any more"
      action={
        <Link to={backTo} className="cr-btn cr-btn--primary cr-btn--md">
          <span className="cr-btn__face">
            <span className="cr-btn__label">See other cars</span>
          </span>
        </Link>
      }
    >
      It may have been sold or taken down.
    </EmptyState>
  );
}
