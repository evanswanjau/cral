import { describe, expect, it } from "vitest";
import { INBOX_QUEUES } from "@cral/types/src/ops-access";
import { LEGACY_REDIRECTS } from "../../../lib/legacy-routes.js";
import { agentMayStay, canSearch, firstPage, OPS_MENU, opsMenu, openLinks, reviewTarget, rowCount, type OpsMe } from "../ops-menu.js";

/**
 * The Portal menu (2026-12-17): flat rows, one click each. A narrow role
 * sees only its own rows and no link whose page would answer 403; each
 * role's first job is the first row after Dashboard.
 */

const REVIEW_QUEUES = ["vehicles", "drivers", "outlets", "sales", "parts"];

/** The main rows by path; the Review row reads "review". */
const mainRows = (me: OpsMe) => opsMenu(me).main.map((e) => (e.kind === "link" ? e.link.to : "review"));
const moreRows = (me: OpsMe) => opsMenu(me).more.map((l) => l.to);
const reviewQueues = (me: OpsMe) => opsMenu(me).main.flatMap((e) => (e.kind === "review" ? e.group.links.map((l) => l.to) : []));
const links = (me: OpsMe) => openLinks(me).map((l) => l.to);

describe("opsMenu role scoping", () => {
  it("shows the owner every built row, More and the pinned Settings", () => {
    const me: OpsMe = { role: "admin_super", assigned_queues: [] };
    expect(mainRows(me)).toEqual(["/", "review", "/bookings", "/services", "/payouts", "/merchants", "/renters"]);
    expect(reviewQueues(me)).toEqual(["/vehicles", "/drivers", "/outlets", "/sales", "/parts"]);
    expect(moreRows(me)).toEqual(["/garage-orders", "/parts-orders", "/my-merchants", "/communications"]);
    expect(opsMenu(me).pinned.map((l) => l.to)).toEqual(["/settings"]);
  });

  it("puts Review first for a reviewer, then Services, Merchants and Renters only with those queues", () => {
    const narrow: OpsMe = { role: "admin_reviewer", assigned_queues: REVIEW_QUEUES };
    expect(mainRows(narrow)).toEqual(["/", "review"]);
    expect(moreRows(narrow)).toEqual([]);
    expect(opsMenu(narrow).pinned).toEqual([]);

    const wide: OpsMe = { role: "admin_reviewer", assigned_queues: [...REVIEW_QUEUES, "services", "merchants", "renters"] };
    expect(mainRows(wide)).toEqual(["/", "review", "/services", "/merchants", "/renters"]);
    expect(links(wide)).not.toContain("/payouts");
    expect(links(wide)).not.toContain("/communications");
  });

  it("shows a reviewer with one queue only that queue, and no Review row without a review queue", () => {
    const me: OpsMe = { role: "admin_reviewer", assigned_queues: ["renters"] };
    expect(mainRows(me)).toEqual(["/", "/renters"]);
    expect(links(me)).toEqual(["/", "/renters"]);
  });

  it("puts Bookings first for support, with the orders pages under More", () => {
    const me: OpsMe = { role: "admin_support", assigned_queues: ["bookings", "services"] };
    expect(mainRows(me)).toEqual(["/", "/bookings", "/services"]);
    expect(moreRows(me)).toEqual(["/garage-orders", "/parts-orders"]);
  });

  it("hides Bookings from support without the bookings queue", () => {
    expect(links({ role: "admin_support", assigned_queues: [] })).not.toContain("/bookings");
    expect(links({ role: "admin_support", assigned_queues: ["bookings"] })).toContain("/bookings");
  });

  it("puts Payouts first for Finance, never Review", () => {
    const me: OpsMe = { role: "admin_finance", assigned_queues: ["vehicles"] };
    expect(mainRows(me)).toEqual(["/", "/payouts"]);
    expect(moreRows(me)).toEqual(["/garage-orders", "/parts-orders"]);
    expect(reviewQueues(me)).toEqual([]);
  });

  it("moves My merchants up for a sales agent, its whole job", () => {
    const me: OpsMe = { role: "admin_sales", assigned_queues: [] };
    expect(mainRows(me)).toEqual(["/", "/my-merchants"]);
    expect(moreRows(me)).toEqual([]);
  });

  it("gives a reviewer with no queues the Dashboard only (it says nothing is assigned), not a 403", () => {
    const me: OpsMe = { role: "admin_reviewer", assigned_queues: [] };
    expect(links(me)).toEqual(["/"]);
  });

  it("never lists an unbuilt page", () => {
    const all = links({ role: "admin_super", assigned_queues: [] });
    for (const to of ["/disputes", "/invoicing"]) expect(all).not.toContain(to);
  });

  it("keeps each page one click away: no row hides behind another for the owner", () => {
    const me: OpsMe = { role: "admin_super", assigned_queues: [] };
    const flat = [...opsMenu(me).main.filter((e) => e.kind === "link").map((e) => (e.kind === "link" ? e.link.to : "")), ...moreRows(me)];
    for (const to of ["/", "/bookings", "/services", "/payouts", "/merchants", "/renters", "/garage-orders", "/parts-orders", "/my-merchants", "/communications"]) {
      expect(flat).toContain(to);
    }
  });
});

describe("counts and the Review row", () => {
  const review = OPS_MENU.find((g) => g.id === "review")!.links;

  it("sums a row's queues: car sales with their reports, parts with theirs", () => {
    const sales = review.find((l) => l.to === "/sales")!;
    expect(rowCount(sales, { sales: 2, sale_reports: 3, parts: 9 })).toBe(5);
    expect(rowCount({}, { sales: 2 })).toBe(0);
  });

  it("sends the Review row to the first queue with work waiting, else the first queue", () => {
    expect(reviewTarget(review, { vehicles: 0, drivers: 0, outlets: 4 })).toBe("/outlets");
    expect(reviewTarget(review, { parts_reports: 1 })).toBe("/parts");
    expect(reviewTarget(review, {})).toBe("/vehicles");
    expect(reviewTarget([], {})).toBeNull();
  });
});

describe("landing (2026-12-17)", () => {
  it("lands every role on the Dashboard", () => {
    expect(firstPage()).toBe("/");
  });

  it("keeps a sales agent on the Dashboard, My merchants and Notifications", () => {
    expect(agentMayStay("/")).toBe(true);
    expect(agentMayStay("/notifications")).toBe(true);
    expect(agentMayStay("/my-merchants/new")).toBe(true);
    expect(agentMayStay("/vehicles")).toBe(false);
    expect(agentMayStay("/inbox")).toBe(false);
    expect(agentMayStay("/my-merchantsx")).toBe(false);
  });

  it("sends the old Dashboard and Inbox bookmarks to the Dashboard", () => {
    expect(LEGACY_REDIRECTS.find((r) => r.path === "dashboard")?.to).toBe("/");
    expect(LEGACY_REDIRECTS.find((r) => r.path === "inbox")?.to).toBe("/");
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

  it("puts each queue's count on its menu row, except merchants (the same vehicles and drivers again)", () => {
    for (const q of INBOX_QUEUES) {
      if (q.key === "merchants") continue;
      const link = menuLinks.find((l) => l.to === pathOf(q.to));
      expect(link?.counts ?? [], q.key).toContain(q.key);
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
