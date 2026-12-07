import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import type { PublicDriver } from "../../../lib/drivers-api.js";
import { detailState } from "../../../lib/listing-detail.js";
import { ApiClientError } from "../../../lib/api.js";
import { DriverIntro, driverView, offeredUnits } from "../DriverIntro.js";
import { DriverUnavailable } from "../../../pages/DriverBook.js";

/** Phase 7 C4: the driver's page says only what the API backs, and a dead link is a plain page. */

const kes = (amount: number) => ({ amount, currency: "KES" as const });
const driver: PublicDriver = {
  id: "drv_01",
  display_name: "Peter Otieno",
  county: "Kisumu",
  rates: { day: kes(300_000), hour: kes(50_000), trip: kes(150_000) },
  merchant_id: "mer_01",
  sample: false,
  merchant_name: "Lakeside Drivers",
  photo_url: "/catalog/drivers/drv_01/photo/fil_01",
};

const inRouter = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(createElement(MemoryRouter, null, el));

describe("DriverIntro", () => {
  it("shows the name, county, owner and only the offered rates", () => {
    const out = inRouter(createElement(DriverIntro, { driver }));
    expect(out).toContain("Peter Otieno");
    expect(out).toContain("Kisumu · drives for Lakeside Drivers");
    expect(out).toContain("KES 3,000");
    expect(out).toContain("KES 1,500");
    expect(out).toContain("/ hour");
    expect(out).not.toContain("a hour");
    expect(offeredUnits(driver)).toEqual(["day", "hour", "trip"]);
    expect(offeredUnits({ rates: { ...driver.rates, hour: null } })).toEqual(["day", "trip"]);
  });
  it("no trust signal the API doesn't back: no verified, no rating, no ID or phone", () => {
    const out = inRouter(createElement(DriverIntro, { driver }));
    expect(out).not.toMatch(/verified|rating|stars|\+254|licence number/i);
  });
  it("a sample says it can't be booked, and gets no request panel", () => {
    const out = inRouter(createElement(DriverIntro, { driver: { ...driver, sample: true } }));
    expect(out).toContain("can&#x27;t be booked");
    expect(driverView({ sample: true }).panel).toBe("sample");
    expect(driverView({ sample: false }).panel).toBe("request");
  });
});

describe("a shared link to a driver who isn't live (Review focus 2)", () => {
  it("a 404 is the not-found screen, even offline", () => {
    const e404 = new ApiClientError(404, "driver_not_found", "No.");
    expect(detailState({ hasData: false, isPending: false, fetchStatus: "idle", error: e404, online: false })).toBe("not-found");
  });
  it("renders the plain page with a way back, not an error", () => {
    const back = createElement("a", { href: "/drivers" }, "All drivers");
    const out = inRouter(createElement(DriverUnavailable, { screen: "not-found", back, onRetry: () => undefined }));
    expect(out).toContain("That driver isn&#x27;t available");
    expect(out).toContain("See other drivers");
    expect(out).not.toMatch(/Something went wrong|Try again/);
  });
});
