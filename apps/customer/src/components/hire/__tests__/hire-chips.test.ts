import { describe, expect, it } from "vitest";
import { countyChips, pickCounty, typeChipHref, windowQuery, withCounty } from "../hire-chips.js";

/**
 * Phase 7 C1: the `/hire` chips map to the search API's existing params
 * (`county`, `type` -> `group`, `from`/`to`), and change nothing else.
 */
describe("county chips", () => {
  it("set only county", () =>
    expect(withCounty(new URLSearchParams("type=cars&from=2026-12-10&to=2026-12-11&seats_min=5"), "Nairobi").toString()).toBe(
      "type=cars&from=2026-12-10&to=2026-12-11&seats_min=5&county=Nairobi",
    ));

  it("tapping the selected county clears it", () =>
    expect(withCounty(new URLSearchParams("county=Nairobi&type=cars"), "Nairobi").toString()).toBe("type=cars"));

  it("a different county replaces the first", () =>
    expect(withCounty(new URLSearchParams("county=Nairobi"), "Kiambu").get("county")).toBe("Kiambu"));

  it("the All counties list sets, never clears, the county it shows as picked", () =>
    expect(pickCounty(new URLSearchParams("county=Nairobi&type=cars"), "Nairobi").toString()).toBe("county=Nairobi&type=cars"));

  it("keep the selected county visible", () =>
    expect(countyChips(["Nairobi", "Mombasa", "Kiambu", "Nakuru", "Kisumu", "Machakos", "Kajiado"], "Kajiado")).toEqual([
      "Kajiado",
      "Nairobi",
      "Mombasa",
      "Kiambu",
      "Nakuru",
      "Kisumu",
      "Machakos",
    ]));
});

describe("type chips", () => {
  it("keep county and dates, drop type-only filters", () =>
    expect(
      typeChipHref("cars", "trucks", new URLSearchParams("type=cars&county=Nairobi&from=2026-12-10&to=2026-12-11&seats_min=5")),
    ).toBe("/hire?type=trucks&county=Nairobi&from=2026-12-10&to=2026-12-11"));

  it("tapping the selected type goes back to All", () =>
    expect(typeChipHref("trucks", "trucks", new URLSearchParams("type=trucks&county=Kiambu"))).toBe("/hire?county=Kiambu"));
});

describe("windowQuery", () => {
  it("sends the API's own keys", () =>
    expect(windowQuery(new URLSearchParams("county=Nairobi&from=2026-12-10&to=2026-12-11"))).toEqual({
      county: "Nairobi",
      from: "2026-12-10",
      to: "2026-12-11",
    }));

  it("sends a date only as a pair", () => expect(windowQuery(new URLSearchParams("from=2026-12-10"))).toEqual({}));
});
