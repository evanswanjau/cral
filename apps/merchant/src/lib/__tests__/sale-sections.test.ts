import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BoostedNote, SaleBoost } from "../../components/sales/SaleBoost.js";
import { SaleFiles } from "../../components/sales/SaleFiles.js";
import { SaleRecordNote, SaleViewings, ViewingRow } from "../../components/sales/SaleViewings.js";
import { SOMEONE_ELSE, SoldPicker, soldOptions } from "../../components/sales/SoldPicker.js";
import type { ListingSale, SaleFeeInvoice, SaleListing, SaleViewing } from "../sales-api.js";
import { boostOutcome, buyerAnswerWords, canOfferBoost, confirmDefault, nairobiNowLocal, pastLine, saleRecordWords, sellerAnswerWords, viewingBody, viewingGroups } from "../sale-view.js";

/**
 * Phase 7 M5b, the sale listing's sections on v2: the viewing answers the
 * API takes, the groups and lines as before, the boost only where buyers
 * can see it and paid only on its invoice, and no unbacked claim.
 */

const UNBACKED = /%|[–—…·]|shows first|outside CRAL|Viewed /;
const text = (html: string) => html.replace(/<[^>]+>/g, " ");
/** Merchant copy: no "%", no en/em dash or ellipsis, and never a deposit (the one viewing warning aside). */
const WARNING = "Never take a deposit or payment to hold the car for a viewing.";
const expectClean = (html: string) => {
  const words = text(html);
  expect(words).not.toMatch(UNBACKED);
  expect(words).not.toMatch(/[\u2013\u2014\u2026]/);
  expect(words.replace(WARNING, "")).not.toMatch(/deposit/i);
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
    viewings_waiting: 0,
    ...over,
  }) as SaleListing;

const viewing = (over: Partial<SaleViewing> = {}): SaleViewing =>
  ({
    id: "svw_01",
    status: "requested",
    preferred_day: "2026-12-10",
    preferred_slot: "morning",
    message: null,
    scheduled_at: null,
    place: null,
    decline_reason: null,
    cancelled_by: null,
    cancel_reason: null,
    lapses_at: "2026-12-14T09:00:00Z",
    created_at: "2026-12-07T09:00:00Z",
    responded_at: null,
    asked_at: null,
    buyer_answer: null,
    seller_answer: null,
    buyer: { name: "Otieno", phone: null },
    ...over,
  }) as SaleViewing;

describe("viewingGroups", () => {
  const rows = [
    viewing({ id: "a" }),
    viewing({ id: "b", status: "confirmed" }),
    viewing({ id: "c", status: "done" }),
    viewing({ id: "d", status: "done", buyer_answer: "bought" }),
    viewing({ id: "e", status: "done", seller_answer: "sold" }),
    viewing({ id: "f", status: "declined" }),
  ];
  const ids = (g: SaleViewing[]) => g.map((v) => v.id);

  it("asks about every passed viewing while a sale can be recorded", () => {
    const g = viewingGroups(rows, true);
    expect([ids(g.waiting), ids(g.confirmed), ids(g.toAnswer), ids(g.past)]).toEqual([["a"], ["b"], ["c", "d"], ["e", "f"]]);
  });

  it("asks only where the buyer says they bought it otherwise, with no row twice", () => {
    const g = viewingGroups(rows, false);
    expect(ids(g.toAnswer)).toEqual(["d"]);
    expect(ids(g.past)).toEqual(["c", "e", "f"]);
    const all = [...g.waiting, ...g.confirmed, ...g.toAnswer, ...g.past].map((v) => v.id);
    expect(new Set(all).size).toBe(rows.length);
  });
});

