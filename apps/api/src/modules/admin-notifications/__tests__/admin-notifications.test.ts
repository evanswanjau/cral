import { afterAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../../../app.js";
import { db } from "../../../db/client.js";
import { createTestAdmin, createTestBooking, createVerifiedTestUser } from "../../../test/helpers.js";
import { notifyAdmins } from "../../../lib/admin-notifications.js";
import { notifyOverdueHandovers } from "../service.js";

/**
 * The Portal bell (2026-12-17): a notification reaches only the admins
 * whose role and queue open its page, is written in the event's own
 * transaction, is read and marked only by its owner, and lists unread
 * first on a cursor. Admin rows cascade their notifications on cleanup.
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

async function booking(overrides: Record<string, unknown> = {}) {
  const hirer = await createVerifiedTestUser();
  userIds.push(hirer.userId);
  const b = await createTestBooking(hirer.userId, overrides);
  bookingIds.push(b.bookingId);
  merchantIds.push(b.merchantId);
  userIds.push(b.ownerUserId);
  return b;
}

const mine = (adminId: string, href?: string) => {
  const q = db("admin_notifications").where({ admin_id: adminId });
  return href ? q.where({ href }) : q;
};

describe("fan-out", () => {
  it("reaches only admins whose role and queue open the page", async () => {
    const support = await newAdmin("admin_support", ["bookings"]);
    const supportNoQueue = await newAdmin("admin_support");
    const finance = await newAdmin("admin_finance");
    const owner = await newAdmin("admin_super");
    const href = `/bookings/bkg_TEST${Date.now()}`;
    await db.transaction((trx) => notifyAdmins(trx, { kind: "booking_requested", title: "CB-1 booking request", href }));
    expect(await mine(support.adminId, href)).toHaveLength(1);
    expect(await mine(owner.adminId, href)).toHaveLength(1);
    expect(await mine(supportNoQueue.adminId, href)).toHaveLength(0);
    expect(await mine(finance.adminId, href)).toHaveLength(0);
  });

  it("skips an admin being deleted at that moment, and still tells the rest", async () => {
    const leaving = await newAdmin("admin_super");
    const owner = await newAdmin("admin_super");
    const href = `/bookings/bkg_GONE${Date.now()}`;
    await db.transaction(async (removal) => {
      await removal("admin_users").where({ id: leaving.adminId }).delete();
      // The delete is not committed yet: this must neither wait for it nor fail.
      await db.transaction((trx) => notifyAdmins(trx, { kind: "booking_requested", title: "CB-3 booking request", href }));
    });
    expect(await mine(owner.adminId, href)).toHaveLength(1);
    expect(await mine(leaving.adminId, href)).toHaveLength(0);
  });

  it("leaves the flagger out and tells the rest of bookings Ops", async () => {
    const flagger = await newAdmin("admin_support", ["bookings"]);
    const colleague = await newAdmin("admin_support", ["bookings"]);
    const b = await booking();
    const res = await request(app).put(`/admin/bookings/${b.bookingId}/flag`).set(bearer(flagger.token)).send({ reason: "Owner not answering" });
    expect(res.status).toBe(200);
    const href = `/bookings/${b.bookingId}`;
    expect(await mine(flagger.adminId, href)).toHaveLength(0);
    const [row] = await mine(colleague.adminId, href);
    expect(row).toMatchObject({ kind: "booking_flagged", body: "Owner not answering", read_at: null });
  });

  it("is rolled back with the event that caused it", async () => {
    const support = await newAdmin("admin_support", ["bookings"]);
    const href = `/bookings/bkg_ROLLBACK${Date.now()}`;
    await expect(
      db.transaction(async (trx) => {
        await notifyAdmins(trx, { kind: "booking_cancelled", title: "CB-2 cancelled", href });
        throw new Error("the event failed");
      }),
    ).rejects.toThrow("the event failed");
    expect(await mine(support.adminId, href)).toHaveLength(0);
  });

  it("says an overdue return once, however often the sweep runs", async () => {
    const support = await newAdmin("admin_support", ["bookings"]);
    const b = await booking({ status: "active", pickup_at: new Date(Date.now() - 48 * HOUR), dropoff_at: new Date(Date.now() - HOUR) });
    await notifyOverdueHandovers();
    await notifyOverdueHandovers();
    const rows = await mine(support.adminId, `/bookings/${b.bookingId}`);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "return_overdue" });
  });
});

describe("the bell's endpoints", () => {
  it("counts, lists unread first on a cursor, and marks read", async () => {
    const finance = await newAdmin("admin_finance");
    const other = await newAdmin("admin_finance");
    // Five rows, oldest first (every Finance admin gets them; `other` too).
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) {
      const href = `/payouts/pot_TEST${Date.now()}${i}`;
      await db.transaction((trx) => notifyAdmins(trx, { kind: "payout_run_cut", title: `Run ${i}`, href }));
      const [row] = await mine(finance.adminId, href);
      ids.push(row.id as string);
    }
    // The oldest two are read already.
    await db("admin_notifications").whereIn("id", ids.slice(0, 2)).update({ read_at: new Date() });

    const count = await request(app).get("/admin/notifications/unread-count").set(bearer(finance.token));
    expect(count.status).toBe(200);
    expect(count.body.count).toBeGreaterThanOrEqual(3);

    // Walk every page two at a time: every unread row comes before every read one.
    const seen: Array<{ id: string; read_at: string | null }> = [];
    let cursor: string | null = null;
    do {
      const res: request.Response = await request(app)
        .get("/admin/notifications")
        .query({ limit: 2, ...(cursor ? { cursor } : {}) })
        .set(bearer(finance.token));
      expect(res.status).toBe(200);
      seen.push(...res.body.items);
      cursor = res.body.next_cursor;
    } while (cursor);
    const mineSeen = seen.filter((n) => ids.includes(n.id));
    expect(mineSeen.map((n) => n.id)).toEqual([ids[4], ids[3], ids[2], ids[1], ids[0]]);
    const firstRead = seen.findIndex((n) => n.read_at !== null);
    if (firstRead !== -1) expect(seen.slice(firstRead).every((n) => n.read_at !== null)).toBe(true);
    expect(new Set(seen.map((n) => n.id)).size).toBe(seen.length);

    // Unread only.
    const unread = await request(app).get("/admin/notifications").query({ status: "unread", limit: 50 }).set(bearer(finance.token));
    expect(unread.body.items.every((n: { read_at: string | null }) => n.read_at === null)).toBe(true);
    expect(unread.body.counts.unread).toBe(unread.body.total);

    // Someone else's id is a 404; one's own is marked read and audited.
    const theirs = await request(app).post(`/admin/notifications/${ids[4]}/read`).set(bearer(other.token));
    expect(theirs.status).toBe(404);
    const read = await request(app).post(`/admin/notifications/${ids[4]}/read`).set(bearer(finance.token));
    expect(read.status).toBe(200);
    expect(read.body.read_at).not.toBeNull();
    const audit = await db("audit_log").where({ action: "admin_notification.read", entity_id: ids[4] });
    expect(audit).toHaveLength(1);
    // Again: unchanged, no second audit row.
    await request(app).post(`/admin/notifications/${ids[4]}/read`).set(bearer(finance.token));
    expect(await db("audit_log").where({ action: "admin_notification.read", entity_id: ids[4] })).toHaveLength(1);

    const all = await request(app).post("/admin/notifications/read-all").set(bearer(finance.token));
    expect(all.status).toBe(200);
    expect(all.body.updated).toBeGreaterThanOrEqual(2);
    // A parallel suite may cut a run meanwhile, so check these five, not the count.
    expect((await db("admin_notifications").whereIn("id", ids)).every((n: { read_at: Date | null }) => n.read_at !== null)).toBe(true);
  });

  it("polling the count leaves the idle clock alone", async () => {
    const support = await newAdmin("admin_support", ["bookings"]);
    const seenAt = new Date(Date.now() - 5 * 60 * 1000);
    await db("admin_sessions").where({ admin_user_id: support.adminId }).update({ last_seen_at: seenAt });
    await request(app).get("/admin/notifications/unread-count").set(bearer(support.token));
    const session = await db("admin_sessions").where({ admin_user_id: support.adminId }).first();
    expect((session.last_seen_at as Date).getTime()).toBe(seenAt.getTime());
  });
});
