import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { BookingRows } from "../../components/bookings/BookingRows.js";
import { PayCard } from "../../components/bookings/PayCard.js";
import type { BookingDetail, BookingSummary } from "../bookings-api.js";
import { answerBy, bookingStatus, canRate, dateSpan, handoverStep, holdLine, nextAction, papersLine, payLines, payoutMethodLabel, ratingWords, rowSubject } from "../booking-view.js";

/**
 * Phase 7 M2, the merchant's Bookings and Jobs on v2: shilling amounts
 * only (no commission percentage, no deposit), a quote request never shows
 * a zero, driver-only jobs read as jobs, the handover's code step is the
 * same rule as before, and no papers claim without the API's fact.
 */

const kes = (amount: number) => ({ amount, currency: "KES" });
const NOW = new Date("2026-12-07T09:00:00Z"); // 12:00 in Nairobi

const summary = (over: Partial<BookingSummary> = {}): BookingSummary => ({
  id: "bkg_01",
  ref: "H-4F2K",
  status: "confirmed",
  hirer_name: "Wanjiru K.",
  hirer_rating: null,
  hirer_is_corporate: false,
  vehicle_registration: "KDA 123A",
  vehicle_make: "Toyota",
  vehicle_model: "Axio",
  vehicle_type: "Saloon",
  vehicle_year: "2016",
  vehicle_chauffeured: false,
  vehicle_pickup_address: null,
  driver: null,
  hire_car_details: null,
  subject_label: "Toyota Axio · KDA 123A",
  has_linked_booking: false,
  pickup_at: "2026-12-09T07:00:00Z",
  dropoff_at: "2026-12-12T07:00:00Z",
  merchant_net: kes(1_062_500),
  requested_at: "2026-12-06T07:00:00Z",
  response_due_at: null,
  ...over,
});

const detail = (over: Partial<BookingDetail> = {}): BookingDetail => ({
  ...summary(),
  payment_state: "paid",
  payment_required: true,
  hold: null,
  dates_held: null,
  close_reason: null,
  late_fee_applies: true,
  gross: kes(1_250_000),
  commission: kes(187_500),
  cancellation_fee: null,
  refund: null,
  pickup_location: "Westlands",
  dropoff_location: "Westlands",
  route: null,
  cargo: null,
  quote: null,
  note_from_hirer: null,
  payout_method: "mpesa",
  payout_detail: "0712 *** 678",
  payout_account_name: "Kamau Motors",
  has_pickup_condition_photos: false,
  rating_open_until: null,
  events: [],
  ...over,
});

function expectSafe(html: string) {
  const text = html.replace(/<[^>]+>/g, " ");
  expect(text).not.toContain("%");
  expect(text.toLowerCase()).not.toContain("deposit");
  for (const ch of ["–", "—", "…"]) expect(text).not.toContain(ch);
}

describe("bookingStatus", () => {
  it("is glyph + word on the five tones", () => {
    expect(bookingStatus("requested")).toEqual({ tone: "pending", label: "New request" });
    expect(bookingStatus("quote_requested")).toEqual({ tone: "pending", label: "Needs a price" });
    expect(bookingStatus("quoted")).toEqual({ tone: "review", label: "Price sent" });
    expect(bookingStatus("active")).toEqual({ tone: "verified", label: "On hire" });
    expect(bookingStatus("cancelled").tone).toBe("rejected");
  });
});

describe("dates in Nairobi", () => {
  it("spans a hire", () => {
    expect(dateSpan("2026-12-09T07:00:00Z", "2026-12-12T07:00:00Z")).toBe("9 - 12 Dec");
    expect(dateSpan("2026-12-28T07:00:00Z", "2027-01-02T07:00:00Z")).toBe("28 Dec - 2 Jan");
    // 22:00 UTC is the next Nairobi day.
    expect(dateSpan("2026-12-08T22:00:00Z", "2026-12-09T10:00:00Z")).toBe("9 Dec");
  });
  it("says when to answer by", () => {
    expect(answerBy("2026-12-07T11:00:00Z", NOW)).toBe("Answer by 14:00 today");
    expect(answerBy("2026-12-08T05:30:00Z", NOW)).toBe("Answer by 08:30 tomorrow");
    expect(answerBy("2026-12-09T09:00:00Z", NOW)).toBe("Answer by Wed 9 Dec, 12:00");
  });
});

