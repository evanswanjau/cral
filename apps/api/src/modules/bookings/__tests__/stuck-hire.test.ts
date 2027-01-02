import { afterAll, describe, expect, it } from "vitest";
import request from "supertest";
import { ulid } from "ulid";
import { createApp } from "../../../app.js";
import { db } from "../../../db/client.js";
import {
  accessTokenFor,
  CLEARED_PAPERS,
  createTestBooking,
  createTestDriver,
  createTestHire,
  deleteTestHires,
  markBookingPaid,
  type TestPapers,
} from "../../../test/helpers.js";

/**
 * A paid hire that can't start through no fault of the renter's goes back
 * whole, whoever cancels and whenever (owner's decision, 2026-12-30). The
 * 25% late fee stands in every other case, and never on an unpaid hire.
 */

const app = createApp();
const userIds: string[] = [];
const DAY = 24 * 60 * 60 * 1000;
const PRICE = 500_000;
/** Pickup was an hour ago and nobody has started the hire. */
const late = () => ({ pickup_at: new Date(Date.now() - 60 * 60 * 1000), dropoff_at: new Date(Date.now() + 2 * DAY) });

afterAll(async () => {
  await deleteTestHires(userIds);
  await db.destroy();
});

const headers = (token: string) => ({ Authorization: `Bearer ${token}`, "Idempotency-Key": `sh-${ulid()}` });
type Hire = Awaited<ReturnType<typeof createTestHire>>;
const renterCancels = (h: Hire) => request(app).post(`/bookings/${h.bookingId}/cancel`).set(headers(h.hirerToken)).send({});
const ownerCancels = (h: Hire) =>
  request(app).post(`/merchant/bookings/${h.bookingId}/cancel`).set(headers(h.ownerToken)).send({ reason: "Can't go ahead" });
const row = (id: string) => db("bookings").where({ id }).first();
const refundsOf = (id: string) => db("refunds").where({ booking_id: id });

async function lateHire(papers: TestPapers, paid = true): Promise<Hire> {
  const h = await createTestHire(userIds, late(), papers);
  if (paid) await markBookingPaid(h.bookingId);
  return h;
}

/** A car, and another owner's driver for it, booked together. */
async function pair(overrides: Record<string, unknown>, papers: TestPapers, driverStatus = "requested") {
  const car = await createTestHire(userIds, overrides, papers);
  const half = await createTestBooking(car.hirerId, { ...overrides, status: driverStatus, linked_booking_id: car.bookingId });
  userIds.push(half.ownerUserId);
  const driverId = await createTestDriver(half.merchantId);
  await db("bookings").where({ id: half.bookingId }).update({ vehicle_id: null, driver_id: driverId, hold_step: null, hold_due_at: null });
  await db("bookings").where({ id: car.bookingId }).update({ linked_booking_id: half.bookingId });
  return { car, driverHalf: { ...half, ownerToken: await accessTokenFor(half.ownerUserId) } };
}
const declineHalf = (h: { bookingId: string; ownerToken: string }) =>
  request(app).post(`/merchant/bookings/${h.bookingId}/decline`).set(headers(h.ownerToken)).send({ reason_code: "not_free" });

describe("a stuck hire", () => {
  it("stuck because Ops withdrew a paper: the renter cancels after pickup time and gets 100% back", async () => {
    const h = await lateHire({ national_id: "ok", driving_licence: "rejected" });
    expect((await renterCancels(h)).status).toBe(200);
    const refunds = await refundsOf(h.bookingId);
    expect(refunds).toHaveLength(1);
    expect(refunds[0]).toMatchObject({ reason: "hirer_cancelled", amount_amount: PRICE });
  });

  it("stuck because the driver half was declined: same", async () => {
    const { car, driverHalf } = await pair(late(), CLEARED_PAPERS);
    await markBookingPaid(car.bookingId);
    expect((await renterCancels(car)).status).toBe(409);

    expect((await declineHalf(driverHalf)).status).toBe(200);
    expect((await renterCancels(car)).status).toBe(200);
    expect((await refundsOf(car.bookingId))[0]).toMatchObject({ reason: "hirer_cancelled", amount_amount: PRICE });
  });

  it("the owner cancelling a stuck hire late: 100% back, no fee, commission 0, merchant net 0", async () => {
    const h = await lateHire({ national_id: "rejected", driving_licence: "ok" });
    expect((await ownerCancels(h)).status).toBe(200);
    expect(await row(h.bookingId)).toMatchObject({
      status: "cancelled",
      cancellation_fee_amount: null,
      commission_amount: 0,
      merchant_net_amount: 0,
      refund_amount: PRICE,
    });
    expect((await refundsOf(h.bookingId))[0]).toMatchObject({ reason: "merchant_cancelled", amount_amount: PRICE });
  });
});

