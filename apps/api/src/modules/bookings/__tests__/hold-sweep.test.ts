import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { ulid } from "ulid";
import { createApp } from "../../../app.js";
import { db } from "../../../db/client.js";
import { generateId } from "../../../lib/ids.js";
import { setHireSettingsKeyForTests } from "../../../lib/hire-settings.js";
import {
  copyTestBooking,
  createTestHire,
  createVerifiedTestUser,
  deleteTestHires,
  markBookingPaid,
} from "../../../test/helpers.js";
import { handleCallback } from "../../payments/service.js";
import { sweepHolds } from "../hold-sweep.js";
import { expireStaleBookingRequests } from "../service.js";

/**
 * Releasing dates nobody paid for, and the requests that waited for them
 * (hire safety HS3). Every sweep here names its bookings, so it never
 * touches another file's.
 */

const app = createApp();
const KEY = `hire.payment_required.s-${ulid().slice(-12).toLowerCase()}`;
const userIds: string[] = [];
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(Date.now() - ms);
const ahead = (ms: number) => new Date(Date.now() + ms);

beforeAll(() => setHireSettingsKeyForTests(KEY));
afterEach(async () => {
  await db("platform_settings").where({ key: KEY }).delete();
});
afterAll(async () => {
  await deleteTestHires(userIds);
  await db.destroy();
});

const row = (id: string) => db("bookings").where({ id }).first();
const sweep = (...ids: string[]) => sweepHolds(new Date(), ids);
const titlesFor = (bookingId: string) => db("notifications").where({ subject_id: bookingId }).orderBy("created_at").pluck("title");
const overduePay = { hold_step: "pay", hold_due_at: ago(1000) };

/** A prompt on the renter's phone, sent `age` ms ago. */
async function prompt(bookingId: string, age = 0) {
  const reference = ulid();
  await db("payment_requests").insert({
    id: generateId("payment"),
    booking_id: bookingId,
    purpose: "full",
    amount_amount: 500_000,
    amount_currency: "KES",
    phone: "+254712345678",
    status: "pending",
    provider: "console",
    provider_request_id: reference,
    created_at: ago(age),
    expires_at: new Date(Date.now() - age + 5 * 60_000),
  });
  return () =>
    handleCallback(
      { reference, succeeded: true, receipt: `R${reference.slice(-8)}`, amountShillings: null },
      { ip: null, requestId: null },
    );
}

/** Another renter's request for the same car and dates. */
async function rival(bookingId: string, overrides: Record<string, unknown> = {}) {
  const other = await createVerifiedTestUser();
  userIds.push(other.userId);
  const id = await copyTestBooking(bookingId, {
    hirer_id: other.userId,
    status: "requested",
    response_due_at: ago(HOUR),
    hold_step: null,
    hold_due_at: null,
    ...overrides,
  });
  return { id, hirerId: other.userId };
}

