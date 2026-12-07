import type { Photo } from "@cral/ui/v2";
import { photoSrc } from "../../lib/catalog-api.js";
import { IMPORT_LABELS, cap, km, type SaleListingSummary } from "../../lib/sales-api.js";

export interface SaleCardProps {
  title: string;
  place: string;
  facts: string[];
  priceCents: number;
  priceNote: string | undefined;
  /** One photo: the rest load on the car's page (data costs money). */
  photos: Photo[];
  /** Paid placement: the only skewed thing in the list. */
  boosted: boolean;
  sample: boolean;
}

/**
 * A car for sale as a v2 `ListingCard` (Phase 7 C5), in the words the
 * CS3b card used: make, model and year, mileage, gearbox, fuel and import
 * status, who sells it (dealer or private seller), the asking price and
 * "Negotiable". No unit after the price, no
 * "verified" or "inspected" mark (Ops compares the listing with the
 * logbook by eye, and the car page says exactly that) and no plate.
 *
 * Skewed only for a boost a seller paid for (CS4: only a settled payment
 * sets `boosted`), never on a sample.
 */
export function saleCardProps(car: SaleListingSummary): SaleCardProps {
  const title = `${car.make} ${car.model} ${car.year}`;
  return {
    title,
    place: car.county,
    facts: [km(car.mileage_km), cap(car.transmission), cap(car.fuel), IMPORT_LABELS[car.import_status], car.seller.kind === "dealer" ? "Dealer" : "Private seller"],
    priceCents: car.asking_price.amount,
    priceNote: car.negotiable ? "Negotiable" : undefined,
    photos: car.photo_url ? [{ src: photoSrc(car.photo_url), alt: title }] : [],
    boosted: car.boosted && !car.is_sample,
    sample: car.is_sample,
  };
}

/**
 * The county chips' order: the busiest first (the facets endpoint orders
 * by name), ties by name, so the first chips are where most cars are.
 */
export function countiesByCount(counties: ReadonlyArray<{ county: string; count: number }>): string[] {
  return [...counties].sort((a, b) => b.count - a.count || a.county.localeCompare(b.county)).map((c) => c.county);
}
