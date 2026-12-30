import { describe, expect, it } from "vitest";
import manifest from "../../../public/manifest.webmanifest?raw";
import { activeSide, activeTab, merchantTabs, moreBadge, moreItems, offerings, sideRows, LOADING_TABS, type TabCounts, type TabInput } from "../../components/portal/tab-bar.js";

/**
 * Phase 7 R6, redesign Review focus 4: a merchant who offers several
 * things keeps a stable tab order; and the shell never shows a merchant
 * the commission % or a deposit.
 */

const BASE: TabInput = {
  vehicleCount: 0,
  vehicleTypes: [],
  allTypesKnown: true,
  driversOnly: false,
  garageOnly: false,
  showPremises: false,
  sellsOnly: false,
  showSales: false,
  showProducts: false,
};
const ZERO: TabCounts = { driverActionCount: 0, bookingCount: 0, notificationUnread: 0 };
const NINE: TabCounts = {
  driverActionCount: 9,
  bookingCount: 90,
  bookingRequestCount: 9,
  notificationUnread: 9,
  premisesActionCount: 9,
  quoteRequestCount: 9,
  garageJobCount: 9,
  saleActionCount: 9,
  productActionCount: 9,
  partsOrderCount: 9,
};

const labels = (input: TabInput, counts: TabCounts = ZERO) => merchantTabs(input, counts).tabs.map((t) => t.label);
const ids = (input: TabInput, counts: TabCounts = ZERO) => merchantTabs(input, counts).tabs.map((t) => t.id);

const FLEET: TabInput = { ...BASE, vehicleCount: 3, vehicleTypes: ["sedan", "suv", "truck"] };
const DRIVER: TabInput = { ...BASE, driversOnly: true };
const SELLER: TabInput = { ...BASE, sellsOnly: true, showSales: true };
const GARAGE: TabInput = { ...BASE, garageOnly: true, showPremises: true, showGarage: true };
const PARTS: TabInput = { ...BASE, garageOnly: true, showPremises: true, showProducts: true, showGarage: false };

describe("merchantTabs: the spec 5.2 shapes", () => {
  it("fleet owner", () => {
    expect(labels(FLEET)).toEqual(["Today", "Bookings", "Vehicles", "Payouts", "More"]);
  });
  it("names an all-truck fleet Trucks", () => {
    expect(labels({ ...FLEET, vehicleTypes: ["truck", "truck"] })).toEqual(["Today", "Bookings", "Trucks", "Payouts", "More"]);
  });
  it("driver only", () => {
    expect(labels(DRIVER)).toEqual(["Today", "Jobs", "Profile", "Payouts", "More"]);
  });
  it("seller only: Fees in place of Payouts, which stays under More", () => {
    const { tabs, more } = merchantTabs(SELLER, ZERO);
    expect(tabs.map((t) => t.label)).toEqual(["Today", "For sale", "Fees", "More"]);
    expect(more.map((m) => m.to)).toContain("/payouts");
  });
  it("garage only, parts only", () => {
    expect(labels(GARAGE)).toEqual(["Today", "Quotes", "Jobs", "Payouts", "More"]);
    expect(labels(PARTS)).toEqual(["Today", "Orders", "Products", "Payouts", "More"]);
  });
  it("a new merchant with nothing yet gets the fleet tabs (navSections' default)", () => {
    expect(offerings(BASE)).toEqual(["fleet"]);
  });
});

describe("merchantTabs: a stable order (Review focus 4)", () => {
  const MIXED: TabInput = { ...FLEET, showPremises: true, showGarage: true, showSales: true, showProducts: true };

  it("keeps the same tabs whatever the counts", () => {
    expect(ids({ ...MIXED, vehicleCount: 1 }, ZERO)).toEqual(ids({ ...MIXED, vehicleCount: 40 }, NINE));
    expect(ids(MIXED, NINE)).toEqual(["today", "bookings", "vehicles", "payouts", "more"]);
  });

  it("orders offerings by sign-up order, never by count", () => {
    expect(offerings(MIXED)).toEqual(["fleet", "garage", "parts", "selling"]);
    // A seller with one vehicle and many cars for sale still reads fleet first.
    expect(ids({ ...SELLER, vehicleCount: 1 }, { ...NINE, saleActionCount: 99 })).toEqual(["today", "bookings", "vehicles", "payouts", "more"]);
  });

  it("changes only when an offering is added", () => {
    expect(ids({ ...FLEET, showSales: true })).toEqual(ids(FLEET));
    expect(ids(GARAGE)).toEqual(["today", "quotes", "garage-jobs", "payouts", "more"]);
    expect(ids({ ...GARAGE, vehicleCount: 2 })).toEqual(["today", "bookings", "vehicles", "payouts", "more"]);
  });

  it("keeps a tab's id when its label follows the fleet", () => {
    expect(ids({ ...FLEET, vehicleTypes: ["truck"] })).toEqual(ids({ ...FLEET, allTypesKnown: false }));
  });

  it("shows only Today and More until the offering is known, with every section under More", () => {
    expect(LOADING_TABS.map((t) => t.id)).toEqual(["today", "more"]);
    const more = moreItems(FLEET, ZERO, LOADING_TABS).map((m) => m.to);
    for (const to of ["/bookings", "/vehicles", "/payouts", "/settings"]) expect(more).toContain(to);
  });
});

