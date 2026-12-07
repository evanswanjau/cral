import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { OverdueLine } from "../../components/sales/OverdueLine.js";
import { SaleRows } from "../../components/sales/SaleRows.js";
import type { SaleStatus } from "../../components/portal/status.js";
import type { SaleFeeInvoice, SaleListing, SaleListingInput } from "../sales-api.js";
import { feeLine, feeStatus, hasOverdueFee, isPayable, listingFeeWords, pollOutcome, priceWords, saleActions, saleEditBody, saleMeta, saleSendBlockers, saleStatus } from "../sale-view.js";

/**
 * Phase 7 M5a, the merchant's Cars for sale on v2: actions only where the
 * API allows them, the live edit limited to what CRAL didn't check, the
 * listing fee from the API, shillings only.
 */

const kes = (amount: number) => ({ amount, currency: "KES" as const });

const input: SaleListingInput = {
  body_type: "sedan",
  make: "Toyota",
  model: "Premio",
  year: 2015,
  registration: "KDA 123A",
  mileage_km: 84_000,
  transmission: "automatic",
  fuel: "petrol",
  engine_cc: 1500,
  colour: "White",
  import_status: "locally_used",
  accident_history: "none",
  known_faults: "None",
  encumbered: false,
  asking_price: kes(125_000_000),
  negotiable: true,
  county: "Nairobi",
  viewing_area: "Westlands",
  description: "One owner.",
};

const listing = (over: Partial<SaleListing> = {}): SaleListing => ({
  ...input,
  id: "sal_01",
  ref: "S-1001",
  status: "live",
  reviewer_note: null,
  photos: [],
  logbook: null,
  submitted_at: null,
  live_at: null,
  sold_at: null,
  boosted_until: null,
  created_at: "2026-12-01T07:00:00Z",
  viewings_waiting: 0,
  ...over,
});

const ALL: SaleStatus[] = ["draft", "pending", "review", "action", "rejected", "live", "paused", "sold", "withdrawn", "held"];
const UNBACKED = /%|[–—…]/;

describe("saleStatus", () => {
  it("words every status, verified only for for sale and sold", () => {
    expect(saleStatus("live")).toEqual({ tone: "verified", label: "For sale" });
    expect(saleStatus("sold")).toEqual({ tone: "verified", label: "Sold" });
    expect(saleStatus("held")).toEqual({ tone: "review", label: "On hold" });
    expect(saleStatus("withdrawn")).toEqual({ tone: "pending", label: "Withdrawn" });
    expect(saleStatus("action")).toEqual({ tone: "rejected", label: "Sent back" });
    expect(ALL.filter((st) => saleStatus(st).tone === "verified")).toEqual(["live", "sold"]);
  });
});

describe("saleActions", () => {
  const pick = (k: keyof ReturnType<typeof saleActions>) => ALL.filter((st) => !!saleActions(st)[k]);

  it("matches the API's allowed moves", () => {
    expect(pick("send")).toEqual(["draft", "action", "rejected"]);
    expect(saleActions("draft").send).toBe("Send to CRAL");
    expect(saleActions("action").send).toBe("Send again");
    expect(pick("edit")).toEqual(["draft", "action", "rejected", "live", "paused"]);
    expect(pick("pause")).toEqual(["live", "paused"]);
    expect(pick("sold")).toEqual(["live", "paused"]);
    expect(pick("deleteDraft")).toEqual(["draft"]);
    expect(pick("withdraw")).toEqual(["pending", "review", "action", "rejected", "live", "paused"]);
  });

  it("offers nothing on a held, sold or withdrawn listing", () => {
    for (const st of ["held", "sold", "withdrawn"] as const) {
      expect(Object.values(saleActions(st)).filter(Boolean)).toEqual([]);
    }
  });
});

describe("saleEditBody", () => {
  it("sends everything while fully editable, only the unchecked fields once approved", () => {
    expect(saleEditBody(input, "draft")).toEqual(input);
    for (const st of ["live", "paused"] as const) {
      const body = saleEditBody(input, st);
      expect(body).toEqual({ asking_price: input.asking_price, negotiable: true, viewing_area: "Westlands", description: "One owner." });
      expect(Object.keys(body)).toHaveLength(4);
    }
  });
});

describe("words", () => {
  it("reads the price, the place and the listing fee in shillings", () => {
    expect(priceWords(listing())).toBe("KES 1,250,000 - open to offers");
    expect(priceWords(listing({ negotiable: false }))).toBe("KES 1,250,000 - fixed price");
    expect(saleMeta(listing())).toBe("Nairobi - 84,000 km");
    expect(listingFeeWords(undefined)).toBe("");
    expect(listingFeeWords(null)).toBe("Listing is free.");
    expect(listingFeeWords(kes(0))).toBe("Listing is free.");
    expect(listingFeeWords(kes(50_000))).toBe("Listing a car costs KES 500.");
  });
});

