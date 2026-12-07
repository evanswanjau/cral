import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ListingCard, type ListingCardProps } from "@cral/ui/v2";
import type { CatalogVehicleSummary } from "../../../lib/catalog-api.js";
import { listingCardProps } from "../listing-card-props.js";

/**
 * Phase 7 C1: the -14° skew means paid placement only. Hire listings have
 * no paid placement, so no `/hire` card is skewed; `ListingCard` draws the
 * skew only when told a card is boosted.
 */

const KES = (amount: number) => ({ amount, currency: "KES" });

function vehicle(over: Partial<CatalogVehicleSummary>): CatalogVehicleSummary {
  return {
    id: "veh_1",
    listing_ref: null,
    make: "Toyota",
    model: "Axio",
    year: "2016",
    category: "sedan",
    registration: "KDA 123A",
    transmission: "automatic",
    fuel: "petrol",
    colour: null,
    seats: 5,
    truck_type: null,
    payload_kg: null,
    machine_type: null,
    registration_kind: "plate",
    chauffeured: false,
    county: "Nairobi",
    daily_rate: KES(400000),
    hiring_unit: "day",
    hourly_rate: null,
    trip_rate: null,
    km_rate: null,
    tonne_rate: null,
    minimum_charge: null,
    quoted: false,
    sample: false,
    verified: true,
    primary_photo_url: null,
    owner: { display_name: "Wanjiru", since: "2026-01-01", listed_count: 1, rating: null },
    created_at: "2026-12-01T00:00:00.000Z",
    ...over,
  };
}

const base: ListingCardProps = {
  href: "/cars/veh_1",
  photos: [],
  title: "Toyota Axio 2016",
  place: "Nairobi",
  facts: ["5 seats", "Auto"],
  priceCents: 400000,
  priceUnit: "day",
};

describe("listingCardProps", () => {
  it("no catalog listing is boosted: hire has no paid placement", () => {
    for (const category of ["sedan", "suv", "van", "truck", "machinery"] as const) {
      expect(listingCardProps(vehicle({ category })).boosted).toBe(false);
    }
  });

  it("a quote-first truck has no price", () =>
    expect(listingCardProps(vehicle({ category: "truck", quoted: true, hiring_unit: "km", km_rate: KES(15000) })).priceCents).toBeNull());

  it("a quote-first km truck keeps its guide rate as a note", () =>
    expect(listingCardProps(vehicle({ category: "truck", quoted: true, hiring_unit: "km", km_rate: KES(15000) })).priceNote).toBe(
      "from KES 150 / km",
    ));

  it("a per-trip listing is priced at its trip rate", () =>
    expect(listingCardProps(vehicle({ hiring_unit: "trip", trip_rate: KES(900000) }))).toMatchObject({
      priceCents: 900000,
      priceUnit: "trip",
    }));

  it("loads one photo only", () => expect(listingCardProps(vehicle({ primary_photo_url: "/u/a.jpg" })).photos).toHaveLength(1));

  it("says no more than the listing's own fields", () =>
    expect(listingCardProps(vehicle({})).facts).toEqual(["5 seats", "Auto", "Self-drive"]));

  it("keeps the sample flag, so the card can say so", () => expect(listingCardProps(vehicle({ sample: true })).sample).toBe(true));
});

describe("ListingCard skew", () => {
  it("is skewed only when boosted", () => {
    const plain = renderToStaticMarkup(createElement(ListingCard, base));
    const paid = renderToStaticMarkup(createElement(ListingCard, { ...base, boosted: true }));
    expect(plain).not.toContain("is-boosted");
    expect(plain).not.toContain("cr-card__boost");
    expect(paid).toContain("is-boosted");
    expect(paid).toContain("Boosted");
  });

  it("a hire card, as mapped, is never skewed", () => {
    const html = renderToStaticMarkup(
      createElement(ListingCard, { ...base, ...listingCardProps(vehicle({ category: "truck", quoted: true })) }),
    );
    expect(html).not.toContain("is-boosted");
    expect(html).toContain("Price by quote");
  });
});
