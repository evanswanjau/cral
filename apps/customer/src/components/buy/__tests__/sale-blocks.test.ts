import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { ApiClientError } from "../../../lib/api.js";
import { detailState } from "../../../lib/listing-detail.js";
import { contactError, type SaleListingDetail } from "../../../lib/sales-api.js";
import { CHECKED_LINE } from "../buy-copy.js";
import { SellerContactView } from "../ContactSeller.js";
import { SaleDetails, SaleSummary, SaleUnavailable } from "../SaleBlocks.js";
import { countiesByCount } from "../sale-card-props.js";

/**
 * Phase 7 C5: the car page says only what the API sends. Paid placement is
 * never shown as trust, no fee is named, a sample claims no check, and a
 * car that isn't live any more is a plain page with a way back.
 */

const html = (el: ReactElement) => renderToStaticMarkup(createElement(MemoryRouter, null, el));

const car = (over: Partial<SaleListingDetail> = {}): SaleListingDetail => ({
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
  boosted: true,
  engine_cc: 1500,
  colour: "Silver",
  accident_history: "none",
  known_faults: "None known.",
  encumbered: false,
  viewing_area: "Milimani",
  description: "One owner since import.",
  photo_urls: ["/sale-listings/sal_01/photos/slf_01"],
  ...over,
});

// "Before you buy" says "booking fee" on purpose (pay no one a fee to hold a car), so only the blocks above it are matched.
const aboveAdvice = (out: string) => out.slice(0, out.indexOf("Before you buy"));
const TRUST_OR_FEE = /sale fee|listing fee|boost|commission|verif|inspect/i;

describe("SaleSummary", () => {
  it("shows the ref as a CRAL ref, the price and the seller, and no boost mark on a boosted car", () => {
    const out = html(createElement(SaleSummary, { car: car() }));
    expect(out).toContain("S-261207-004");
    expect(out).toContain("CRAL ref");
    expect(out).toContain("Asking price, negotiable");
    expect(out).toContain("Sold by Jane, a private seller");
    expect(out).not.toMatch(TRUST_OR_FEE);
    expect(out).not.toContain("is-boosted");
    expect(out).toContain("wa.me");
  });
  it("a sample is tagged and has no share", () => {
    const out = html(createElement(SaleSummary, { car: car({ is_sample: true }) }));
    expect(out).toMatch(/Sample/);
    expect(out).not.toContain("wa.me");
  });
  it("a dealer reads as a dealer", () => {
    expect(html(createElement(SaleSummary, { car: car({ seller: { name: "Moti Motors", kind: "dealer" } }) }))).toContain(
      "Sold by Moti Motors, a dealer",
    );
  });
});

describe("SaleDetails", () => {
  it("plain fact rows and the one check line, never a review or trust word", () => {
    const out = html(createElement(SaleDetails, { car: car(), report: createElement("p", null, "REPORT") }));
    expect(out).toContain(CHECKED_LINE);
    expect(out).toContain("REPORT");
    expect(out).not.toContain("reviewed by CRAL");
    expect(aboveAdvice(out).replace(CHECKED_LINE, "")).not.toMatch(TRUST_OR_FEE);
    expect(out).toContain("Sell your car");
  });
  it("a sample claims no check and has no report", () => {
    const out = html(createElement(SaleDetails, { car: car({ is_sample: true }), report: createElement("p", null, "REPORT") }));
    expect(out).not.toContain(CHECKED_LINE);
    expect(out).not.toContain("REPORT");
  });
  it("says a bank holds the logbook only when the seller declared it", () => {
    expect(html(createElement(SaleDetails, { car: car() }))).not.toContain("A bank has a claim");
    expect(html(createElement(SaleDetails, { car: car({ encumbered: true }) }))).toContain("A bank has a claim");
  });
});

describe("contacting the seller", () => {
  it("gives a number to tap, and says so plainly when there isn't one", () => {
    const out = html(createElement(SellerContactView, { contact: { seller_name: "Jane", phone: "+254722000000" } }));
    expect(out).toContain('href="tel:+254722000000"');
    expect(out).toContain("Jane");
    const none = html(createElement(SellerContactView, { contact: { seller_name: "Jane", phone: null } }));
    expect(none).not.toContain("tel:");
    expect(none).toContain("hasn&#x27;t confirmed a phone number");
  });
  it("says why a number can't be shown", () => {
    expect(contactError(new Error("offline")).code).toBe("network");
    expect(contactError(new ApiClientError(404, "sale_listing_not_found", "x")).message).toContain("isn't for sale any more");
    expect(contactError(new ApiClientError(429, "rate_limited", "x")).message).toContain("Try again later");
  });
});

describe("a shared link to a car that isn't live any more", () => {
  it("a 404 is not-found, even offline", () => {
    const error = new ApiClientError(404, "sale_listing_not_found", "Not found");
    expect(detailState({ hasData: false, isPending: false, fetchStatus: "idle", error, online: true })).toBe("not-found");
    expect(detailState({ hasData: false, isPending: false, fetchStatus: "idle", error, online: false })).toBe("not-found");
  });
  it("not-found is the plain page with a way back, not an error", () => {
    const out = html(createElement(SaleUnavailable, { screen: "not-found", backTo: "/buy?make=Toyota", onRetry: () => {} }));
    expect(out).toContain("This car isn&#x27;t for sale any more");
    expect(out).toContain('href="/buy?make=Toyota"');
    expect(out).toContain("See other cars");
    expect(out).not.toContain("Try again");
  });
});

describe("countiesByCount", () => {
  it("puts the busiest county first, ties by name", () => {
    expect(
      countiesByCount([
        { county: "Kiambu", count: 3 },
        { county: "Mombasa", count: 3 },
        { county: "Nairobi", count: 12 },
        { county: "Nakuru", count: 1 },
      ]),
    ).toEqual(["Nairobi", "Kiambu", "Mombasa", "Nakuru"]);
  });
});
