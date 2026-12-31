import { describe, expect, it } from "vitest";
import { canOpenOps, countsTowardInboxTotal, inboxQueuesFor } from "@cral/types/src/ops-access";
import { AGE_AMBER_DAYS, AGE_RED_DAYS, ageBand, navCounts, needsView, tileName, waited, type InboxResponse } from "../needs-view.js";
import { renterFilterFrom } from "../renters-filter.js";

/**
 * The Dashboard's "Needs you" strip (2026-12-17; the Inbox page's O1 rules)
 * and the shared access check. The API scopes the queues; these pin what
 * the strip and the menu do with the answer.
 */

const NOW = new Date("2026-12-10T12:00:00.000Z");

describe("canOpenOps", () => {
  it("lets the owner open anything", () => {
    expect(canOpenOps({ role: "admin_super", assigned_queues: [] }, { roles: [] })).toBe(true);
  });

  it("needs the role and, when asked, the queue", () => {
    const vehicles = { roles: ["admin_reviewer" as const], queue: "vehicles" };
    expect(canOpenOps({ role: "admin_reviewer", assigned_queues: ["vehicles"] }, vehicles)).toBe(true);
    expect(canOpenOps({ role: "admin_reviewer", assigned_queues: ["drivers"] }, vehicles)).toBe(false);
    expect(canOpenOps({ role: "admin_finance", assigned_queues: ["vehicles"] }, vehicles)).toBe(false);
    expect(canOpenOps({ role: "admin_finance", assigned_queues: [] }, { roles: ["admin_finance"] })).toBe(true);
  });
});

describe("inboxQueuesFor and the total", () => {
  it("never gives finance services, even with the queue", () => {
    const keys = inboxQueuesFor({ role: "admin_finance", assigned_queues: ["services"] }).map((q) => q.key);
    expect(keys).toEqual(["garage_orders", "parts_orders", "payouts"]);
  });

  it("leaves merchants out of every total, and agent sign-ups out of the owner's", () => {
    expect(countsTowardInboxTotal({ role: "admin_reviewer", assigned_queues: ["merchants"] }, "merchants")).toBe(false);
    expect(countsTowardInboxTotal({ role: "admin_super", assigned_queues: [] }, "my_merchants")).toBe(false);
    expect(countsTowardInboxTotal({ role: "admin_sales", assigned_queues: [] }, "my_merchants")).toBe(true);
    expect(countsTowardInboxTotal({ role: "admin_super", assigned_queues: [] }, "vehicles")).toBe(true);
  });
});

describe("needsView", () => {
  it("says nothing is assigned when no queue comes back", () => {
    expect(needsView({ data: [], total: 0 }, "admin_reviewer")).toEqual({ kind: "unassigned" });
  });

  it("says nothing is waiting when every queue is at zero", () => {
    const res: InboxResponse = {
      data: [
        { key: "vehicles", count: 0, oldest_at: null },
        { key: "drivers", count: 0, oldest_at: null },
      ],
      total: 0,
    };
    expect(needsView(res, "admin_reviewer")).toEqual({ kind: "clear" });
  });

  it("shows only queues with something waiting, longest wait first, untimed last", () => {
    const res: InboxResponse = {
      data: [
        { key: "vehicles", count: 7, oldest_at: "2026-12-08T12:00:00.000Z" },
        { key: "drivers", count: 0, oldest_at: null },
        { key: "payouts", count: 2, oldest_at: "2026-12-01T09:00:00.000Z" },
        { key: "merchants", count: 3, oldest_at: null },
        { key: "my_merchants", count: 4, oldest_at: null },
      ],
      total: 9,
    };
    const view = needsView(res, "admin_super");
    expect(view.kind).toBe("tiles");
    if (view.kind !== "tiles") return;
    expect(view.tiles.map((r) => r.key)).toEqual(["payouts", "vehicles", "merchants", "my_merchants"]);
    expect(view.tiles[0]).toMatchObject({ group: "Money", label: "Payouts to send", to: "/payouts", count: 2 });
    expect(view.tiles[3]?.label).toBe("Agent sign-ups still onboarding");
  });

  it("names a sales agent's own queue as theirs", () => {
    const view = needsView({ data: [{ key: "my_merchants", count: 2, oldest_at: null }], total: 2 }, "admin_sales");
    expect(view.kind === "tiles" && view.tiles[0]?.label).toBe("My merchants still onboarding");
  });

  it("opens garage jobs on the bare queue page", () => {
    const view = needsView({ data: [{ key: "garage_orders", count: 1, oldest_at: null }], total: 1 }, "admin_support");
    expect(view.kind === "tiles" && view.tiles[0]?.to).toBe("/garage-orders");
  });

  it("opens renters on the Renters queue's Pending filter", () => {
    const view = needsView({ data: [{ key: "renters", count: 2, oldest_at: null }], total: 2 }, "admin_reviewer");
    const to = view.kind === "tiles" ? view.tiles[0]!.to : "";
    expect(to).toBe("/renters?filter=pending");
    expect(renterFilterFrom(to.slice(to.indexOf("?")))).toBe("pending");
  });

  it("opens car sale reports and parts reports on their own pages (O2e)", () => {
    const res: InboxResponse = {
      data: [
        { key: "sales", count: 1, oldest_at: "2026-12-09T08:00:00.000Z" },
        { key: "sale_reports", count: 2, oldest_at: "2026-12-07T08:00:00.000Z" },
        { key: "parts", count: 0, oldest_at: null },
        { key: "parts_reports", count: 3, oldest_at: "2026-12-08T08:00:00.000Z" },
      ],
      total: 6,
    };
    const view = needsView(res, "admin_reviewer");
    expect(view.kind).toBe("tiles");
    if (view.kind !== "tiles") return;
    expect(view.tiles.map((r) => [r.key, r.to])).toEqual([
      ["sale_reports", "/sales/reports"],
      ["parts_reports", "/parts/reports"],
      ["sales", "/sales"],
    ]);
    expect(view.tiles.every((r) => r.group === "Review")).toBe(true);
  });

  it("gives the reports queues only to a reviewer holding sales or parts", () => {
    const keys = (role: "admin_reviewer" | "admin_support" | "admin_finance", queues: string[]) =>
      inboxQueuesFor({ role, assigned_queues: queues }).map((q) => q.key);
    expect(keys("admin_reviewer", ["sales"])).toEqual(["sales", "sale_reports"]);
    expect(keys("admin_reviewer", ["parts"])).toEqual(["parts", "parts_reports"]);
    expect(keys("admin_reviewer", ["vehicles"])).toEqual(["vehicles"]);
    expect(keys("admin_support", ["sales", "parts"])).toEqual(["garage_orders", "parts_orders"]);
    expect(keys("admin_finance", ["sales", "parts"])).toEqual(["garage_orders", "parts_orders", "payouts"]);
  });

  it("drops a key it doesn't know instead of drawing a blank row", () => {
    const res = { data: [{ key: "something_new", count: 5, oldest_at: null }], total: 5 } as unknown as InboxResponse;
    expect(needsView(res, "admin_super")).toEqual({ kind: "clear" });
  });
});

