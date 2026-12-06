import { describe, expect, it } from "vitest";
import { activeHeaderTab, headerTabs } from "../header-tabs.js";

/**
 * Phase 7 R6: the customer masthead's service tabs follow the launch
 * switch (R2): towing, garage and parts show only while it has them on.
 */

type Live = Parameters<typeof headerTabs>[0][number];
const svc = (key: Live["key"], tab: string, href: string): Live => ({ key, tab, href });
const CORE: Live[] = [svc("selling", "Buy and sell", "/buy"), svc("hire", "Hire", "/hire"), svc("drivers", "Drivers", "/drivers")];
const LATER: Live[] = [svc("towing", "Towing", "/towing"), svc("garage", "Garage", "/garage"), svc("parts", "Parts", "/parts")];

describe("headerTabs", () => {
  it("reads the spec 5.1 six while garage, parts and towing are off", () => {
    expect(headerTabs(CORE).map((t) => t.label)).toEqual(["Cars", "Trucks", "Machinery", "Drivers", "Buy a car", "Sell your car"]);
  });

  it("adds towing, garage and parts after the six only when launched", () => {
    expect(headerTabs([...CORE, ...LATER]).map((t) => t.id)).toEqual(["cars", "trucks", "machinery", "drivers", "buy", "sell", "towing", "garage", "parts"]);
    expect(headerTabs([...CORE, LATER[2]!]).map((t) => t.id)).toEqual(["cars", "trucks", "machinery", "drivers", "buy", "sell", "parts"]);
  });

  it("sends Sell your car to the merchant portal's sign-up", () => {
    const sell = headerTabs(CORE).find((t) => t.id === "sell")!;
    expect(sell.external).toBe(true);
    expect(sell.href).toMatch(/\/create-account\?offer=selling$/);
  });
});

describe("activeHeaderTab", () => {
  it.each([
    ["/hire", "?type=trucks", "trucks"],
    ["/hire", "", null],
    ["/cars/veh_1", "", "cars"],
    ["/machinery/veh_1/book", "", "machinery"],
    ["/drivers/drv_1", "", "drivers"],
    ["/buy/sal_1", "", "buy"],
    ["/viewings", "", "buy"],
    ["/cart", "", "parts"],
    ["/garage/requests/gr_1", "", "garage"],
    ["/", "", null],
    ["/help", "", null],
  ])("%s%s -> %s", (path, search, want) => {
    expect(activeHeaderTab(path, search)).toBe(want);
  });
});
