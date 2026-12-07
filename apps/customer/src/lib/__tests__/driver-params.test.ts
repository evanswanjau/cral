import { describe, expect, it } from "vitest";
import {
  DEFAULT_END,
  DEFAULT_START,
  driverRequestBody,
  driverWindow,
  parseDriverParams,
  windowProblem,
  withSort,
  withUnit,
} from "../driver-params.js";

/** Phase 7 C4: one window for the list, the driver's quote and the request. */

const q = (s: string) => new URLSearchParams(s);
const TODAY = "2026-12-10";

describe("parseDriverParams", () => {
  it("reads the search's keys", () => {
    expect(parseDriverParams(q("unit=hour&from=2026-12-12&start=08:30&end=12:00"), TODAY)).toEqual({
      unit: "hour",
      from: "2026-12-12",
      to: "",
      start: "08:30",
      end: "12:00",
    });
  });
  it("drops a past day, a mangled day and a last day before the first", () => {
    expect(parseDriverParams(q("from=2026-12-01&to=2026-12-12"), TODAY)).toMatchObject({ from: "", to: "2026-12-12" });
    expect(parseDriverParams(q("to=2026-12-01"), TODAY).to).toBe("");
    expect(parseDriverParams(q("from=12/12/2026"), TODAY).from).toBe("");
    expect(parseDriverParams(q("from=2026-12-12&to=2026-12-11"), TODAY)).toMatchObject({ from: "2026-12-12", to: "" });
  });
  it("a last day picked first is kept, with no window until the first", () => {
    const c = parseDriverParams(q("to=2026-12-14"), TODAY);
    expect(c).toMatchObject({ from: "", to: "2026-12-14" });
    expect(driverWindow(c)).toBeNull();
    expect(windowProblem(c)).toBe("Pick your dates.");
  });
  it("a bad time is the default", () => {
    expect(parseDriverParams(q("start=25:00&end=noon"), TODAY)).toMatchObject({ start: DEFAULT_START, end: DEFAULT_END });
  });
  it("a unit the driver doesn't offer (an old link) becomes their first rate", () => {
    expect(parseDriverParams(q("unit=hour"), TODAY, ["day", "trip"]).unit).toBe("day");
    expect(parseDriverParams(q(""), TODAY, ["trip"]).unit).toBe("trip");
    expect(parseDriverParams(q("unit=trip"), TODAY, ["day", "trip"]).unit).toBe("trip");
  });
  it("an unknown or missing unit on the search is any rate, and nothing is filled in", () => {
    expect(parseDriverParams(q("unit=week"), TODAY).unit).toBe("");
    expect(parseDriverParams(q(""), TODAY)).toMatchObject({ unit: "", from: "", to: "" });
  });
  it("on the driver's page: one day when only the first is set, the earliest day when none", () => {
    expect(parseDriverParams(q("unit=hour&from=2026-12-12"), TODAY, ["day"])).toMatchObject({ unit: "day", from: "2026-12-12", to: "2026-12-12" });
    expect(parseDriverParams(q(""), TODAY, ["day", "hour"])).toMatchObject({ unit: "day", from: TODAY, to: TODAY });
    expect(parseDriverParams(q(""), TODAY, ["hour"])).toMatchObject({ unit: "hour", from: TODAY, to: "" });
  });
});

describe("driverWindow", () => {
  it("by the day: 09:00 first day to 17:00 last day, Nairobi", () => {
    expect(driverWindow({ unit: "day", from: "2026-12-12", to: "2026-12-14", start: "09:00", end: "13:00" })).toEqual({
      pickup_at: "2026-12-12T06:00:00.000Z",
      dropoff_at: "2026-12-14T14:00:00.000Z",
    });
  });
  it("any rate reads the dates as days", () => {
    expect(driverWindow({ unit: "", from: "2026-12-12", to: "2026-12-12", start: "09:00", end: "13:00" })).toEqual({
      pickup_at: "2026-12-12T06:00:00.000Z",
      dropoff_at: "2026-12-12T14:00:00.000Z",
    });
  });
  it("a driver day ends at 17:00, not a car's 18:00", () => {
    expect(driverWindow({ unit: "day", from: "2026-12-10", to: "2026-12-10", start: "09:00", end: "13:00" })).toEqual({
      pickup_at: "2026-12-10T06:00:00.000Z",
      dropoff_at: "2026-12-10T14:00:00.000Z",
    });
  });
  it("by the hour or trip: one day between the times", () => {
    expect(driverWindow({ unit: "hour", from: "2026-12-12", to: "", start: "08:30", end: "13:00" })).toEqual({
      pickup_at: "2026-12-12T05:30:00.000Z",
      dropoff_at: "2026-12-12T10:00:00.000Z",
    });
  });
  it("no window, and a reason, until it is complete and in order", () => {
    const back = { unit: "trip" as const, from: "2026-12-12", to: "", start: "13:00", end: "09:00" };
    expect(driverWindow(back)).toBeNull();
    expect(windowProblem(back)).toBe("The end time has to be after the start time.");
    const half = { unit: "day" as const, from: "2026-12-12", to: "", start: "09:00", end: "13:00" };
    expect(driverWindow(half)).toBeNull();
    expect(windowProblem(half)).toBe("Pick your dates.");
    expect(windowProblem({ ...half, to: "2026-12-12" })).toBeNull();
  });
});

describe("withUnit and withSort (the search's rate rules)", () => {
  it("hour or trip drops the last day; day or any drops the times; any drops a price sort", () => {
    expect(withUnit(q("from=2026-12-12&to=2026-12-13&sort=price_asc&unit=day"), "hour").toString()).toBe("from=2026-12-12&sort=price_asc&unit=hour");
    expect(withUnit(q("unit=trip&from=2026-12-12&start=08:00&end=12:00"), "day").toString()).toBe("unit=day&from=2026-12-12");
    expect(withUnit(q("unit=day&sort=price_desc&county=Nakuru"), "").toString()).toBe("county=Nakuru");
  });
  it("a price sort with no rate sorts by the day; recommended clears the key", () => {
    expect(withSort(q("county=Nakuru"), "price_asc").toString()).toBe("county=Nakuru&sort=price_asc&unit=day");
    expect(withSort(q("unit=hour&sort=price_asc"), "recommended").toString()).toBe("unit=hour");
  });
});

describe("driverRequestBody", () => {
  it("posts the very window the quote was asked for", () => {
    const choice = { unit: "hour" as const, from: "2026-12-12", to: "", start: "08:30", end: "13:00" };
    const w = driverWindow(choice)!;
    const body = driverRequestBody("drv_01", "hour", w, "  White Fielder KDA 123A ", "  ");
    expect(body).toEqual({
      driver_id: "drv_01",
      driver_unit: "hour",
      hire_car_details: "White Fielder KDA 123A",
      pickup_at: w.pickup_at,
      dropoff_at: w.dropoff_at,
    });
  });
  it("the same form is the same body (one key); a changed car is a new body", () => {
    const w = { pickup_at: "2026-12-12T06:00:00.000Z", dropoff_at: "2026-12-12T14:00:00.000Z" };
    const a = JSON.stringify(driverRequestBody("drv_01", "day", w, "Fielder", "Westlands"));
    expect(JSON.stringify(driverRequestBody("drv_01", "day", w, "Fielder ", "Westlands"))).toBe(a);
    expect(JSON.stringify(driverRequestBody("drv_01", "day", w, "Probox", "Westlands"))).not.toBe(a);
  });
});