describe("viewingBody", () => {
  const now = new Date("2026-12-07T09:00:00Z");
  const f = { at: "2026-12-10T10:00", place: "  Yaya Centre ", reason: "" };

  it("sends Nairobi time as UTC and the place trimmed", () => {
    expect(viewingBody("confirm", "svw_01", f, now)).toEqual({ body: { id: "svw_01", action: "confirm", scheduled_at: "2026-12-10T07:00:00.000Z", place: "Yaya Centre" } });
  });

  it("refuses a missing, bad, seconds-bearing or passed time and a short place, never throwing", () => {
    for (const at of ["", "nonsense", "2026-12-10T10:00:30", "2026-13-40T10:00"]) {
      expect(viewingBody("confirm", "svw_01", { ...f, at }, now)).toEqual({ error: "Pick a time and say where to meet." });
    }
    expect(viewingBody("confirm", "svw_01", { ...f, place: " a " }, now)).toEqual({ error: "Pick a time and say where to meet." });
    expect(viewingBody("confirm", "svw_01", { ...f, at: "2026-12-07T12:00" }, now)).toEqual({ error: "Pick a time that hasn't passed yet." });
  });

  it("needs a reason to decline, none to cancel", () => {
    expect(viewingBody("decline", "svw_01", { ...f, reason: " x " }, now)).toEqual({ error: "Tell the buyer why, in a few words." });
    expect(viewingBody("decline", "svw_01", { ...f, reason: " Sold already " }, now)).toEqual({ body: { id: "svw_01", action: "decline", reason: "Sold already" } });
    expect(viewingBody("cancel", "svw_01", { ...f, reason: "  " }, now)).toEqual({ body: { id: "svw_01", action: "cancel", reason: null } });
  });

  it("starts the confirm sheet at the asked-for day and the slot's hour", () => {
    expect(confirmDefault({ preferred_day: "2026-12-10", preferred_slot: "morning" })).toBe("2026-12-10T10:00");
    expect(confirmDefault({ preferred_day: "2026-12-10", preferred_slot: "afternoon" })).toBe("2026-12-10T14:00");
    expect(confirmDefault({ preferred_day: "2026-12-10", preferred_slot: "evening" })).toBe("2026-12-10T17:00");
  });
});