describe("releasing", () => {
  it("releases a pay hold past its deadline: expired, close_reason not_paid, no refund row, handovers closed", async () => {
    const h = await createTestHire(userIds, overduePay);
    const handoverId = generateId("handover");
    await db("handovers").insert({
      id: handoverId,
      booking_id: h.bookingId,
      kind: "pickup",
      state: "otp_sent",
      otp_attempts: 0,
      expires_at: ahead(HOUR),
    });

    expect((await sweep(h.bookingId)).released).toBe(1);
    expect(await row(h.bookingId)).toMatchObject({
      status: "expired",
      close_reason: "not_paid",
      hold_step: null,
      hold_due_at: null,
      commission_amount: 0,
      merchant_net_amount: 0,
      refund_amount: null,
    });
    expect(await db("refunds").where({ booking_id: h.bookingId })).toHaveLength(0);
    expect((await db("handovers").where({ id: handoverId }).first()).state).toBe("expired");
    expect(await db("audit_log").where({ entity_id: h.bookingId, action: "booking.hold_released" })).toHaveLength(1);
    expect(await db("booking_events").where({ booking_id: h.bookingId, kind: "hold_released" })).toHaveLength(1);

    const notes = await db("notifications").where({ subject_id: h.bookingId });
    expect(notes.find((n) => n.user_id === h.hirerId)?.body).toContain("Nothing was charged.");
    expect(notes.find((n) => n.merchant_id === h.merchantId)?.title).toContain("dates open again");

    // Once.
    expect((await sweep(h.bookingId)).released).toBe(0);
  });

  it("releases a papers hold past 24 h with papers_not_cleared", async () => {
    const h = await createTestHire(userIds, { hold_step: "papers", hold_due_at: ago(1000) }, { national_id: "pending" });
    expect((await sweep(h.bookingId)).released).toBe(1);
    expect(await row(h.bookingId)).toMatchObject({ status: "expired", close_reason: "papers_not_cleared" });
  });

  it("never releases a paid booking", async () => {
    const h = await createTestHire(userIds);
    await markBookingPaid(h.bookingId);
    // Even with a deadline left on it by mistake.
    await db("bookings").where({ id: h.bookingId }).update(overduePay);
    expect((await sweep(h.bookingId)).released).toBe(0);
    expect((await row(h.bookingId)).status).toBe("confirmed");
  });

  it("releases a booking with only its deposit paid, and sends the deposit back", async () => {
    const h = await createTestHire(userIds);
    const paymentId = await markBookingPaid(h.bookingId);
    await db("payment_requests").where({ id: paymentId }).update({ purpose: "deposit", amount_amount: 75_000 });
    await db("bookings").where({ id: h.bookingId }).update(overduePay);

    expect((await sweep(h.bookingId)).released).toBe(1);
    expect(await row(h.bookingId)).toMatchObject({ status: "expired", refund_amount: 75_000 });
    const refunds = await db("refunds").where({ booking_id: h.bookingId });
    expect(refunds).toHaveLength(1);
    expect(refunds[0]).toMatchObject({ reason: "expired", amount_amount: 75_000 });
  });

  it("waits while a prompt under 15 minutes old is pending; releases once it is older", async () => {
    const h = await createTestHire(userIds, overduePay);
    await prompt(h.bookingId, 14 * 60_000);
    expect((await sweep(h.bookingId)).released).toBe(0);

    await db("payment_requests").where({ booking_id: h.bookingId }).update({ created_at: ago(16 * 60_000) });
    expect((await sweep(h.bookingId)).released).toBe(1);
  });

  it("release and settlement at once: either paid and confirmed, or expired with one booking_closed refund", async () => {
    for (let i = 0; i < 4; i++) {
      const h = await createTestHire(userIds, overduePay);
      // Old enough that the sweep doesn't wait for it.
      const settle = await prompt(h.bookingId, 20 * 60_000);
      await Promise.all([sweep(h.bookingId), settle()]);

      const b = await row(h.bookingId);
      const refunds = await db("refunds").where({ booking_id: h.bookingId });
      if (b.status === "confirmed") {
        expect(b.payment_request_id).not.toBeNull();
        expect(refunds).toHaveLength(0);
      } else {
        expect(b).toMatchObject({ status: "expired", payment_request_id: null });
        expect(refunds).toHaveLength(1);
        expect(refunds[0]).toMatchObject({ reason: "booking_closed", amount_amount: 500_000 });
      }
    }
  });
});

describe("keeping the clock right", () => {
  it("gives a confirmed, unpaid, unfinished booking with no hold 24 h; leaves one whose hire is over alone", async () => {
    const open = await createTestHire(userIds, {}, { national_id: "pending" });
    const over = await createTestHire(userIds, { pickup_at: ago(3 * DAY), dropoff_at: ago(DAY) });
    expect(await sweep(open.bookingId, over.bookingId)).toEqual({ started: 1, reminded: 0, released: 0 });

    const b = await row(open.bookingId);
    expect(b.hold_step).toBe("papers");
    expect(Math.abs(b.hold_due_at.getTime() - Date.now() - DAY)).toBeLessThan(60_000);
    expect(await titlesFor(open.bookingId)).toEqual([`${b.ref}: your dates now have a deadline`]);
    expect(await row(over.bookingId)).toMatchObject({ status: "confirmed", hold_step: null });
  });

  it("moves a papers hold to pay when the clearing decision was missed", async () => {
    // Past its deadline too: CRAL had cleared them, so the renter gets to pay.
    const h = await createTestHire(userIds, { hold_step: "papers", hold_due_at: ago(1000) });
    expect((await sweep(h.bookingId)).released).toBe(0);
    const b = await row(h.bookingId);
    expect(b.hold_step).toBe("pay");
    expect(b.hold_due_at.getTime()).toBeGreaterThan(Date.now());
    expect(await titlesFor(h.bookingId)).toEqual([`${b.ref}: you can pay now`]);
  });

  it("reminds once, with 2 h or less left, only if the pay window was over 3 h", async () => {
    const early = await createTestHire(userIds, { hold_step: "pay", hold_due_at: ahead(3 * HOUR) });
    const soon = await createTestHire(userIds, { hold_step: "pay", hold_due_at: ahead(HOUR) });
    // Pickup in 2 hours, so the whole window is 2 hours: accepted and paid for in one sitting.
    const short = await createTestHire(userIds, { status: "requested", pickup_at: ahead(2 * HOUR) });
    const accepted = await request(app)
      .post(`/merchant/bookings/${short.bookingId}/confirm`)
      .set({ Authorization: `Bearer ${short.ownerToken}`, "Idempotency-Key": ulid() });
    expect(accepted.status).toBe(200);

    const ids = [early.bookingId, soon.bookingId, short.bookingId];
    expect((await sweep(...ids)).reminded).toBe(1);
    expect((await sweep(...ids)).reminded).toBe(0);
    const ref = (await row(soon.bookingId)).ref;
    expect(await titlesFor(soon.bookingId)).toEqual([`${ref}: not paid yet`]);
    expect(await titlesFor(early.bookingId)).toEqual([]);
  });

  it("switch off: does nothing", async () => {
    await db("platform_settings").insert({ key: KEY, value: JSON.stringify(false) });
    const h = await createTestHire(userIds, overduePay);
    const bare = await createTestHire(userIds);
    expect(await sweep(h.bookingId, bare.bookingId)).toEqual({ started: 0, reminded: 0, released: 0 });
    expect((await row(h.bookingId)).status).toBe("confirmed");
    expect((await row(bare.bookingId)).hold_step).toBeNull();
  });
});

