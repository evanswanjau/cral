import { afterAll, describe, expect, it } from "vitest";
import request from "supertest";
import { ulid } from "ulid";
import { createApp } from "../../../app.js";
import { db } from "../../../db/client.js";
import { generateId } from "../../../lib/ids.js";
import { accessTokenFor, createTestBooking, createVerifiedTestUser, deleteTestHires } from "../../../test/helpers.js";
import { handleCallback } from "../service.js";

/**
 * Money that lands on a booking late or twice goes back, once (hire safety
 * HS1). The console adapter's callback body is `ParsedCallback` itself, and
 * its refund rail settles inside its own ack, so a sent refund reads
 * `success` here.
 */

const app = createApp();
const userIds: string[] = [];
const DAY = 24 * 60 * 60 * 1000;
const PAID = 500_000;

afterAll(async () => {
  await deleteTestHires(userIds);
  await db.destroy();
});

async function hire(status: string) {
  const hirer = await createVerifiedTestUser();
  const b = await createTestBooking(hirer.userId, {
    status,
    pickup_at: new Date(Date.now() + 2 * DAY),
    dropoff_at: new Date(Date.now() + 4 * DAY),
  });
  userIds.push(hirer.userId, b.ownerUserId);
  return { ...b, hirerToken: hirer.accessToken, ownerToken: await accessTokenFor(b.ownerUserId) };
}

/** A prompt already on the renter's phone, waiting for its answer. */
async function prompt(bookingId: string) {
  const id = generateId("payment");
  const reference = ulid();
  await db("payment_requests").insert({
    id,
    booking_id: bookingId,
    purpose: "full",
    amount_amount: PAID,
    amount_currency: "KES",
    phone: "+254712345678",
    status: "pending",
    provider: "console",
    provider_request_id: reference,
    expires_at: new Date(Date.now() + 5 * 60_000),
  });
  return { id, settle: () => handleCallback({ reference, succeeded: true, receipt: `R${reference.slice(-8)}`, amountShillings: null }, { ip: null, requestId: null }) };
}

const refundsOf = (bookingId: string) => db("refunds").where({ booking_id: bookingId }).orderBy("created_at");
const bookingOf = (id: string) => db("bookings").where({ id }).first();
const cancelByRenter = (token: string, id: string) =>
  request(app)
    .post(`/bookings/${id}/cancel`)
    .set({ Authorization: `Bearer ${token}`, "Idempotency-Key": `bs-${ulid()}` })
    .send({});

async function expectClosedRefund(status: string) {
  const h = await hire(status);
  const p = await prompt(h.bookingId);
  await p.settle();

  const refunds = await refundsOf(h.bookingId);
  expect(refunds).toHaveLength(1);
  expect(refunds[0]).toMatchObject({ payment_request_id: p.id, reason: "booking_closed", amount_amount: PAID, status: "success" });
  const booking = await bookingOf(h.bookingId);
  expect(booking.status).toBe(status);
  expect(booking.payment_request_id).toBeNull();
  // The payment itself did happen; the refund is the record that it went back.
  expect((await db("payment_requests").where({ id: p.id }).first()).status).toBe("success");
  return h;
}

describe("a payment that lands late", () => {
  it("payment for a cancelled booking: one full refund, reason booking_closed; payment_request_id stays null", async () => {
    const h = await expectClosedRefund("cancelled");
    // The owner isn't told a closed booking is paid when the money went back.
    const seen = await request(app).get(`/merchant/bookings/${h.bookingId}`).set({ Authorization: `Bearer ${h.ownerToken}` });
    expect(seen.body.payment_state).toBe("unpaid");
  });

  it("same for an expired booking", async () => {
    await expectClosedRefund("expired");
  });

  it("payment landing on a completed, unpaid hire is applied, not refunded", async () => {
    const h = await hire("completed");
    const p = await prompt(h.bookingId);
    await p.settle();
    expect((await bookingOf(h.bookingId)).payment_request_id).toBe(p.id);
    expect(await refundsOf(h.bookingId)).toHaveLength(0);
  });

  it("two late payments for one closed booking give two refunds", async () => {
    const h = await hire("cancelled");
    const first = await prompt(h.bookingId);
    const second = await prompt(h.bookingId);
    await first.settle();
    await second.settle();
    const refunds = await refundsOf(h.bookingId);
    expect(refunds.map((r) => r.payment_request_id).sort()).toEqual([first.id, second.id].sort());
    expect(refunds.every((r) => r.reason === "booking_closed" && r.amount_amount === PAID)).toBe(true);
  });

  it("the same callback twice gives one refund", async () => {
    const h = await hire("cancelled");
    const p = await prompt(h.bookingId);
    await Promise.all([p.settle(), p.settle()]);
    await p.settle();
    expect(await refundsOf(h.bookingId)).toHaveLength(1);
  });
});

describe("a booking paid twice", () => {
  it("second successful payment: refunded as booking_duplicate; the first stays on the booking", async () => {
    const h = await hire("confirmed");
    const first = await prompt(h.bookingId);
    const second = await prompt(h.bookingId);
    await first.settle();
    await second.settle();

    expect((await bookingOf(h.bookingId)).payment_request_id).toBe(first.id);
    const refunds = await refundsOf(h.bookingId);
    expect(refunds).toHaveLength(1);
    expect(refunds[0]).toMatchObject({ payment_request_id: second.id, reason: "booking_duplicate", amount_amount: PAID, status: "success" });
  });

  it("after a duplicate was refunded, cancelling refunds the original in full", async () => {
    const h = await hire("confirmed");
    const first = await prompt(h.bookingId);
    const second = await prompt(h.bookingId);
    await first.settle();
    await second.settle();

    expect((await cancelByRenter(h.hirerToken, h.bookingId)).status).toBe(200);
    const refund = await db("refunds").where({ booking_id: h.bookingId, reason: "hirer_cancelled" }).first();
    expect(refund).toMatchObject({ payment_request_id: first.id, amount_amount: PAID, status: "success" });
    expect(await refundsOf(h.bookingId)).toHaveLength(2);
  });
});

describe("a cancel and a payment at the same moment", () => {
  it("cancel and settlement at once: cancelled, with exactly one full refund", async () => {
    // Either may win; a few goes so both orders get a chance to show up.
    for (let i = 0; i < 4; i++) {
      const h = await hire("confirmed");
      const p = await prompt(h.bookingId);
      const [cancelled] = await Promise.all([cancelByRenter(h.hirerToken, h.bookingId), p.settle()]);
      expect(cancelled.status).toBe(200);
      expect((await bookingOf(h.bookingId)).status).toBe("cancelled");
      const refunds = await refundsOf(h.bookingId);
      expect(refunds).toHaveLength(1);
      expect(refunds[0]).toMatchObject({ payment_request_id: p.id, amount_amount: PAID, status: "success" });
    }
  });
});