describe("merchantTabs: badges and More", () => {
  it("badges waiting things only, never a total", () => {
    const { tabs, more } = merchantTabs({ ...FLEET, showSales: true }, { ...ZERO, bookingCount: 50, bookingRequestCount: 2 });
    expect(tabs.find((t) => t.id === "bookings")?.badge).toBe(2);
    expect(tabs.find((t) => t.id === "vehicles")?.badge).toBeUndefined();
    expect(more.every((m) => m.key !== "vehicles" || m.count === undefined)).toBe(true);
  });

  it("never repeats a tab under More, and drops Dashboard", () => {
    for (const input of [FLEET, DRIVER, SELLER, GARAGE, PARTS]) {
      const { tabs, more } = merchantTabs(input, NINE);
      const tabPaths = tabs.map((t) => t.to).filter(Boolean);
      expect(more.filter((m) => tabPaths.includes(m.to))).toEqual([]);
      expect(more.some((m) => m.key === "dashboard")).toBe(false);
    }
  });

  it("sums what waits under More onto the More tab", () => {
    const { more } = merchantTabs(FLEET, { ...ZERO, notificationUnread: 3, driverActionCount: 1 });
    expect(moreBadge(more)).toBe(4);
  });
});

describe("activeTab", () => {
  const { tabs } = merchantTabs(SELLER, ZERO);
  it("matches the longest path, / only exactly, else More", () => {
    expect(activeTab("/", tabs)).toBe("today");
    expect(activeTab("/sales/sal_1", tabs)).toBe("sales");
    expect(activeTab("/sales/fees", tabs)).toBe("fees");
    expect(activeTab("/settings", tabs)).toBe("more");
  });
});

describe("sideRows: the side menu matches the tabs and More", () => {
  it("lists every tab and More item once, Settings at the foot", () => {
    for (const input of [FLEET, DRIVER, SELLER, GARAGE, PARTS]) {
      const { tabs, more } = merchantTabs(input, NINE);
      const { main, rest, foot } = sideRows(tabs, more);
      const paths = [...main, ...rest, ...foot].map((r) => r.to);
      expect(paths.slice().sort()).toEqual([...tabs.flatMap((t) => (t.to ? [t.to] : [])), ...more.map((m) => m.to)].sort());
      expect(foot.map((r) => r.to)).toEqual(["/settings"]);
    }
  });
  it("marks one row: the longest path the page sits under", () => {
    const paths = ["/", "/sales", "/sales/fees", "/bookings"];
    expect(activeSide("/", paths)).toBe("/");
    expect(activeSide("/sales/sal_1", paths)).toBe("/sales");
    expect(activeSide("/sales/fees", paths)).toBe("/sales/fees");
    expect(activeSide("/nowhere", paths)).toBeNull();
  });
});

describe("no commission % or deposit in the shell", () => {
  const FORBIDDEN = /%|commission|deposit/i;
  it("in every tab and More label, for every offering mix", () => {
    const flags = ["showPremises", "showSales", "showProducts", "driversOnly", "sellsOnly", "garageOnly"] as const;
    for (let mask = 0; mask < 1 << flags.length; mask++) {
      for (const vehicleCount of [0, 2]) {
        const input: TabInput = { ...BASE, vehicleCount };
        flags.forEach((f, i) => {
          if (mask & (1 << i)) input[f] = true;
        });
        const { tabs, more } = merchantTabs(input, NINE);
        for (const l of [...tabs.map((t) => t.label), ...more.map((m) => m.label)]) expect(l).not.toMatch(FORBIDDEN);
      }
    }
  });
  it("in the PWA manifest", () => {
    expect(manifest).not.toMatch(FORBIDDEN);
    expect(JSON.parse(manifest).display).toBe("standalone");
  });
});
