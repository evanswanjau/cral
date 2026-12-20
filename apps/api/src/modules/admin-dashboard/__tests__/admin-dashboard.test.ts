import { afterAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../../../app.js";
import { db } from "../../../db/client.js";
import { createTestAdmin, createTestBooking, createVerifiedTestUser } from "../../../test/helpers.js";
import { periodsAt } from "../service.js";

/**
 * The Portal dashboard (2026-12-17). Each section comes back only for a
 * role and queue that can open its pages; every figure is a real query.
 * The test DB is shared with parallel suites, so global figures are checked
 * as bounds and membership, never as exact numbers.
 */

const app = createApp();
const userIds: string[] = [];
const merchantIds: string[] = [];
const bookingIds: string[] = [];
const adminIds: string[] = [];
const HOUR = 60 * 60 * 1000;

afterAll(async () => {
  if (bookingIds.length) await db("bookings").whereIn("id", bookingIds).delete();
  if (merchantIds.length) {
    await db("vehicles").whereIn("merchant_id", merchantIds).delete();
    await db("merchants").whereIn("id", merchantIds).delete();
  }
  if (userIds.length) await db("users").whereIn("id", userIds).delete();
  if (adminIds.length) await db("admin_users").whereIn("id", adminIds).delete();
  await db.destroy();
});

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

async function newAdmin(role: Parameters<typeof createTestAdmin>[0], queues: string[] = []) {
  const a = await createTestAdmin(role, queues);
  adminIds.push(a.adminId);
  return a;
}

async function booking(overrides: Record<string, unknown>) {
  const hirer = await createVerifiedTestUser();
  userIds.push(hirer.userId);
  const b = await createTestBooking(hirer.userId, overrides);
  bookingIds.push(b.bookingId);
  merchantIds.push(b.merchantId);
  userIds.push(b.ownerUserId);
  return b;
}

const dashboard = (token: string) => request(app).get("/admin/dashboard").set(bearer(token));

describe("GET /admin/dashboard", () => {
  it("needs an admin token", async () => {
    const res = await request(app).get("/admin/dashboard");
    expect(res.status).toBe(401);
  });

  it("gives each role only the sections its pages open", async () => {
    const support = await newAdmin("admin_support", ["bookings"]);
    const finance = await newAdmin("admin_finance");
    const bare = await newAdmin("admin_reviewer");
    const reviewer = await newAdmin("admin_reviewer", ["merchants", "renters"]);
    const owner = await newAdmin("admin_super");

    const s = (await dashboard(support.token)).body;
    expect(s.bookings).toBeDefined();
    expect(s.money).toBeUndefined();
    expect(s.signups).toBeUndefined();

    const f = (await dashboard(finance.token)).body;
    expect(f.money).toBeDefined();
    expect(f.bookings).toBeUndefined();
    expect(f.services).toBeUndefined();

    const b = (await dashboard(bare.token)).body;
    expect(Object.keys(b).sort()).toEqual(["chart_days", "generated_at", "today", "week_from"]);

    const r = (await dashboard(reviewer.token)).body;
    expect(r.signups.merchants).toBeDefined();
    expect(r.signups.renters).toBeDefined();
    expect(r.bookings).toBeUndefined();

    const o = (await dashboard(owner.token)).body;
    for (const k of ["bookings", "services", "money", "signups"]) expect(o[k]).toBeDefined();
  });

  it("counts a booking requested today and draws 14 days", async () => {
    const owner = await newAdmin("admin_super");
    const before = (await dashboard(owner.token)).body.bookings.numbers.today.requested as number;
    await booking({ status: "requested", pickup_at: new Date(Date.now() + 48 * HOUR), dropoff_at: new Date(Date.now() + 72 * HOUR) });
    const after = (await dashboard(owner.token)).body;
    expect(after.bookings.numbers.today.requested).toBeGreaterThanOrEqual(before + 1);
    expect(after.bookings.per_day).toHaveLength(14);
    expect(after.bookings.per_day[13].day).toBe(after.today);
    expect(after.bookings.per_day[13].requested).toBeGreaterThanOrEqual(1);
    for (const day of after.bookings.per_day) expect(Number.isInteger(day.confirmed)).toBe(true);
    // Money draws the same 14 days, in integer cents.
    expect(after.money.per_day.map((x: { day: string }) => x.day)).toEqual(after.bookings.per_day.map((x: { day: string }) => x.day));
    for (const day of after.money.per_day) {
      expect(day.taken).toMatchObject({ currency: "KES" });
      expect(Number.isInteger(day.taken.amount)).toBe(true);
      expect(Number.isInteger(day.fee.amount)).toBe(true);
    }
  });

  it("draws 7 or 30 days when asked, and 14 for anything else", async () => {
    const owner = await newAdmin("admin_super");
    for (const [asked, drawn] of [["7", 7], ["30", 30], ["9", 14], ["x", 14]] as const) {
      const r = (await request(app).get(`/admin/dashboard?days=${asked}`).set(bearer(owner.token))).body;
      expect(r.chart_days).toBe(drawn);
      expect(r.bookings.per_day).toHaveLength(drawn);
      expect(r.money.per_day).toHaveLength(drawn);
      expect(r.bookings.per_day[drawn - 1].day).toBe(r.today);
    }
  });

  it("lists an overdue return before a pickup due later today, and leaves out one due in two days", async () => {
    const owner = await newAdmin("admin_super");
    const late = await booking({ status: "active", pickup_at: new Date(Date.now() - 48 * HOUR), dropoff_at: new Date(Date.now() - 2 * HOUR) });
    const soon = await booking({ status: "confirmed", pickup_at: new Date(Date.now() + 3 * HOUR), dropoff_at: new Date(Date.now() + 30 * HOUR) });
    const far = await booking({ status: "confirmed", pickup_at: new Date(Date.now() + 48 * HOUR), dropoff_at: new Date(Date.now() + 72 * HOUR) });
    const due = (await dashboard(owner.token)).body.bookings.due as { items: Array<{ booking_id: string; kind: string; overdue: boolean }>; total: number; overdue: number; upcoming: number };
    expect(due.overdue + due.upcoming).toBe(due.total);
    expect(due.upcoming).toBeGreaterThanOrEqual(1);
    const ids = due.items.map((i) => i.booking_id);
    expect(due.overdue).toBeGreaterThanOrEqual(1);
    // Overdue rows always sort first.
    const firstOnTime = due.items.findIndex((i) => !i.overdue);
    const lastOverdue = due.items.map((i) => i.overdue).lastIndexOf(true);
    if (firstOnTime !== -1) expect(lastOverdue).toBeLessThan(firstOnTime);
    if (ids.includes(late.bookingId)) expect(due.items.find((i) => i.booking_id === late.bookingId)).toMatchObject({ kind: "return", overdue: true });
    if (ids.includes(soon.bookingId)) expect(due.items.find((i) => i.booking_id === soon.bookingId)).toMatchObject({ kind: "pickup", overdue: false });
    expect(ids).not.toContain(far.bookingId);
  });

  it("shows a flagged booking with its reason", async () => {
    const support = await newAdmin("admin_support", ["bookings"]);
    const b = await booking({ status: "confirmed" });
    await request(app).put(`/admin/bookings/${b.bookingId}/flag`).set(bearer(support.token)).send({ reason: "Renter called twice" });
    const flagged = (await dashboard(support.token)).body.bookings.flagged as { total: number; items: Array<{ booking_id: string; reason: string }> };
    expect(flagged.total).toBeGreaterThanOrEqual(1);
    expect(flagged.items.find((i) => i.booking_id === b.bookingId)).toMatchObject({ reason: "Renter called twice" });
  });

  it("sends money as integer cents in KES", async () => {
    const finance = await newAdmin("admin_finance");
    const m = (await dashboard(finance.token)).body.money;
    for (const k of ["today", "yesterday", "week", "last_week", "last_week_so_far"]) {
      expect(Number.isInteger(m.numbers[k].taken.amount)).toBe(true);
      expect(m.numbers[k].fee.currency).toBe("KES");
      expect(Number.isInteger(m.numbers[k].payouts_cut.count)).toBe(true);
    }
    expect(m.runs_waiting.total).toBeGreaterThanOrEqual(m.runs_waiting.items.length);
  });
});

describe("periodsAt", () => {
  it("cuts days and weeks on Nairobi midnight", () => {
    // Wednesday 2026-12-16 at 01:30 in Nairobi is 22:30 UTC on Tuesday.
    const now = new Date("2026-12-15T22:30:00.000Z");
    const p = Object.fromEntries(periodsAt(now).map((r) => [r.key, r]));
    expect(p.today!.start.toISOString()).toBe("2026-12-15T21:00:00.000Z");
    expect(p.yesterday!.start.toISOString()).toBe("2026-12-14T21:00:00.000Z");
    expect(p.yesterday!.end.toISOString()).toBe("2026-12-15T21:00:00.000Z");
    // The week starts Monday 2026-12-14, Nairobi midnight.
    expect(p.week!.start.toISOString()).toBe("2026-12-13T21:00:00.000Z");
    expect(p.last_week!.start.toISOString()).toBe("2026-12-06T21:00:00.000Z");
    expect(p.last_week!.end.toISOString()).toBe("2026-12-13T21:00:00.000Z");
    // The same stretch a week earlier: two days and 01:30 into the week.
    expect(p.last_week_so_far!.start.toISOString()).toBe("2026-12-06T21:00:00.000Z");
    expect(p.last_week_so_far!.end.toISOString()).toBe("2026-12-08T22:30:00.000Z");
  });
});
