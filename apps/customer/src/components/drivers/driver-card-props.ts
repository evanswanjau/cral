import type { Photo } from "@cral/ui/v2";
import { photoSrc } from "../../lib/catalog-api.js";
import { UNIT_WORD, type DriverUnit, type PublicDriver } from "../../lib/drivers-api.js";

export interface DriverCardProps {
  title: string;
  place: string;
  facts: string[];
  priceCents: number | null;
  priceUnit: string;
  /** The driver's one photo (DR2), or none: the card shows its empty frame. */
  photos: Photo[];
  boosted: false;
  sample: boolean;
}

const UNITS: DriverUnit[] = ["day", "hour", "trip"];

/** The rate to lead with: the one searched for, else the first offered. */
export function leadUnit(d: Pick<PublicDriver, "rates">, unit: DriverUnit | "" | undefined): DriverUnit | null {
  if (unit && d.rates[unit]) return unit;
  return UNITS.find((u) => d.rates[u]) ?? null;
}

/**
 * A driver as a v2 `ListingCard` (Phase 7 C4), in the words the DR2 card
 * used: name, county, "Drives for <owner>", the searched rate first and
 * the others as "Also by the hour or trip". Only the public projection
 * (drivers.md): never an ID, licence or phone. The photo is a picture, not
 * a check, so nothing here says it was verified, and there is no score:
 * driver ratings stay out until renters can rate anyone.
 */
export function driverCardProps(d: PublicDriver, unit?: DriverUnit | ""): DriverCardProps {
  const lead = leadUnit(d, unit);
  const others = UNITS.filter((u) => u !== lead && d.rates[u]);
  return {
    title: d.display_name,
    place: d.county,
    facts: [`Drives for ${d.merchant_name}`, ...(others.length ? [`Also by the ${others.map((u) => UNIT_WORD[u]).join(" or ")}`] : [])],
    priceCents: lead ? d.rates[lead]!.amount : null,
    priceUnit: lead ? UNIT_WORD[lead] : "",
    photos: d.photo_url ? [{ src: photoSrc(d.photo_url), alt: d.display_name }] : [],
    boosted: false,
    sample: d.sample,
  };
}
