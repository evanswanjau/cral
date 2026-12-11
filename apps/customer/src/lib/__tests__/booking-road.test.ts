import { describe, expect, it } from "vitest";
import { DRIVER_ROAD, HIRE_ROAD, QUOTE_ROAD, roadStop, roadStops, roadVehicle } from "../booking-road.js";

/** Phase 7 C3: the road says where a booking really is, and never ticks "Paid" unpaid. */

describe("roadStop", () => {
  it("places each status", () => {
    expect(roadStop("requested", false)).toBe(0);
    expect(roadStop("quote_requested", false)).toBe(0);
    expect(roadStop("quoted", false)).toBe(1);
    expect(roadStop("confirmed", false)).toBe(1);
    expect(roadStop("confirmed", true)).toBe(2);
    expect(roadStop("active", true)).toBe(3);
    expect(roadStop("completed", true)).toBe(4);
  });
  it("an unpaid active hire stays before Paid", () => expect(roadStop("active", false)).toBe(1));
  it("a booking off the road has no stop", () => {
    for (const s of ["declined", "expired", "cancelled"] as const) expect(roadStop(s, false)).toBeNull();
  });
});

describe("roadStops and roadVehicle", () => {
  const car = { status: "confirmed" as const, vehicle: { category: "suv" }, driver: null };
  it("picks the road for the kind of booking", () => {
    expect(roadStops(car)).toBe(HIRE_ROAD);
    expect(roadStops({ ...car, status: "quoted" })).toBe(QUOTE_ROAD);
    expect(roadStops({ ...car, vehicle: null, driver: {} })).toBe(DRIVER_ROAD);
  });
  it("drives the right vehicle", () => {
    expect(roadVehicle(car)).toBe("car");
    expect(roadVehicle({ ...car, vehicle: { category: "truck" } })).toBe("truck");
    expect(roadVehicle({ ...car, vehicle: { category: "machinery" } })).toBe("machinery");
    expect(roadVehicle({ ...car, vehicle: null })).toBe("driver");
  });
});
