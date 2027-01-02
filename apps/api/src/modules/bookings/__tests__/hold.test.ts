import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { ulid } from "ulid";
import { createApp } from "../../../app.js";
import { db } from "../../../db/client.js";
import { setHireSettingsKeyForTests } from "../../../lib/hire-settings.js";
import {
  copyTestBooking,
  createTestAdmin,
  createTestHire,
  createVerifiedTestUser,
  deleteTestHires,
  markBookingPaid,
  type TestPapers,
} from "../../../test/helpers.js";

/**
 * When an accepted hire's clock starts, moves and stops a payment (hire
 * safety HS3). Releasing it is `hold-sweep.test.ts`.
 */

const app = createApp();
const KEY = `hire.payment_required.h-${ulid().slice(-12).toLowerCase()}`;
const userIds: string[] = [];
const adminIds: string[] = [];
const HOUR = 60 * 60 * 1000;
const PENDING: TestPapers = { national_id: "pending", driving_licence: "pending" };

beforeAll(() => setHireSettingsKeyForTests(KEY));
afterEach(async () => {
  await db("platform_settings").where({ key: KEY }).delete();
});
afterAll(async () => {
  await deleteTestHires(userIds);
  if (adminIds.length) await db("admin_users").whereIn("id", adminIds).delete();
  await db.destroy();
});

const headers = (token: string) => ({ Authorization: `Bearer ${token}`, "Idempotency-Key": `h-${ulid()}` });
const accept = (h: { ownerToken: string; bookingId: string }) =>
  request(app).post(`/merchant/bookings/${h.bookingId}/confirm`).set(headers(h.ownerToken));
const pay = (h: { hirerToken: string; bookingId: string }) =>
  request(app).post(`/bookings/${h.bookingId}/pay`).set(headers(h.hirerToken)).send({ purpose: "full", phone: "0712345678" });
const row = (id: string) => db("bookings").where({ id }).first();

let opsToken: string | null = null;
async function decide(userId: string, kind: string, decision: "accept" | "reject") {
  if (!opsToken) {
    const a = await createTestAdmin("admin_super");
    adminIds.push(a.adminId);
    opsToken = a.token;
  }
  const res = await request(app)
    .post(`/admin/renters/${userId}/documents/${kind}/decision`)
    .set(headers(opsToken))
    .send(decision === "accept" ? { decision } : { decision, note: "The photo is blurred" });
  expect(res.status).toBe(200);
}

/** `due` is this many hours from now, give or take a minute. */
function expectDueIn(due: Date, hours: number) {
  expect(Math.abs(due.getTime() - Date.now() - hours * HOUR)).toBeLessThan(60_000);
}

describe("accepting starts the clock", () => {
  it("accept with cleared papers starts at pay; without, at papers", async () => {
    const ready = await createTestHire(userIds, { status: "requested" });
    expect((await accept(ready)).status).toBe(200);
    const a = await row(ready.bookingId);
    expect(a.hold_step).toBe("pay");
    expectDueIn(a.hold_due_at, 12);

    const waiting = await createTestHire(userIds, { status: "requested" }, PENDING);
    expect((await accept(waiting)).status).toBe(200);
    const b = await row(waiting.bookingId);
    expect(b.hold_step).toBe("papers");
    expectDueIn(b.hold_due_at, 24);

    const note = await db("notifications").where({ user_id: waiting.hirerId, subject_id: waiting.bookingId }).first();
    expect(note.title).toBe(`${b.ref} accepted`);
    expect(note.body).toMatch(/held for you until \w{3} \d{1,2}:\d{2} [ap]m while CRAL checks your papers/);
  });

  it("accepting a quote starts the hold the same way", async () => {
    const h = await createTestHire(userIds, {
      status: "quoted",
      quoted_at: new Date(),
      quote_expires_at: new Date(Date.now() + 24 * HOUR),
    });
    const res = await request(app).post(`/bookings/${h.bookingId}/accept-quote`).set(headers(h.hirerToken));
    expect(res.status).toBe(200);
    const b = await row(h.bookingId);
    expect(b.hold_step).toBe("pay");
    expectDueIn(b.hold_due_at, 12);
  });

  it("switch off: accept sets no hold and pay has no deadline", async () => {
    await db("platform_settings").insert({ key: KEY, value: JSON.stringify(false) });
    const h = await createTestHire(userIds, { status: "requested" });
    expect((await accept(h)).status).toBe(200);
    expect(await row(h.bookingId)).toMatchObject({ status: "confirmed", hold_step: null, hold_due_at: null });

    // One left over from when it was on stops nothing either.
    await db("bookings").where({ id: h.bookingId }).update({ hold_step: "pay", hold_due_at: new Date(Date.now() - HOUR) });
    expect((await pay(h)).status).toBe(202);
  });
});

