import { describe, expect, it } from "vitest";
import { holdView, pickupLine, type HoldSubject } from "../hold-view.js";
import type { BookingVehicle } from "../bookings-api.js";

/** Hire safety HS4: what the trip page says about the dates, and about the money. */

// Thursday 7 January 2027, 3 pm in Nairobi.
const now = new Date("2027-01-07T12:00:00Z");
const base: HoldSubject = {
  status: "confirmed",
  hold: null,
  dates_held: false,
  close_reason: null,
  money_back: "none",
  decline_reason_code: null,
};
const papers: HoldSubject = { ...base, hold: { step: "papers", due_at: "2027-01-08T06:00:00.000Z" } };
const pay: HoldSubject = { ...base, hold: { step: "pay", due_at: "2027-01-07T15:40:00.000Z" } };
const payPastDue: HoldSubject = { ...base, hold: { step: "pay", due_at: "2027-01-07T11:59:00.000Z" } };
const releasedUnpaid: HoldSubject = { ...base, status: "expired", close_reason: "not_paid" };
const releasedChecking: HoldSubject = { ...releasedUnpaid, money_back: "checking" };
const waiting: HoldSubject = { ...base, status: "requested", dates_held: true };

describe("holdView", () => {
  it("held: says so, and by when", () => {
    expect(holdView(papers, now)!.title).toBe("Dates held for you");
    expect(holdView(papers, now)!.body).toContain("until Fri 9:00 am");
    expect(holdView(papers, now)!.canPay).toBe(false);
    expect(holdView(pay, now)!.body).toBe("Pay by Thu 6:40 pm or the dates are released.");
    expect(holdView(pay, now)!.canPay).toBe(true);
    expect(holdView(payPastDue, now)!.canPay).toBe(false);
  });

  it("released: why, and 'Nothing was charged' only when that is so", () => {
    expect(holdView(releasedUnpaid, now)!.body).toBe(
      "These dates were released because payment didn't arrive in time. Nothing was charged.",
    );
    expect(holdView(releasedChecking, now)!.body).not.toContain("Nothing was charged");
    for (const money_back of ["on_its_way", "sent", "problem"] as const) {
      expect(holdView({ ...releasedUnpaid, money_back }, now)!.body).not.toContain("Nothing was charged");
    }
    expect(holdView({ ...releasedUnpaid, close_reason: "papers_not_cleared" }, now)!.body).toContain("your papers weren't cleared in time");
  });

  it("waiting behind another renter, or beaten by one", () => {
    expect(holdView(waiting, now)!.body).toContain("Someone else has these dates for now");
    expect(holdView({ ...base, status: "declined", decline_reason_code: "dates_taken" }, now)!.title).toBe("Dates taken");
  });

  it("says nothing on a paid booking, an ordinary request or an ordinary decline", () => {
    expect(holdView(base, now)).toBeNull();
    expect(holdView({ ...base, status: "requested" }, now)).toBeNull();
    expect(holdView({ ...base, status: "declined", decline_reason_code: "not_free" }, now)).toBeNull();
    expect(holdView({ ...base, status: "expired" }, now)).toBeNull();
  });
});

describe("pickupLine", () => {
  const car = { category: "sedan", county: "Nairobi" } as BookingVehicle;
  it("is the address once paid, or where to ask", () => {
    expect(pickupLine({ vehicle: car, pickup_address: null }, false)).toBeNull();
    expect(pickupLine({ vehicle: car, pickup_address: "17 Ndemi Road, Kilimani" }, true)).toBe("17 Ndemi Road, Kilimani");
    expect(pickupLine({ vehicle: car, pickup_address: null }, true)).toBe("Nairobi. Contact CRAL support for the exact place.");
  });
  it("is nothing for a truck or a driver alone", () => {
    expect(pickupLine({ vehicle: { ...car, category: "truck" }, pickup_address: null }, true)).toBeNull();
    expect(pickupLine({ vehicle: null, pickup_address: null }, true)).toBeNull();
  });
});
