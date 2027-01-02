import { nairobiDeadline } from "@cral/types";
import { describe, expect, it } from "vitest";
import type { BookingRow } from "../../modules/bookings/db-types.js";
import { holdOf, papersDeadline, payDeadline } from "../booking-hold.js";

/** How long a hold lasts (hire safety HS3). Times are UTC. */

const d = (s: string) => new Date(s.replace("Z", ":00Z"));

describe("the deadlines", () => {
  it("gives 12 hours to pay, less when pickup is sooner, never under 1", () => {
    expect(payDeadline(d("2027-01-04T10:00Z"), d("2027-01-08T06:00Z"))).toEqual(d("2027-01-04T22:00Z"));
    expect(payDeadline(d("2027-01-04T20:00Z"), d("2027-01-05T06:00Z"))).toEqual(d("2027-01-05T06:00Z"));
    // Same day: the pickup is stored as 09:00 Nairobi, already gone.
    expect(payDeadline(d("2027-01-04T12:00Z"), d("2027-01-04T06:00Z"))).toEqual(d("2027-01-04T13:00Z"));
  });

  it("gives 24 hours for papers, or until the hire ends", () => {
    expect(papersDeadline(d("2027-01-04T10:00Z"), d("2027-01-09T15:00Z"))).toEqual(d("2027-01-05T10:00Z"));
    expect(papersDeadline(d("2027-01-04T10:00Z"), d("2027-01-04T15:00Z"))).toEqual(d("2027-01-04T15:00Z"));
  });

  it("writes a deadline in Nairobi time", () => {
    expect(nairobiDeadline(d("2027-01-07T15:40Z"))).toBe("Thu 6:40 pm");
    expect(nairobiDeadline(d("2027-01-07T21:05Z"))).toBe("Fri 12:05 am");
    expect(nairobiDeadline(d("2027-01-07T09:00Z"))).toBe("Thu 12:00 pm");
  });
});

describe("holdOf", () => {
  const row = (o: Partial<BookingRow>) =>
    ({ status: "confirmed", hold_step: "pay", hold_due_at: d("2027-01-04T22:00Z"), ...o }) as BookingRow;

  it("is the step and deadline of an accepted booking, and nothing else", () => {
    expect(holdOf(row({}))).toEqual({ step: "pay", due_at: "2027-01-04T22:00:00.000Z" });
    expect(holdOf(row({ hold_step: null, hold_due_at: null }))).toBeNull();
    expect(holdOf(row({ status: "expired" }))).toBeNull();
    expect(holdOf(row({ status: "cancelled" }))).toBeNull();
  });
});