describe("waited and tileName", () => {
  it("reads the wait in the largest whole unit", () => {
    expect(waited("2026-12-10T11:59:40.000Z", NOW)).toBe("1 minute");
    expect(waited("2026-12-10T11:20:00.000Z", NOW)).toBe("40 minutes");
    expect(waited("2026-12-10T07:00:00.000Z", NOW)).toBe("5 hours");
    expect(waited("2026-12-09T11:00:00.000Z", NOW)).toBe("1 day");
    expect(waited("2026-11-28T12:00:00.000Z", NOW)).toBe("12 days");
    expect(waited("2026-12-11T00:00:00.000Z", NOW)).toBe("1 minute");
  });

  it("gives each tile one full name", () => {
    const r = { key: "vehicles" as const, group: "Review", label: "Vehicles to review", to: "/vehicles", count: 7, oldestAt: "2026-12-08T12:00:00.000Z" };
    expect(tileName(r, NOW)).toBe("Vehicles to review, 7 waiting, oldest 2 days");
    expect(tileName({ ...r, oldestAt: null }, NOW)).toBe("Vehicles to review, 7 waiting");
  });
});

describe("renterFilterFrom", () => {
  it("reads a known filter and falls back to all", () => {
    expect(renterFilterFrom("?filter=pending")).toBe("pending");
    expect(renterFilterFrom(new URLSearchParams({ filter: "rejected" }))).toBe("rejected");
    expect(renterFilterFrom("?filter=nope")).toBe("all");
    expect(renterFilterFrom("")).toBe("all");
  });
});

describe("navCounts", () => {
  it("takes the total and every row's count from the same answer", () => {
    expect(navCounts(undefined)).toEqual({ total: 0, byKey: {} });
    expect(
      navCounts({
        data: [
          { key: "vehicles", count: 2, oldest_at: null },
          { key: "renters", count: 3, oldest_at: null },
        ],
        total: 5,
      }),
    ).toEqual({ total: 5, byKey: { vehicles: 2, renters: 3 } });
  });
});

describe("ageBand (2026-12-18 brief: amber from 2 days, red from 7)", () => {
  const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();

  it("pins the two thresholds", () => {
    expect(AGE_AMBER_DAYS).toBe(2);
    expect(AGE_RED_DAYS).toBe(7);
  });

  it("is plain under 2 days, amber from exactly 2, red from exactly 7", () => {
    expect(ageBand(ago(1), NOW)).toBe("none");
    expect(ageBand(ago(1.99), NOW)).toBe("none");
    expect(ageBand(ago(2), NOW)).toBe("amber");
    expect(ageBand(ago(6.99), NOW)).toBe("amber");
    expect(ageBand(ago(7), NOW)).toBe("red");
    expect(ageBand(ago(80), NOW)).toBe("red");
  });

  it("treats a time in the future as plain", () => {
    expect(ageBand(new Date(NOW.getTime() + 3_600_000).toISOString(), NOW)).toBe("none");
  });
});