describe("every other late cancellation", () => {
  it("the owner cancelling a paid, not stuck hire late: 25% kept, as today", async () => {
    const h = await lateHire(CLEARED_PAPERS);
    expect((await ownerCancels(h)).status).toBe(200);
    expect(await row(h.bookingId)).toMatchObject({ cancellation_fee_amount: PRICE * 0.25, refund_amount: PRICE * 0.75 });
    expect((await refundsOf(h.bookingId))[0]).toMatchObject({ amount_amount: PRICE * 0.75 });
  });

  it("the renter cancelling a paid, not stuck hire after pickup time: 409, as today", async () => {
    const h = await lateHire(CLEARED_PAPERS);
    const res = await renterCancels(h);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("booking_not_cancellable");
    expect((await row(h.bookingId)).status).toBe("confirmed");
  });

  it("the owner cancelling an unpaid booking late records no fee and no refund", async () => {
    const h = await lateHire(CLEARED_PAPERS, false);
    expect((await ownerCancels(h)).status).toBe(200);
    expect(await row(h.bookingId)).toMatchObject({
      status: "cancelled",
      cancellation_fee_amount: null,
      refund_amount: null,
      commission_amount: 0,
      merchant_net_amount: 0,
    });
    expect(await refundsOf(h.bookingId)).toHaveLength(0);
  });
});

describe("a linked car and driver", () => {
  it("one linked half closing leaves the other confirmed and notifies the renter", async () => {
    const { car, driverHalf } = await pair({}, CLEARED_PAPERS);
    expect((await declineHalf(driverHalf)).status).toBe(200);
    expect((await row(car.bookingId)).status).toBe("confirmed");

    const notes = await db("notifications").where({ user_id: car.hirerId, subject_id: car.bookingId });
    expect(notes).toHaveLength(1);
    expect(notes[0].title).toContain("The driver on");
    expect(notes[0].body).toContain("still stands");
    // Their licence is cleared already, so nothing is asked of them.
    expect(notes[0].body).not.toContain("licence");
  });

  it("a self-drive car whose driver half closed now needs the licence", async () => {
    const pay = { hold_step: "pay", hold_due_at: new Date(Date.now() + 60 * 60 * 1000) };
    const { car, driverHalf } = await pair(pay, { national_id: "ok" });
    const papers = async () =>
      (await request(app).get(`/bookings/${car.bookingId}`).set(headers(car.hirerToken))).body.documents as {
        cleared: boolean;
        items: Array<{ kind: string }>;
      };
    expect((await papers()).cleared).toBe(true);

    expect((await declineHalf(driverHalf)).status).toBe(200);
    const now = await papers();
    expect(now.cleared).toBe(false);
    expect(now.items.map((i) => i.kind)).toContain("driving_licence");
    // Back to waiting, with a fresh day to send it in.
    const b = await row(car.bookingId);
    expect(b.hold_step).toBe("papers");
    expect(b.hold_due_at.getTime()).toBeGreaterThan(Date.now() + 23 * 60 * 60 * 1000);
    const note = await db("notifications").where({ user_id: car.hirerId, subject_id: car.bookingId }).first();
    expect(note.body).toContain("driving licence");
  });
});
