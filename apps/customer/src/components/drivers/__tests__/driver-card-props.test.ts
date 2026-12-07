import { describe, expect, it } from "vitest";
import type { PublicDriver } from "../../../lib/drivers-api.js";
import { driverCardProps } from "../driver-card-props.js";

/** Phase 7 C4: the driver card shows the public projection and nothing else. */

const kes = (amount: number) => ({ amount, currency: "KES" as const });
const driver: PublicDriver = {
  id: "drv_01",
  display_name: "Peter Otieno",
  county: "Kisumu",
  rates: { day: kes(300_000), hour: kes(50_000), trip: null },
  merchant_id: "mer_01",
  sample: false,
  merchant_name: "Lakeside Drivers",
  photo_url: "/catalog/drivers/drv_01/photo/fil_01",
};

describe("driverCardProps", () => {
  it("leads with the searched rate and names the others", () => {
    const p = driverCardProps(driver, "hour");
    expect(p).toMatchObject({ title: "Peter Otieno", place: "Kisumu", priceCents: 50_000, priceUnit: "hour" });
    expect(p.facts).toEqual(["Drives for Lakeside Drivers", "Also by the day"]);
  });
  it("with no rate searched, the first offered", () => {
    expect(driverCardProps(driver)).toMatchObject({ priceCents: 300_000, priceUnit: "day" });
    expect(driverCardProps(driver, "trip")).toMatchObject({ priceCents: 300_000, priceUnit: "day" });
  });
  it("no photo is no photo; a sample passes through", () => {
    const p = driverCardProps({ ...driver, photo_url: null, sample: true });
    expect(p.photos).toEqual([]);
    expect(p.sample).toBe(true);
  });
  it("says nothing the API doesn't back", () => {
    const text = JSON.stringify(driverCardProps(driver));
    expect(text).not.toMatch(/verif|checked|rating|licence|phone|\+254/i);
  });
});
