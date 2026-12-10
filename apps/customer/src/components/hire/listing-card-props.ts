import type { IconName, Photo } from "@cral/ui/v2";
import { formatMoney, photoSrc, type CatalogVehicleSummary } from "../../lib/catalog-api.js";
import { HIRING_UNIT_LABEL, unitRate } from "../../lib/hiring-units.js";
import { crewNote, specLine } from "../../lib/vehicle-categories.js";
import { listingTitle } from "../../lib/listing-detail.js";

export interface HireCardProps {
  title: string;
  place: string;
  facts: string[];
  /** null: the owner prices it by quote, so no rate is shown. */
  priceCents: number | null;
  priceUnit: string;
  /** A quote-first km or tonne truck's guide rate, as `VehicleCard` showed it. */
  priceNote: string | undefined;
  /** One photo: the rest load only on the detail page (data costs money). */
  photos: Photo[];
  /** Shown when there is no photo, or it fails. */
  fallbackIcon: IconName;
  /** Hire listings have no paid placement, so nothing on `/hire` is skewed. */
  boosted: false;
  sample: boolean;
}

/**
 * A catalog listing as a v2 `ListingCard` (Phase 7 C1). Reads like the
 * v1 `VehicleCard`: "Make Model Year" (a machine without the year), the
 * same spec words, the rate in the listing's own unit, "Price by quote"
 * for a quote-first one. No "verified" badge and no owner score on the
 * card: the preview's card carries checked listing fields only.
 */
export function listingCardProps(v: CatalogVehicleSummary): HireCardProps {
  const title = listingTitle(v);
  const facts = [...specLine(v).split(" · "), crewNote(v)].filter(Boolean);
  const unit = HIRING_UNIT_LABEL[v.hiring_unit];
  const guide = v.quoted ? (v.hiring_unit === "km" ? v.km_rate : v.hiring_unit === "tonne" ? v.tonne_rate : null) : null;
  return {
    title,
    place: v.county ?? "Kenya",
    facts,
    priceCents: v.quoted ? null : unitRate(v).amount,
    priceUnit: unit,
    priceNote: guide ? `from ${formatMoney(guide)} / ${unit}` : undefined,
    photos: v.primary_photo_url ? [{ src: photoSrc(v.primary_photo_url), alt: title }] : [],
    fallbackIcon: v.category === "truck" ? "truck" : v.category === "machinery" ? "machinery" : "car",
    boosted: false,
    sample: v.sample,
  };
}
