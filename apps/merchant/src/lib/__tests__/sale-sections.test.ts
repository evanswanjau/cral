import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BoostedNote, SaleBoost } from "../../components/sales/SaleBoost.js";
import { SaleFiles } from "../../components/sales/SaleFiles.js";
import type { SaleFeeInvoice, SaleListing } from "../sales-api.js";
import { boostOutcome, canOfferBoost } from "../sale-view.js";

/**
 * Phase 7 M5b, the sale listing's sections on v2: the boost only where buyers
 * can see it and paid only on its invoice, and no unbacked claim.
 */

const UNBACKED = /%|[–—…·]|shows first|outside CRAL|Viewed /;
const text = (html: string) => html.replace(/<[^>]+>/g, " ");
/** Merchant copy: no "%", no en/em dash or ellipsis, and never a deposit. */
const expectClean = (html: string) => {
  const words = text(html);
  expect(words).not.toMatch(UNBACKED);
  expect(words).not.toMatch(/[\u2013\u2014\u2026]/);
  expect(words).not.toMatch(/deposit/i);
};

/** Renders with a query cache filled in; nothing fetches during a static render. */
const renderWith = (el: ReactElement, cache: [unknown[], unknown][] = []) => {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } });
  for (const [key, data] of cache) client.setQueryData(key, data);
  return renderToStaticMarkup(createElement(QueryClientProvider, { client }, el));
};

const listing = (over: Partial<SaleListing> = {}): SaleListing =>
  ({
    id: "sal_01",
    ref: "S-1001",
    status: "live",
    make: "Toyota",
    model: "Fielder",
    year: 2016,
    registration: "KDA 123A",
    asking_price: { amount: 120_000_000, currency: "KES" },
    viewing_area: "Westlands",
    reviewer_note: null,
    photos: [],
    logbook: null,
    submitted_at: null,
    live_at: "2026-12-01T09:00:00Z",
    sold_at: null,
    boosted_until: null,
    created_at: "2026-11-30T09:00:00Z",
    ...over,
  }) as SaleListing;

describe("boost", () => {
  const inv = (over: Partial<SaleFeeInvoice> = {}): SaleFeeInvoice => ({
    id: "inv_01",
    kind: "boost",
    boost_days: 7,
    status: "open",
    amount: { amount: 50_000, currency: "KES" },
    description: "Boost",
    ref: "S-1001",
    sale_listing_id: "sal_01",
    due_at: "2026-12-08T09:00:00Z",
    paid_at: null,
    waived_at: null,
    waive_reason: null,
    created_at: "2026-12-07T09:00:00Z",
    ...over,
  });

  it("is paid only once the invoice is, unlike a fee", () => {
    expect(boostOutcome({ invoice: inv(), payment: null })).toEqual({ kind: "waiting" });
    expect(boostOutcome({ invoice: inv(), payment: { id: "p", status: "success", failure_reason: null } })).toEqual({ kind: "waiting" });
    expect(boostOutcome({ invoice: inv({ status: "paid" }), payment: null })).toEqual({ kind: "paid" });
    expect(boostOutcome({ invoice: inv(), payment: { id: "p", status: "expired", failure_reason: null } })).toEqual({ kind: "failed", message: "The M-Pesa payment didn't go through. Try again." });
    expect(boostOutcome({ invoice: inv(), payment: { id: "p", status: "failed", failure_reason: "Cancelled" } })).toEqual({ kind: "failed", message: "Cancelled" });
  });

  it("is offered only on a live car with prices set and no overdue fee", () => {
    const pk = [{ days: 7 }];
    expect(canOfferBoost("live", pk, false)).toBe(true);
    expect(canOfferBoost("paused", pk, false)).toBe(false);
    expect(canOfferBoost("live", null, false)).toBe(false);
    expect(canOfferBoost("live", [], false)).toBe(false);
    expect(canOfferBoost("live", pk, true)).toBe(false);
  });

  it("says a boost on a hidden car isn't seen", () => {
    expect(text(renderToStaticMarkup(createElement(BoostedNote, { until: "2026-12-14T09:00:00Z", live: false })))).toContain("Buyers see it only while the car is for sale and no fee is overdue.");
    const live = text(renderToStaticMarkup(createElement(BoostedNote, { until: "2026-12-14T09:00:00Z", live: true })));
    expect(live).toContain("Until 14 Dec.");
    expect(live).not.toMatch(UNBACKED);
  });
});

describe("SaleBoost", () => {
  const fees = { data: [], fee_bands: null, listing_fee: null, boost_packages: [{ days: 7, price: { amount: 50_000, currency: "KES" } }] };
  const render = (l: SaleListing, overdue: boolean, withFees = true) =>
    renderWith(createElement(SaleBoost, { l, overdue, flash: () => {} }), withFees ? [[["sale-fees"], fees]] : []);

  it("offers the packages on a live car, in clean copy", () => {
    const html = render(listing(), false);
    expect(html).toContain("Boost this car");
    expect(text(html)).toContain("7 days - KES 500");
    expectClean(html);
  });

  it("shows a skeleton while CRAL's prices load", () => {
    expect(render(listing(), false, false)).toContain("cr-skel");
  });

  it("never calls a boost seen while an overdue fee hides the car", () => {
    const html = render(listing({ boosted_until: "2026-12-14T09:00:00Z" }), true);
    expect(html).not.toContain("Boost this car");
    expect(text(html)).toContain("Buyers see it only while the car is for sale and no fee is overdue.");
    expectClean(html);
  });
});

describe("SaleFiles", () => {
  const photo = (id: string) => ({ id, kind: "photo" as const, original_name: `${id}.jpg`, created_at: "2026-12-01T09:00:00Z" });
  const render = (l: SaleListing, editable: boolean) => renderWith(createElement(SaleFiles, { l, editable, flash: () => {} }));

  it("warns about too few photos only while they can still be added", () => {
    const l = listing({ status: "draft", photos: [photo("a"), photo("b")] });
    const html = render(l, true);
    expect(html).toContain("m-vh__row-line--warn");
    expect(html).toContain("Add a photo");
    expect(html).toContain('aria-label="Loading photo"');
    expectClean(html);
    const locked = render(listing({ photos: [photo("a")] }), false);
    expect(locked).not.toContain("m-vh__row-line--warn");
    expect(locked).not.toContain("Remove ");
    expectClean(locked);
  });

  it("marks a missing logbook as pending, not rejected", () => {
    const html = render(listing({ status: "draft" }), true);
    expect(html).toContain("cr-status--pending");
    expect(html).not.toContain("cr-status--rejected");
    expect(text(html)).toContain("Missing");
  });
});