describe("lines", () => {
  it("words every earlier request without claiming a viewing took place", () => {
    expect(pastLine(viewing({ status: "declined", decline_reason: "Busy" }))).toBe("You declined: Busy");
    expect(pastLine(viewing({ status: "declined" }))).toBe("You declined.");
    expect(pastLine(viewing({ status: "lapsed" }))).toBe("Not answered within 7 days, so it closed.");
    expect(pastLine(viewing({ status: "cancelled", cancelled_by: "buyer" }))).toBe("The buyer cancelled.");
    expect(pastLine(viewing({ status: "cancelled", cancelled_by: "seller" }))).toBe("You cancelled.");
    expect(pastLine(viewing({ status: "cancelled", cancelled_by: "system" }))).toBe("Closed when the listing came down.");
    expect(pastLine(viewing({ status: "done" }))).toBe("Closed.");
    expect(pastLine(viewing({ status: "done", seller_answer: "available" }))).toBe("Closed. You said it's still available.");
    expect(pastLine(viewing({ status: "done", scheduled_at: "2027-01-05T07:00:00Z", seller_answer: "sold" }))).toMatch(/^Set for .+\. You said you sold it to them\.$/);
  });

  it("words the buyer's answer and the seller's toast", () => {
    expect(buyerAnswerWords(viewing({ buyer_answer: "bought" }))).toBe("They say they bought it.");
    expect(buyerAnswerWords(viewing({ buyer_answer: "deciding" }))).toBe("They're still deciding.");
    expect(buyerAnswerWords(viewing({ buyer_answer: "not_bought" }))).toBe("They say they didn't buy it.");
    expect(buyerAnswerWords(viewing())).toBe("");
    expect(sellerAnswerWords("sold", viewing(), true)).toBe("Sale recorded. Congratulations.");
    expect(sellerAnswerWords("available", viewing(), true)).toBe("Thanks. It stays for sale.");
    expect(sellerAnswerWords("available", viewing(), false)).toBe("Thanks. Your answer is saved.");
    expect(sellerAnswerWords("available", viewing({ buyer_answer: "bought" }), true)).toBe("Thanks. Your answer is saved.");
  });

  it("words the recorded sale, naming no one it doesn't know", () => {
    const sale = (over: Partial<ListingSale> = {}): ListingSale => ({
      id: "srec_01",
      status: "recorded",
      source: "seller_marked",
      buyer_name: null,
      disputed_by: null,
      created_at: "2026-12-07T09:00:00Z",
      ...over,
    });
    expect(saleRecordWords(sale()).title).toBe("Sold");
    expect(saleRecordWords(sale({ buyer_name: "Otieno" })).title).toBe("Sold to Otieno");
    expect(saleRecordWords(sale({ source: "buyer_answered" })).body).toMatch(/, from the buyer's answer\.$/);
    expect(saleRecordWords(sale({ status: "disputed" }))).toMatchObject({ held: true, title: "On hold: you and the buyer answered differently" });
    const html = renderToStaticMarkup(createElement(SaleRecordNote, { sale: sale({ status: "disputed" }) }));
    expect(html).toContain('role="status"');
    expect(html).not.toContain('role="alert"');
    expect(html).toContain("m-vh-note--held");
    expectClean(html);
    expectClean(renderToStaticMarkup(createElement(SaleRecordNote, { sale: sale({ buyer_name: "Otieno" }) })));
  });
});

describe("ViewingRow", () => {
  const render = (v: SaleViewing, canAnswer = true) => renderToStaticMarkup(createElement(ViewingRow, { v, canAnswer, onOpen: () => {} }));

  it("shows no phone on a waiting request, and Confirm only while live", () => {
    const html = render(viewing({ buyer: { name: "Otieno", phone: "+254712345678" } }));
    expect(html).not.toContain("tel:");
    expect(html).toContain("Confirm a time");
    expect(html).toContain("Decline");
    expect(render(viewing(), false)).not.toContain("Confirm a time");
    expect(text(html)).not.toMatch(UNBACKED);
  });

  it("gives the number and Cancel once confirmed", () => {
    const html = render(viewing({ status: "confirmed", scheduled_at: "2026-12-10T07:00:00Z", place: "Yaya Centre", buyer: { name: "Otieno", phone: "+254712345678" } }));
    expect(html).toContain('href="tel:+254712345678"');
    expect(html).toContain("Cancel viewing");
    expect(html).not.toContain("Decline");
    expect(text(html)).not.toMatch(UNBACKED);
  });
});

describe("SoldPicker", () => {
  it("offers the buyers who had a confirmed or passed viewing, then Someone else", () => {
    const rows = [viewing({ id: "a", buyer: { name: "A", phone: null } }), viewing({ id: "b", status: "confirmed", buyer: { name: "B", phone: null } }), viewing({ id: "c", status: "done", buyer: { name: "C", phone: null } })];
    expect(soldOptions(rows)).toEqual([
      { value: "b", label: "B" },
      { value: "c", label: "C" },
      { value: SOMEONE_ELSE, label: "Someone else" },
    ]);
    const html = renderToStaticMarkup(createElement(SoldPicker, { rows, value: "", onChange: () => {} }));
    expect(html).toContain("Who bought it?");
    expectClean(html);
  });
});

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

describe("SaleViewings", () => {
  const render = (rows: SaleViewing[], sellable = true) =>
    renderWith(createElement(SaleViewings, { listingId: "sal_01", viewingArea: "Westlands", canAnswer: true, sellable, flash: () => {} }), [
      [["sale-viewings", "sal_01"], { data: rows }],
      [["sale-record", "sal_01"], { sale: null }],
    ]);

  it("words the empty list in clean copy", () => {
    const html = render([]);
    expect(html).toContain("No requests yet.");
    expectClean(html);
  });

  it("asks whether a passed viewing's buyer bought it", () => {
    const html = render([viewing({ status: "done", scheduled_at: "2026-12-05T07:00:00Z", buyer_answer: "bought" })]);
    expect(text(html)).toContain("Did you sell it to Otieno?");
    expect(text(html)).toContain("They say they bought it.");
    expect(html).toContain("Yes, sold to them");
    expect(html).toContain("Still available");
    expectClean(html);
  });

  it("sets the confirm sheet's earliest time to now in Nairobi", () => {
    expect(nairobiNowLocal(new Date("2026-12-07T21:30:00Z"))).toBe("2026-12-08T00:30");
  });
});
