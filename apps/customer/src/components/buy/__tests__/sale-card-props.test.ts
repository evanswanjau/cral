import { describe, expect, it } from "vitest";
import type { SaleListingSummary } from "../../../lib/sales-api.js";
import { saleCardProps } from "../sale-card-props.js";

/** Phase 7 C5: a car for sale card says what the API sends and nothing more. */

const car: SaleListingSummary = {
  id: "sal_01",
  ref: "S-261207-004",
  make: "Toyota",
  model: "Fielder",
  year: 2016,
  body_type: "wagon",
  mileage_km: 98_000,
  transmission: "automatic",
  fuel: "petrol",
  import_status: "foreign_used",
  asking_price: { amount: 145_000_000, currency: "KES" },
  negotiable: true,
  county: "Nakuru",
  photo_url: "/sale-listings/sal_01/photos/slf_01",
  seller: { name: "Jane", kind: "individual" },
  is_sample: false,
  live_at: "2026-12-01T09:00:00.000Z",
  boosted: false,
};

describe("saleCardProps", () => {
  it("reads like the CS3b card", () => {
    expect(saleCardProps(car)).toMatchObject({
      title: "Toyota Fielder 2016",
      place: "Nakuru",
      facts: ["98,000 km", "Automatic", "Petrol", "Foreign used", "Private seller"],
      priceCents: 145_000_000,
      priceNote: "Negotiable",
      boosted: false,
      sample: false,
    });
  });
  it("skews only a paid boost, never a sample", () => {
    expect(saleCardProps({ ...car, boosted: true }).boosted).toBe(true);
    expect(saleCardProps({ ...car, boosted: true, is_sample: true }).boosted).toBe(false);
  });
  it("a dealer reads Dealer", () => {
    expect(saleCardProps({ ...car, seller: { name: "Prime Motors", kind: "dealer" } }).facts).toContain("Dealer");
  });
  it("no photo is no photo; not negotiable has no note", () => {
    const p = saleCardProps({ ...car, photo_url: null, negotiable: false });
    expect(p.photos).toEqual([]);
    expect(p.priceNote).toBeUndefined();
  });
  it("no trust word, no plate, no fee", () => {
    expect(JSON.stringify(saleCardProps({ ...car, boosted: true }))).not.toMatch(/verif|inspect|KZX|fee|S-261207/i);
  });
});
