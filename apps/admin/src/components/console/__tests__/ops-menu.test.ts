import { describe, expect, it } from "vitest";
import { INBOX_QUEUES } from "@cral/types/src/ops-access";
import { LEGACY_REDIRECTS } from "../../../lib/legacy-routes.js";
import { agentMayStay, canSearch, firstLink, landingFor, OPS_MENU, opsMenu, type OpsMe } from "../ops-menu.js";

/**
 * Phase 7 R6, redesign Review focus 5: Ops staff with a narrow role see
 * only their own menu groups, and no link whose page would answer 403.
 * O1: Inbox is built and open to every role, so it leads every menu.
 */

const REVIEW_QUEUES = ["vehicles", "drivers", "outlets", "sales", "parts", "renters"];

const groupIds = (me: OpsMe) => opsMenu(me).groups.map((g) => g.id);
const links = (me: OpsMe) => opsMenu(me).groups.flatMap((g) => g.links.map((l) => l.to));

describe("opsMenu role scoping", () => {
  it("shows the owner every built group and the pinned Settings", () => {
    const me: OpsMe = { role: "admin_super", assigned_queues: [] };
    expect(groupIds(me)).toEqual(["inbox", "review", "orders", "money", "people", "comms"]);
    expect(opsMenu(me).pinned.map((l) => l.to)).toEqual(["/settings"]);
  });

  it("shows a reviewer Review, plus Services and Merchants only with those queues", () => {
    const narrow: OpsMe = { role: "admin_reviewer", assigned_queues: REVIEW_QUEUES };
    expect(groupIds(narrow)).toEqual(["inbox", "review"]);
    expect(opsMenu(narrow).pinned).toEqual([]);

    const wide: OpsMe = { role: "admin_reviewer", assigned_queues: [...REVIEW_QUEUES, "services", "merchants"] };
    expect(groupIds(wide)).toEqual(["inbox", "review", "orders", "people"]);
    expect(links(wide)).toContain("/services");
    expect(links(wide)).toContain("/merchants");
    expect(links(wide)).not.toContain("/payouts");
    expect(links(wide)).not.toContain("/communications");
  });

  it("shows a reviewer with one queue only that queue", () => {
    const me: OpsMe = { role: "admin_reviewer", assigned_queues: ["renters"] };
    expect(links(me)).toEqual(["/inbox", "/renters"]);
    expect(firstLink(me)).toBe("/inbox");
  });

  it("shows finance Orders and Money, never Review", () => {
    const me: OpsMe = { role: "admin_finance", assigned_queues: [] };
    expect(groupIds(me)).toEqual(["inbox", "orders", "money"]);
    expect(links(me)).toEqual(["/inbox", "/garage-orders", "/parts-orders", "/payouts"]);
  });

  it("shows a sales agent only My merchants", () => {
    const me: OpsMe = { role: "admin_sales", assigned_queues: [] };
    expect(groupIds(me)).toEqual(["inbox", "people"]);
    expect(links(me)).toEqual(["/inbox", "/my-merchants"]);
  });

  it("hides Bookings from support without the bookings queue", () => {
    expect(links({ role: "admin_support", assigned_queues: [] })).not.toContain("/bookings");
    expect(links({ role: "admin_support", assigned_queues: ["bookings"] })).toContain("/bookings");
  });

  it("lands a reviewer with no queues on the Inbox (it says nothing is assigned), not a 403", () => {
    const me: OpsMe = { role: "admin_reviewer", assigned_queues: [] };
    expect(links(me)).toEqual(["/inbox"]);
    expect(landingFor(me)).toBe("/inbox");
  });

  it("never lists an unbuilt page", () => {
    const all = links({ role: "admin_super", assigned_queues: [] });
    for (const to of ["/disputes", "/invoicing"]) expect(all).not.toContain(to);
  });
});

describe("landing (O1)", () => {
  it("lands every role but sales on the Inbox", () => {
    expect(landingFor({ role: "admin_super", assigned_queues: [] })).toBe("/inbox");
    expect(landingFor({ role: "admin_finance", assigned_queues: [] })).toBe("/inbox");
    expect(landingFor({ role: "admin_support", assigned_queues: ["bookings"] })).toBe("/inbox");
    expect(landingFor({ role: "admin_reviewer", assigned_queues: ["vehicles"] })).toBe("/inbox");
  });

  it("keeps a sales agent landing on My merchants, with the Inbox reachable", () => {
    expect(landingFor({ role: "admin_sales", assigned_queues: [] })).toBe("/my-merchants");
    expect(agentMayStay("/inbox")).toBe(true);
    expect(agentMayStay("/my-merchants/new")).toBe(true);
    expect(agentMayStay("/")).toBe(false);
    expect(agentMayStay("/vehicles")).toBe(false);
    expect(agentMayStay("/inboxes")).toBe(false);
  });

  it("sends the old Dashboard bookmark to the Inbox", () => {
    expect(LEGACY_REDIRECTS.find((r) => r.path === "dashboard")?.to).toBe("/inbox");
  });

  it("sends the removed sale pages to Car sales (owner, 2026-12-10)", () => {
    for (const path of ["sales/viewings", "sales/disputes"])
      expect(LEGACY_REDIRECTS.find((r) => r.path === path)?.to).toBe("/sales");
  });
});

describe("Inbox queues match the menu", () => {
  const menuLinks = OPS_MENU.flatMap((g) => g.links);
  /** The menu link a queue sits under: its first path segment (`/sales/reports` is under `/sales`). */
  const pathOf = (to: string) => "/" + to.split("?")[0]!.split("/")[1];
  /**
   * O2e: the queues that open a sub-page of their menu link. Admin tests run
   * in node, so `App.tsx` is not rendered; these are its routes
   * `sales/reports` and `parts/reports`.
   */
  const SUB_PAGES = ["/sales/reports", "/parts/reports"];

  it("resolves each queue to its own menu link, never a look-alike", () => {
    expect(pathOf("/sales/reports")).toBe("/sales");
    expect(pathOf("/parts/reports")).toBe("/parts");
    expect(pathOf("/parts-orders")).toBe("/parts-orders");
    expect(pathOf("/renters?filter=pending")).toBe("/renters");
  });

  it("opens a sub-page only where the console has that route", () => {
    for (const q of INBOX_QUEUES) {
      const path = q.to.split("?")[0]!;
      if (path !== pathOf(q.to)) expect(SUB_PAGES, q.key).toContain(path);
    }
    const byKey = Object.fromEntries(INBOX_QUEUES.map((q) => [q.key, q.to]));
    expect(byKey.sale_reports).toBe("/sales/reports");
    expect(byKey.sale_disputes).toBeUndefined();
    expect(byKey.parts_reports).toBe("/parts/reports");
  });

  it("gives each Inbox queue the same access as its menu link", () => {
    for (const q of INBOX_QUEUES) {
      const link = menuLinks.find((l) => l.to === pathOf(q.to));
      expect(link, q.key).toBeDefined();
      expect(link!.built, q.key).toBe(true);
      expect(q.access, q.key).toEqual(link!.access);
    }
  });

  it("puts each queue in its menu link's group", () => {
    for (const q of INBOX_QUEUES) {
      const group = OPS_MENU.find((g) => g.links.some((l) => l.to === pathOf(q.to)));
      expect(group?.id, q.key).toBe(q.group);
    }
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
