import { describe, expect, it } from "vitest";
import { OBJECTS, mixNewest, objectFor, sentenceHref } from "../home-search.js";

/** Home v3: the sentence lands on the page that serves it, with the keys that page reads. */
describe("sentenceHref", () => {
  it.each([
    ["car", "/hire?type=cars"],
    ["truck", "/hire?type=trucks"],
    ["machine", "/hire?type=machinery"],
    ["driver", "/drivers"],
  ])("hire %s, any county", (value, want) => expect(sentenceHref(objectFor("hire", value), "")).toBe(want));

  it("carries the county, escaped", () => {
    expect(sentenceHref(objectFor("hire", "car"), "Homa Bay")).toBe("/hire?type=cars&county=Homa%20Bay");
    expect(sentenceHref(objectFor("hire", "driver"), "Nairobi")).toBe("/drivers?county=Nairobi");
    expect(sentenceHref(objectFor("buy", "car"), "Kiambu")).toBe("/buy?county=Kiambu");
  });

  it("sell: the merchant sign-up with selling picked, whatever the county", () =>
    expect(sentenceHref(objectFor("sell", "car"), "Nairobi")).toMatch(/\/create-account\?offer=selling$/));

  it("an object the verb doesn't offer falls back to its first", () => {
    expect(objectFor("buy", "truck")).toBe(OBJECTS.buy[0]);
    expect(objectFor("hire", "truck").cta).toBe("Get truck quotes");
  });
});

describe("mixNewest", () => {
  const rows = (prefix: string, days: number[]) => days.map((d) => ({ id: `${prefix}${d}`, at: `2026-12-0${d}T08:00:00.000Z` }));
  const ids = (a: ReturnType<typeof rows>, b: ReturnType<typeof rows>) => mixNewest(a, b, 4).map((x) => x.id);

  it("gives each list half, newest first", () =>
    expect(ids(rows("h", [1, 2, 3]), rows("s", [6, 7, 8, 9]))).toEqual(["s9", "s8", "h3", "h2"]));

  it("a short list leaves its places to the other, either way round", () => {
    expect(ids(rows("h", [5]), rows("s", [6, 7, 8, 9]))).toEqual(["s9", "s8", "s7", "h5"]);
    expect(ids(rows("h", [1, 2, 3, 4]), rows("s", [9]))).toEqual(["s9", "h4", "h3", "h2"]);
  });

  it("one list alone fills the row", () => {
    expect(ids([], rows("s", [1, 2, 3, 4]))).toEqual(["s4", "s3", "s2", "s1"]);
    expect(ids(rows("h", [1, 2]), [])).toEqual(["h2", "h1"]);
  });
});