describe("requests waiting for the same dates", () => {
  it("a waiting request past its 12 h does not expire while another booking has a live hold; it does once its own pickup passes", async () => {
    const h = await createTestHire(userIds, { hold_step: "pay", hold_due_at: ahead(HOUR) });
    const waiting = await rival(h.bookingId);
    await expireStaleBookingRequests(new Date(), [waiting.id]);
    expect((await row(waiting.id)).status).toBe("requested");

    await db("bookings").where({ id: waiting.id }).update({ pickup_at: ago(1000) });
    await expireStaleBookingRequests(new Date(), [waiting.id]);
    expect((await row(waiting.id)).status).toBe("expired");
  });

  it("on release or cancel, waiting requests get 12 h and open quotes 48 h from now", async () => {
    const h = await createTestHire(userIds, overduePay);
    const waiting = await rival(h.bookingId);
    const quoted = await rival(h.bookingId, {
      status: "quoted",
      response_due_at: null,
      quoted_at: ago(DAY),
      quote_expires_at: ago(HOUR),
    });
    await sweep(h.bookingId);
    const near = (at: Date, ms: number) => expect(Math.abs(at.getTime() - Date.now() - ms)).toBeLessThan(60_000);
    near((await row(waiting.id)).response_due_at, 12 * HOUR);
    near((await row(quoted.id)).quote_expires_at, 48 * HOUR);
    expect(await titlesFor(waiting.id)).toEqual([`${(await row(waiting.id)).ref}: dates free again`]);

    const c = await createTestHire(userIds);
    const second = await rival(c.bookingId);
    const cancelled = await request(app)
      .post(`/bookings/${c.bookingId}/cancel`)
      .set({ Authorization: `Bearer ${c.hirerToken}`, "Idempotency-Key": ulid() })
      .send({});
    expect(cancelled.status).toBe(200);
    near((await row(second.id)).response_due_at, 12 * HOUR);
  });

  it("on payment, overlapping requests are declined with dates_taken and their renters notified; other dates are untouched", async () => {
    const h = await createTestHire(userIds, { hold_step: "pay", hold_due_at: ahead(HOUR) });
    const clash = await rival(h.bookingId, { response_due_at: ahead(HOUR) });
    const later = await rival(h.bookingId, {
      response_due_at: ahead(HOUR),
      pickup_at: ahead(20 * DAY),
      dropoff_at: ahead(22 * DAY),
    });
    await (await prompt(h.bookingId))();

    expect(await row(h.bookingId)).toMatchObject({ status: "confirmed", hold_step: null, hold_due_at: null });
    expect(await row(clash.id)).toMatchObject({ status: "declined", decline_reason_code: "dates_taken" });
    const told = await db("notifications").where({ user_id: clash.hirerId, subject_id: clash.id });
    expect(told).toHaveLength(1);
    expect(told[0].title).toContain("dates taken");
    expect((await row(later.id)).status).toBe("requested");
  });
});
