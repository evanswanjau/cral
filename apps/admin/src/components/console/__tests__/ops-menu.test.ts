import { describe, expect, it } from "vitest";
import { canSearch, firstLink, opsMenu, type OpsMe } from "../ops-menu.js";

/**
 * Phase 7 R6, redesign Review focus 5: Ops staff with a narrow role see
 * only their own menu groups, and no link whose page would answer 403.
 */

const REVIEW_QUEUES = ["vehicles", "drivers", "outlets", "sales", "parts", "renters"];

const groupIds = (me: OpsMe) => opsMenu(me).groups.map((g) => g.id);
const links = (me: OpsMe) => opsMenu(me).groups.flatMap((g) => g.links.map((l) => l.to));

describe("opsMenu role scoping", () => {
  it("shows the owner every built group and the pinned Settings", () => {
    const me: OpsMe = { role: "admin_super", assigned_queues: [] };
    expect(groupIds(me)).toEqual(["review", "orders", "money", "people", "comms"]);
    expect(opsMenu(me).pinned.map((l) => l.to)).toEqual(["/settings"]);
  });

  it("shows a reviewer Review, plus Services and Merchants only with those queues", () => {
    const narrow: OpsMe = { role: "admin_reviewer", assigned_queues: REVIEW_QUEUES };
    expect(groupIds(narrow)).toEqual(["review"]);
    expect(opsMenu(narrow).pinned).toEqual([]);

    const wide: OpsMe = { role: "admin_reviewer", assigned_queues: [...REVIEW_QUEUES, "services", "merchants"] };
    expect(groupIds(wide)).toEqual(["review", "orders", "people"]);
    expect(links(wide)).toContain("/services");
    expect(links(wide)).toContain("/merchants");
    expect(links(wide)).not.toContain("/payouts");
    expect(links(wide)).not.toContain("/communications");
  });

  it("shows a reviewer with one queue only that queue", () => {
    const me: OpsMe = { role: "admin_reviewer", assigned_queues: ["renters"] };
    expect(links(me)).toEqual(["/renters"]);
    expect(firstLink(me)).toBe("/renters");
  });

  it("shows finance Orders and Money, never Review", () => {
    const me: OpsMe = { role: "admin_finance", assigned_queues: [] };
    expect(groupIds(me)).toEqual(["orders", "money"]);
    expect(links(me)).toEqual(["/garage-orders", "/parts-orders", "/payouts"]);
  });

  it("shows a sales agent only My merchants", () => {
    const me: OpsMe = { role: "admin_sales", assigned_queues: [] };
    expect(groupIds(me)).toEqual(["people"]);
    expect(links(me)).toEqual(["/my-merchants"]);
    expect(firstLink(me)).toBe("/my-merchants");
  });

  it("hides Bookings from support without the bookings queue", () => {
    expect(links({ role: "admin_support", assigned_queues: [] })).not.toContain("/bookings");
    expect(links({ role: "admin_support", assigned_queues: ["bookings"] })).toContain("/bookings");
  });

  it("lands a reviewer with no queues on nothing, not a 403", () => {
    expect(firstLink({ role: "admin_reviewer", assigned_queues: [] })).toBeNull();
  });

  it("never lists an unbuilt page", () => {
    const all = links({ role: "admin_super", assigned_queues: [] });
    for (const to of ["/inbox", "/disputes", "/invoicing"]) expect(all).not.toContain(to);
  });
});

describe("canSearch", () => {
  it("offers Ctrl-K only to someone who can open a search result", () => {
    expect(canSearch({ role: "admin_super", assigned_queues: [] })).toBe(true);
    expect(canSearch({ role: "admin_support", assigned_queues: ["bookings"] })).toBe(true);
    expect(canSearch({ role: "admin_reviewer", assigned_queues: ["renters"] })).toBe(true);
    expect(canSearch({ role: "admin_finance", assigned_queues: [] })).toBe(false);
    expect(canSearch({ role: "admin_sales", assigned_queues: [] })).toBe(false);
    expect(canSearch({ role: "admin_reviewer", assigned_queues: ["outlets"] })).toBe(false);
  });
});