describe("fees", () => {
  const inv = (over: Partial<SaleFeeInvoice> = {}): SaleFeeInvoice => ({
    id: "inv_01",
    kind: "sale_fee",
    boost_days: null,
    status: "open",
    amount: kes(500_000),
    description: "Sale fee",
    ref: "S-1001",
    sale_listing_id: "sal_01",
    due_at: "2026-12-10T09:00:00Z",
    paid_at: null,
    waived_at: null,
    waive_reason: null,
    created_at: "2026-12-03T09:00:00Z",
    ...over,
  });

  it("words each state and line", () => {
    expect(feeStatus("open")).toEqual({ tone: "pending", label: "To pay" });
    expect(feeStatus("overdue")).toEqual({ tone: "rejected", label: "Overdue" });
    expect(feeLine(inv())).toBe("Due 10 Dec 2026");
    expect(feeLine(inv({ status: "paid", paid_at: "2026-12-04T09:00:00Z" }))).toBe("Paid 4 Dec 2026");
    expect(feeLine(inv({ status: "waived", waive_reason: "Goodwill" }))).toBe("Waived: Goodwill");
    expect(feeLine(inv({ status: "waived" }))).toBe("Waived");
    expect(feeLine(inv({ kind: "boost" }))).toBe("Lapses if not paid within 24 hours");
    expect(feeLine(inv({ kind: "listing_fee" }))).toBe("Lapses if not paid within 24 hours");
    expect(feeLine(inv({ kind: "boost", status: "paid" }))).toBe("Paid");
  });

  it("reads one poll of a payment: paid, failed with its reason, or waiting", () => {
    const base = { invoice: inv(), payment: null };
    expect(pollOutcome(base)).toEqual({ kind: "waiting" });
    expect(pollOutcome({ ...base, invoice: inv({ status: "paid" }) })).toEqual({ kind: "paid" });
    expect(pollOutcome({ ...base, payment: { id: "p", status: "success", failure_reason: null } })).toEqual({ kind: "paid" });
    expect(pollOutcome({ ...base, payment: { id: "p", status: "pending", failure_reason: null } })).toEqual({ kind: "waiting" });
    expect(pollOutcome({ ...base, payment: { id: "p", status: "failed", failure_reason: "Insufficient funds" } })).toEqual({ kind: "failed", message: "Insufficient funds" });
    expect(pollOutcome({ ...base, payment: { id: "p", status: "expired", failure_reason: null } })).toEqual({ kind: "failed", message: "The M-Pesa payment didn't go through. Try again." });
  });

  it("knows the overdue lock only from an overdue invoice", () => {
    expect(hasOverdueFee(undefined)).toBe(false);
    expect(hasOverdueFee([inv(), inv({ status: "paid" })])).toBe(false);
    expect(hasOverdueFee([inv({ status: "overdue" })])).toBe(true);
  });

  it("is payable only while open or overdue", () => {
    expect((["open", "overdue", "paid", "waived"] as const).filter(isPayable)).toEqual(["open", "overdue"]);
  });
});

describe("saleSendBlockers", () => {
  it("names the API's photo and logbook checks", () => {
    expect(saleSendBlockers(listing())).toEqual(["at least 4 photos", "the logbook"]);
    const photos = Array.from({ length: 4 }, (_, i) => ({ id: `f${i}`, kind: "photo" as const, original_name: "p.jpg", created_at: "2026-12-01T07:00:00Z" }));
    expect(saleSendBlockers(listing({ photos, logbook: { id: "lb", kind: "logbook", original_name: "logbook.pdf", created_at: "2026-12-01T07:00:00Z" } }))).toEqual([]);
  });
});

describe("OverdueLine", () => {
  it("links to Fees with no dash or percentage", () => {
    const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(OverdueLine)));
    expect(html).toContain('href="/sales/fees"');
    expect(html.replace(/<[^>]+>/g, " ")).not.toMatch(UNBACKED);
  });
});

describe("SaleRows", () => {
  it("links each car with its price in shillings and waiting viewings", () => {
    const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(SaleRows, { rows: [listing({ viewings_waiting: 2 })] })));
    expect(html).toContain('href="/sales/sal_01"');
    expect(html).toContain("2015 Toyota Premio - KES 1,250,000");
    expect(html).toContain("2 viewing requests waiting");
    expect(html.replace(/<[^>]+>/g, " ")).not.toMatch(UNBACKED);
  });
});