describe("Ops deciding a paper moves the clock", () => {
  it("clearing the ID alone does not start the clock when a licence is needed; clearing both does, on every waiting booking", async () => {
    const h = await createTestHire(userIds, { status: "requested" }, PENDING);
    expect((await accept(h)).status).toBe(200);
    const second = await copyTestBooking(h.bookingId, {
      pickup_at: new Date(Date.now() + 10 * 24 * HOUR),
      dropoff_at: new Date(Date.now() + 12 * 24 * HOUR),
    });

    await decide(h.hirerId, "national_id", "accept");
    expect((await row(h.bookingId)).hold_step).toBe("papers");

    await decide(h.hirerId, "driving_licence", "accept");
    for (const id of [h.bookingId, second]) {
      const b = await row(id);
      expect(b.hold_step).toBe("pay");
      expectDueIn(b.hold_due_at, 12);
      const titles = await db("notifications").where({ user_id: h.hirerId, subject_id: id }).pluck("title");
      expect(titles).toContain(`${b.ref}: you can pay now`);
    }
  });

  it("Ops rejecting a paper that was `ok` during pay returns to papers with 24 h; a second time leaves the deadline", async () => {
    const h = await createTestHire(userIds, { status: "requested" });
    await accept(h);

    await decide(h.hirerId, "driving_licence", "reject");
    const back = await row(h.bookingId);
    expect(back).toMatchObject({ hold_step: "papers", hold_restarted: true });
    expectDueIn(back.hold_due_at, 24);

    await decide(h.hirerId, "driving_licence", "accept");
    const paying = await row(h.bookingId);
    expect(paying.hold_step).toBe("pay");

    await decide(h.hirerId, "driving_licence", "reject");
    const again = await row(h.bookingId);
    expect(again.hold_step).toBe("pay");
    expect(again.hold_due_at).toEqual(paying.hold_due_at);
  });

  it("Ops rejecting a paper that was `pending` moves nothing", async () => {
    const h = await createTestHire(userIds, { status: "requested" }, { national_id: "ok", driving_licence: "pending" });
    await accept(h);
    const before = await row(h.bookingId);
    await decide(h.hirerId, "driving_licence", "reject");
    const after = await row(h.bookingId);
    expect(after.hold_step).toBe("papers");
    expect(after.hold_due_at).toEqual(before.hold_due_at);
    expect(after.hold_restarted).toBe(false);
  });

  it("the renter replacing a cleared paper moves nothing, and pay is 422 papers_not_cleared", async () => {
    const h = await createTestHire(userIds, { status: "requested" });
    await accept(h);
    const before = await row(h.bookingId);
    // What a re-upload leaves behind: the paper waiting to be read again.
    await db("documents").where({ user_id: h.hirerId, kind: "driving_licence" }).update({ review_state: "pending" });

    const res = await pay(h);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("papers_not_cleared");
    const after = await row(h.bookingId);
    expect(after.hold_step).toBe("pay");
    expect(after.hold_due_at).toEqual(before.hold_due_at);
  });
});

describe("paying", () => {
  it("pay after the pay deadline is 409 hold_ended, before any sweep", async () => {
    const h = await createTestHire(userIds, { hold_step: "pay", hold_due_at: new Date(Date.now() - 1000) });
    const res = await pay(h);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("hold_ended");
    expect(await db("payment_requests").where({ booking_id: h.bookingId })).toHaveLength(0);

    await db("bookings").where({ id: h.bookingId }).update({ hold_due_at: new Date(Date.now() + HOUR) });
    expect((await pay(h)).status).toBe(202);
  });
});

describe("what the owner sees (HS5)", () => {
  const open = async (h: { ownerToken: string; bookingId: string }) => {
    const res = await request(app).get(`/merchant/bookings/${h.bookingId}`).set({ Authorization: `Bearer ${h.ownerToken}` });
    expect(res.status).toBe(200);
    return res.body;
  };

  it("the hold on an accepted hire, then paid", async () => {
    const due = new Date(Date.now() + 5 * HOUR);
    const h = await createTestHire(userIds, { hold_step: "pay", hold_due_at: due });
    expect(await open(h)).toMatchObject({
      hold: { step: "pay", due_at: due.toISOString() },
      payment_state: "unpaid",
      payment_required: true,
      dates_held: null,
      close_reason: null,
      late_fee_applies: false,
    });
    await markBookingPaid(h.bookingId);
    expect(await open(h)).toMatchObject({ hold: null, payment_state: "paid", late_fee_applies: true });

    // Paid, but CRAL withdrew a paper: nobody owes a fee.
    await db("documents").where({ user_id: h.hirerId, kind: "national_id" }).update({ review_state: "rejected" });
    expect((await open(h)).late_fee_applies).toBe(false);
  });

  it("a request whose dates are held says until when, never by whom, and can still be declined", async () => {
    const h = await createTestHire(userIds, { status: "requested" });
    expect((await open(h)).dates_held).toBeNull();
    const other = await createVerifiedTestUser();
    userIds.push(other.userId);
    await db("users").where({ id: other.userId }).update({ full_name: "Zawadi Otherrenter" });
    const due = new Date(Date.now() + 5 * HOUR);
    const holder = await copyTestBooking(h.bookingId, { hirer_id: other.userId, status: "confirmed", hold_step: "pay", hold_due_at: due });

    const held = await open(h);
    expect(held.dates_held).toEqual({ until: due.toISOString() });
    expect(JSON.stringify(held)).not.toMatch(/Otherrenter/);
    expect(JSON.stringify(held)).not.toContain(other.userId);

    await markBookingPaid(holder);
    expect((await open(h)).dates_held).toEqual({ until: null });

    const res = await request(app)
      .post(`/merchant/bookings/${h.bookingId}/decline`)
      .set(headers(h.ownerToken))
      .send({ reason_code: "not_free" });
    expect(res.status).toBe(200);
  });

  it("payment_required follows the switch", async () => {
    await db("platform_settings").insert({ key: KEY, value: JSON.stringify(false) });
    const h = await createTestHire(userIds);
    expect((await open(h)).payment_required).toBe(false);
  });
});
