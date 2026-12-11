import { describe, expect, it } from "vitest";
import {
  cardStock,
  deliveryWords,
  fitmentWords,
  fitsWords,
  productCardProps,
  qtyRoom,
  ratingWords,
  shopSearch,
  stockLine,
  visitedLine,
} from "../parts-shop.js";
import type { ProductSummary } from "../parts-store-api.js";

/** Phase 7 C7b2: the parts shop's words come only from real fields. */

const summary = (over: Partial<ProductSummary> = {}): ProductSummary => ({
  id: "prd_1",
  title: "Brake pads",
  brand: "Bosch",
  condition: "new_aftermarket",
  price: { amount: 450000, currency: "KES" },
  primary_photo_url: null,
  available: 10,
  sample: false,
  category: null,
  universal_fit: false,
  fits_summary: "Toyota Axio 2007-2012",
  shop: { name: "Kamau Spares", county: "Nairobi" },
  rating: null,
  ...over,
});

describe("stock", () => {
  it("reads the live count", () => {
    expect(stockLine(0)).toEqual({ text: "Out of stock", tone: "rejected" });
    expect(stockLine(-2).text).toBe("Out of stock");
    expect(stockLine(3)).toEqual({ text: "Only 3 left", tone: "pending" });
    expect(stockLine(1).text).toBe("Only 1 left");
    expect(stockLine(4)).toEqual({ text: "In stock", tone: "verified" });
  });
  it("a card says nothing when there is plenty", () => {
    expect(cardStock(4)).toBeUndefined();
    expect(cardStock(2)).toBe("Only 2 left");
    expect(cardStock(0)).toBe("Out of stock");
  });
});

describe("fit", () => {
  it("is the seller's word, or nothing", () => {
    expect(fitsWords({ universal_fit: true, fits_summary: "Toyota" })).toBe("Fits any car");
    expect(fitsWords({ universal_fit: false, fits_summary: "Toyota Axio" })).toBe("Fits Toyota Axio");
    expect(fitsWords({ universal_fit: false, fits_summary: null })).toBeNull();
  });
  it("lists every fitment on the product page", () => {
    const f = { make_id: "mk", make: "Toyota", model_id: "md", model: "Axio", year_from: 2007, year_to: 2012, engine: null };
    expect(fitmentWords({ universal_fit: true, fitments: [f] })).toBe("Any car");
    expect(fitmentWords({ universal_fit: false, fitments: [] })).toBe("Not stated");
    expect(fitmentWords({ universal_fit: false, fitments: [f, { ...f, model: "Fielder", engine: "1NZ" }] })).toBe("Toyota Axio 2007-2012; Toyota Fielder 2007-2012 (1NZ)");
  });
});

describe("shop lines", () => {
  it("delivery: none, free or the fee", () => {
    expect(deliveryWords(null, "within Nairobi")).toBe("No delivery within Nairobi");
    expect(deliveryWords({ amount: 0 }, "within Nairobi")).toBe("Free delivery within Nairobi");
    expect(deliveryWords({ amount: 30000 }, "to the rest of Kenya")).toMatch(/^KES 300 delivery to the rest of Kenya$/);
  });
  it("the visit date shows only when CRAL recorded one", () => {
    expect(visitedLine(null)).toBeNull();
    expect(visitedLine("2026-11-03")).toBe("Premises visited by CRAL on 3 November 2026");
  });
  it("a rating shows only with its real count", () => {
    expect(ratingWords(null)).toBeNull();
    expect(ratingWords({ average: 4, count: 0 })).toBeNull();
    expect(ratingWords({ average: 4.25, count: 1 })).toBe("4.3 (1 review)");
    expect(ratingWords({ average: 5, count: 12 })).toBe("5.0 (12 reviews)");
  });
  it("the cart's room keeps addToCart's cap", () => {
    expect(qtyRoom({ max_per_order: 5 }, 0)).toBe(5);
    expect(qtyRoom({ max_per_order: 5 }, 5)).toBe(0);
    expect(qtyRoom({ max_per_order: 50 }, 3)).toBe(17);
  });
});

describe("productCardProps", () => {
  it("brand, condition and fit as facts; no stock note when plenty", () => {
    const c = productCardProps(summary());
    expect(c.facts).toEqual(["Bosch", "New, aftermarket", "Fits Toyota Axio 2007-2012"]);
    expect(c.place).toBe("Kamau Spares, Nairobi");
    expect(c.priceCents).toBe(450000);
    expect(c.priceNote).toBeUndefined();
    expect(c.photos).toEqual([]);
  });
  it("adds a real rating and a low-stock note; drops what is unstated", () => {
    const c = productCardProps(summary({ brand: null, fits_summary: null, rating: { average: 4.5, count: 3 }, available: 1, primary_photo_url: "/u/p.jpg" }));
    expect(c.facts).toEqual(["New, aftermarket", "Rated 4.5 (3 reviews)"]);
    expect(c.priceNote).toBe("Only 1 left");
    expect(c.photos).toHaveLength(1);
  });
});

describe("shopSearch", () => {
  const p = (s: string) => new URLSearchParams(s);
  it("defaults: newest, in stock, a page of 24", () => expect(shopSearch(p(""), undefined)).toEqual({ sort: "newest", limit: 24 }));
  it("the category in the path wins over the query", () => expect(shopSearch(p("category=filters"), "brakes").category).toBe("brakes"));
  it("a model narrows past its make", () => {
    expect(shopSearch(p("make_id=mk&model_id=md"), undefined)).toMatchObject({ model_id: "md" });
    expect(shopSearch(p("make_id=mk&model_id=md"), undefined).make_id).toBeUndefined();
    expect(shopSearch(p("make_id=mk"), undefined).make_id).toBe("mk");
  });
  it("drops values not on the lists", () => {
    const s = shopSearch(p("sort=cheap&condition=mint&max_price=7&year=abc&q=%20%20&county=Atlantis"), undefined);
    expect(s).toEqual({ sort: "newest", limit: 24 });
  });
  it("keeps the good ones", () => {
    const s = shopSearch(p("sort=price_asc&condition=used&max_price=500000&make_id=mk&year=2010&q=pads&county=Nakuru&stock=all"), undefined);
    expect(s).toEqual({ sort: "price_asc", limit: 24, condition: "used", max_price: 500000, make_id: "mk", year: 2010, q: "pads", county: "Nakuru", in_stock: false });
  });
  it("a year without a make or model is dropped", () => {
    expect(shopSearch(p("year=2015"), undefined).year).toBeUndefined();
  });
});