describe("nextAction", () => {
  it("is one primary per status", () => {
    expect(nextAction(detail({ status: "requested" }), NOW)?.label).toBe("Accept booking");
    expect(nextAction(detail({ status: "quote_requested" }), NOW)?.label).toBe("Send a price");
    expect(nextAction(detail({ status: "confirmed" }), NOW)).toEqual({ kind: "pickup", label: "Start the hire" });
    expect(nextAction(detail({ status: "active" }), NOW)).toEqual({ kind: "return", label: "Mark returned" });
    expect(nextAction(detail({ status: "quoted" }), NOW)).toBeNull();
    expect(nextAction(detail({ status: "cancelled" }), NOW)).toBeNull();
  });
  it("reads as a job for a driver-only booking", () => {
    const job = { vehicle_registration: null };
    expect(nextAction(detail({ ...job, status: "requested" }), NOW)?.label).toBe("Accept job");
    expect(nextAction(detail({ ...job, status: "confirmed" }), NOW)?.label).toBe("Start the job");
    expect(nextAction(detail({ ...job, status: "active" }), NOW)?.label).toBe("Mark the job done");
  });
  it("offers a rating only while open and not yet given", () => {
    const open = detail({ status: "completed", rating_open_until: "2026-12-20T00:00:00Z" });
    expect(nextAction(open, NOW)?.kind).toBe("rate");
    expect(canRate({ ...open, events: [{ kind: "rated", label: "Rated", body: null, tone: "grey", actor_type: "merchant", occurred_at: "2026-12-06T00:00:00Z" }] }, NOW)).toBe(false);
    expect(canRate({ ...open, rating_open_until: "2026-12-01T00:00:00Z" }, NOW)).toBe(false);
  });
});

