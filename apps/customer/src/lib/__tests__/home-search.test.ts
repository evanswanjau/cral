import { describe, expect, it } from "vitest";
import { HOME_ORDER, HOME_SERVICES, addDays, homeSearchHref } from "../home-search.js";

/**
 * Phase 7 C1: each Home tab's Search lands on the page that serves it,
 * with the exact keys that page reads (`/hire`, `/drivers`, `/buy`).
 */
describe("homeSearchHref", () => {
  it("cars: county and a full window", () =>
    expect(homeSearchHref("cars", { where: "Nairobi", from: "2026-12-10", until: "2026-12-12" })).toBe(
      "/hire?type=cars&county=Nairobi&from=2026-12-10&to=2026-12-12",
    ));

  it("cars: a lone date is dropped", () => expect(homeSearchHref("cars", { from: "2026-12-10" })).toBe("/hire?type=cars"));

  it("trucks: load from is county, deliver to is to_county, no dates", () =>
    expect(homeSearchHref("trucks", { pickup: "Kiambu", drop: "Mombasa", from: "2026-12-10" })).toBe(
      "/hire?type=trucks&county=Kiambu&to_county=Mombasa",
    ));

  it("machinery: machine type and window", () =>
    expect(
      homeSearchHref("machinery", { where: "Nakuru", machine: "excavator", from: "2026-12-10", until: "2026-12-11" }),
    ).toBe("/hire?type=machinery&county=Nakuru&from=2026-12-10&to=2026-12-11&machine_type=excavator"));

  it("drivers: For 3 days ends two days after From, across a year end", () =>
    expect(homeSearchHref("drivers", { where: "Nairobi", from: "2026-12-30", days: "3" })).toBe(
      "/drivers?county=Nairobi&from=2026-12-30&to=2027-01-01",
    ));

  it("drivers: For 1 day ends the day it starts", () =>
    expect(homeSearchHref("drivers", { from: "2026-12-10", days: "1" })).toBe("/drivers?from=2026-12-10&to=2026-12-10"));

  it("drivers: For left at its first option is one day", () =>
    expect(homeSearchHref("drivers", { from: "2026-12-10" })).toBe("/drivers?from=2026-12-10&to=2026-12-10"));

  it("drivers: For without From sends no dates", () => expect(homeSearchHref("drivers", { days: "7" })).toBe("/drivers"));

  it("buy: make and budget band", () =>
    expect(homeSearchHref("buy", { make: "Toyota", budget: "1-2m" })).toBe("/buy?make=Toyota&price=1-2m"));

  it("sell: the merchant sign-up with selling picked", () =>
    expect(homeSearchHref("sell", {})).toMatch(/\/create-account\?offer=selling$/));

  it("keeps the preview's six tabs in order", () =>
    expect(HOME_ORDER.map((s) => HOME_SERVICES[s].tab)).toEqual([
      "Cars",
      "Trucks",
      "Machinery",
      "Drivers",
      "Buy a car",
      "Sell your car",
    ]));
});

describe("addDays", () => {
  it("crosses a month end", () => expect(addDays("2026-02-28", 1)).toBe("2026-03-01"));
});
