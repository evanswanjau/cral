import { describe, expect, it } from "vitest";
import { activeHeaderTab, activeMenuItem, headerTabs, menuItems } from "../header-tabs.js";

/**
 * Phase 7 R6: the customer masthead's service tabs follow the launch
 * switch (R2): towing, garage and parts show only while it has them on.
 */

type Live = Parameters<typeof headerTabs>[0][number];
const svc = (key: Live["key"], tab: string, href: string): Live => ({ key, tab, href });
const CORE: Live[] = [svc("selling", "Buy and sell", "/buy"), svc("hire", "Hire", "/hire"), svc("drivers", "Drivers", "/drivers")];
const LATER: Live[] = [svc("towing", "Towing", "/towing"), svc("garage", "Garage", "/garage"), svc("parts", "Parts", "/parts")];

describe("headerTabs", () => {
  it("reads the owner's order while garage, parts and towing are off", () => {
    expect(headerTabs(CORE).map((t) => t.label)).toEqual(["Buy a car", "Sell your car", "Cars", "Trucks", "Machinery", "Drivers"]);
  });

  it("adds towing, garage and parts after the six only when launched", () => {
    expect(headerTabs([...CORE, ...LATER]).map((t) => t.id)).toEqual(["buy", "sell", "cars", "trucks", "machinery", "drivers", "towing", "garage", "parts"]);
    expect(headerTabs([...CORE, LATER[2]!]).map((t) => t.id)).toEqual(["buy", "sell", "cars", "trucks", "machinery", "drivers", "parts"]);
  });

  it("sends Sell your car to the merchant portal's sign-up", () => {
    const sell = headerTabs(CORE).find((t) => t.id === "sell")!;
    expect(sell.external).toBe(true);
    expect(sell.href).toMatch(/\/create-account\?offer=selling$/);
  });
});

describe("menuItems (owner, 2026-12-10)", () => {
  it("is Buy and sell, Hire, Drivers, each with its icon", () => {
    expect(menuItems(CORE).map((m) => [m.label, m.icon])).toEqual([
      ["Buy and sell", "tag"],
      ["Hire", "car"],
      ["Drivers", "driver"],
    ]);
  });

  it("keeps cars, trucks and machinery inside Hire, icons kept", () => {
    const hire = menuItems(CORE).find((m) => m.id === "hire")!;
    expect(hire.children!.map((c) => [c.label, c.icon])).toEqual([
      ["Cars", "car"],
      ["Trucks", "truck"],
      ["Machinery", "machinery"],
    ]);
  });

  it("adds a launched service last, and only when launched", () => {
    expect(menuItems([...CORE, ...LATER]).map((m) => m.id)).toEqual(["buy", "hire", "drivers", "towing", "garage", "parts"]);
    expect(menuItems([...CORE, LATER[1]!]).map((m) => m.id)).toEqual(["buy", "hire", "drivers", "garage"]);
  });

  it.each([
    ["/hire", "", "hire"],
    ["/hire", "?type=trucks", "hire"],
    ["/machinery/veh_1", "", "hire"],
    ["/buy/sal_1", "", "buy"],
    ["/garage", "", "garage"],
    ["/", "", null],
  ])("%s%s lights %s", (path, search, want) => expect(activeMenuItem(path, search)).toBe(want));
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