describe("holding the dates (HS5)", () => {
  // Wednesday 6 January 2027, 3 pm in Nairobi.
  const now = new Date("2027-01-06T12:00:00Z");
  const papers = detail({ payment_state: "unpaid", hold: { step: "papers", due_at: "2027-01-07T06:00:00Z" } });
  const pay = detail({ payment_state: "unpaid", hold: { step: "pay", due_at: "2027-01-07T15:40:00Z" } });
  const paid = detail();
  const waiting = detail({ status: "requested", payment_state: "unpaid", dates_held: { until: "2027-01-07T15:40:00Z" } });
  const confirmedUnpaid = detail({ payment_state: "unpaid" });

  it("says where the dates and the money stand", () => {
    expect(holdLine(papers, now)).toBe("Dates held. CRAL is checking the renter's papers (until Thu 9:00 am).");
    expect(holdLine(pay, now)).toBe("Waiting for payment until Thu 6:40 pm.");
    expect(holdLine(paid, now)).toBe("Paid.");
    expect(holdLine(waiting, now)).toBe("Held for another renter until Thu 6:40 pm.");
    expect(holdLine({ ...waiting, dates_held: { until: null } }, now)).toBe("Another renter has these dates.");
    expect(holdLine(pay, new Date("2027-01-07T15:40:00Z"))).toBe("The time is up. The dates are being released.");
    expect(holdLine({ ...confirmedUnpaid, payment_required: false }, now)).toBe("Not paid yet.");
    expect(holdLine(detail({ status: "expired", payment_state: "unpaid", close_reason: "not_paid" }), now)).toMatch(/didn't pay in time/);
    expect(holdLine(detail({ status: "requested", payment_state: "unpaid" }), now)).toBeNull();
    expect(holdLine(detail({ status: "completed" }), now)).toBeNull();
  });
  it("starts a hire only once it is paid, unless payment isn't required", () => {
    expect(nextAction(confirmedUnpaid, now)).toBeNull();
    expect(nextAction({ ...confirmedUnpaid, payment_state: "pending" }, now)).toBeNull();
    expect(nextAction(paid, now)).toEqual({ kind: "pickup", label: "Start the hire" });
    expect(nextAction({ ...confirmedUnpaid, payment_required: false }, now)).toEqual({ kind: "pickup", label: "Start the hire" });
  });
  it("has nothing to accept or price while another renter has the dates", () => {
    expect(nextAction(waiting, now)).toBeNull();
    expect(nextAction({ ...waiting, status: "quote_requested" }, now)).toBeNull();
  });
});

describe("handoverStep (unchanged rule)", () => {
  it("asks for the code on a pickup until it is verified; a return has none", () => {
    expect(handoverStep(null)).toBe("opening");
    expect(handoverStep({ state: "otp_sent", required: ["otp"] })).toBe("code");
    expect(handoverStep({ state: "created", required: ["otp"] })).toBe("code");
    expect(handoverStep({ state: "otp_verified", required: ["otp"] })).toBe("check");
    expect(handoverStep({ state: "created", required: [] })).toBe("check");
  });
});

describe("papersLine", () => {
  it("claims nothing without the fact", () => {
    expect(papersLine(undefined, "confirmed", true)).toBeNull();
    expect(papersLine({ id_verified: true }, "completed", true)).toBeNull();
    expect(papersLine({ id_verified: true }, "active", true)).toBeNull();
  });
  it("says cleared only when the API says so", () => {
    expect(papersLine({ id_verified: true }, "confirmed", true)).toBe("Papers cleared by CRAL.");
    expect(papersLine({ id_verified: false }, "confirmed", true)).toContain("keys can't change hands");
    expect(papersLine({ id_verified: false }, "requested", false)).toContain("job can't start");
  });
});

describe("money", () => {
  it("lists the API's own shilling amounts", () => {
    const pay = payLines(detail({ cancellation_fee: kes(312_500), refund: kes(937_500) }));
    expect(pay?.lines.map((l) => [l.label, l.cents])).toEqual([
      ["Booking value", 1_250_000],
      ["CRAL commission", 187_500],
      ["Late cancellation fee", 312_500],
      ["Refunded to the hirer", 937_500],
    ]);
    expect(pay?.keepCents).toBe(1_062_500);
  });
  it("has no lines before a quote request is priced", () => {
    expect(payLines(detail({ status: "quote_requested", gross: kes(0), commission: kes(0), merchant_net: kes(0) }))).toBeNull();
  });
  it("labels the payout method and ratings plainly", () => {
    expect(payoutMethodLabel("mpesa")).toBe("M-Pesa");
    expect(ratingWords(null)).toBeNull();
    expect(ratingWords({ average: 4.56, count: 12 })).toBe("4.6 from 12 ratings");
  });
});

const rows = (r: BookingSummary[]) => renderToStaticMarkup(createElement(MemoryRouter, null, createElement(BookingRows, { rows: r })));

describe("BookingRows markup", () => {
  it("links each row, shows net shillings, no % or deposit", () => {
    const html = rows([summary(), summary({ id: "bkg_02", status: "requested", hirer_is_corporate: true })]);
    expectSafe(html);
    expect(html).toContain('href="/bookings/bkg_01"');
    expect(html).toContain("10,625");
    expect(html).toContain("you keep");
    expect(html).toContain("Company");
  });
  it("a quote request says Price it, never KES 0", () => {
    const html = rows([summary({ status: "quote_requested", merchant_net: kes(0) })]);
    expect(html).toContain("Price it");
    expect(html).not.toContain("KES 0");
  });
  it("a driver-only job names the driver, not a vehicle", () => {
    const subject = { vehicle_registration: null, vehicle_make: null, vehicle_model: null, driver: { full_name: "Otieno" } };
    expect(rowSubject(subject)).toBe("Otieno - hirer's own car");
    const html = rows([summary({ ...subject, driver: { id: "drv_1", full_name: "Otieno" } })]);
    expect(html.toLowerCase()).not.toContain("vehicle");
    expectSafe(html);
  });
});

describe("PayCard markup", () => {
  it("shows amounts, the commission as an amount, never a % or deposit", () => {
    const html = renderToStaticMarkup(createElement(PayCard, { b: detail() }));
    expectSafe(html);
    expect(html).toContain("CRAL commission");
    expect(html).toContain("1,875");
    expect(html).toContain("You keep");
  });
  it("a quote request is not priced yet", () => {
    const html = renderToStaticMarkup(createElement(PayCard, { b: detail({ status: "quote_requested" }) }));
    expect(html).toContain("Nothing is priced yet");
    expect(html).not.toContain("KES");
  });
});
