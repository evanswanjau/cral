import { afterAll, describe, expect, it } from "vitest";
import request from "supertest";
import { ulid } from "ulid";
import { createApp } from "../../../app.js";
import { db } from "../../../db/client.js";
import {
  accessTokenFor,
  copyTestBooking,
  createTestBooking,
  createTestDriver,
  createVerifiedTestUser,
  deleteTestHires,
  whileBookingChanges,
} from "../../../test/helpers.js";

/**
 * One renter per car or driver (hire safety HS1). Only a confirmed or
 * active hire holds dates, so two requests may overlap; accepting is where
 * one of them has to lose.
 */

const app = createApp();
const userIds: string[] = [];
const DAY = 24 * 60 * 60 * 1000;
const PICKUP = new Date(Date.now() + 5 * DAY);
const DROPOFF = new Date(PICKUP.getTime() + 2 * DAY);

afterAll(async () => {
  await deleteTestHires(userIds);
  await db.destroy();
});

const headers = (token: string) => ({ Authorization: `Bearer ${token}`, "Idempotency-Key": `hd-${ulid()}` });

async function hire(overrides: Record<string, unknown> = {}) {
  const hirer = await createVerifiedTestUser();
  const b = await createTestBooking(hirer.userId, { status: "requested", pickup_at: PICKUP, dropoff_at: DROPOFF, ...overrides });
  userIds.push(hirer.userId, b.ownerUserId);
  return { ...b, hirerToken: hirer.accessToken, ownerToken: await accessTokenFor(b.ownerUserId) };
}

const accept = (token: string, id: string) => request(app).post(`/merchant/bookings/${id}/confirm`).set(headers(token));
const decline = (token: string, id: string) =>
  request(app).post(`/merchant/bookings/${id}/decline`).set(headers(token)).send({ reason_code: "not_free" });
const cancel = (token: string, id: string) =>
  request(app).post(`/merchant/bookings/${id}/cancel`).set(headers(token)).send({ reason: "Plans changed" });
const acceptQuote = (token: string, id: string) => request(app).post(`/bookings/${id}/accept-quote`).set(headers(token));

const statusOf = async (id: string) => (await db("bookings").where({ id }).first("status")).status as string;

/** Both answers of a race: one 200, and the other a 409 that says the dates went. */
function expectOneWinner(results: Array<{ status: number; body: { error?: { code: string } } }>) {
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(results.find((r) => r.status === 409)!.body.error!.code).toBe("dates_unavailable");
}

describe("accepting a hire holds the dates for one renter", () => {
  it("two accepts at once: one 200, one 409 dates_unavailable, one confirmed row", async () => {
    const a = await hire();
    const b = await copyTestBooking(a.bookingId, { pickup_at: new Date(PICKUP.getTime() + DAY), dropoff_at: new Date(DROPOFF.getTime() + DAY) });

    expectOneWinner(await Promise.all([accept(a.ownerToken, a.bookingId), accept(a.ownerToken, b)]));
    expect([await statusOf(a.bookingId), await statusOf(b)].sort()).toEqual(["confirmed", "requested"]);
  });

  it("same for two bookings sharing only a driver", async () => {
    const a = await hire();
    const driverId = await createTestDriver(a.merchantId);
    await db("bookings").where({ id: a.bookingId }).update({ driver_id: driverId });
    const b = await copyTestBooking(a.bookingId, { vehicle_id: null, hire_car_details: "The renter's own Prado" });

    expectOneWinner(await Promise.all([accept(a.ownerToken, a.bookingId), accept(a.ownerToken, b)]));
    expect([await statusOf(a.bookingId), await statusOf(b)].sort()).toEqual(["confirmed", "requested"]);
  });

  it("an accept and an accept-quote at once: one wins; the loser's quote stays `quoted`", async () => {
    const a = await hire();
    const quoted = await copyTestBooking(a.bookingId, {
      status: "quoted",
      response_due_at: null,
      quoted_at: new Date(),
      quote_expires_at: new Date(Date.now() + DAY),
    });

    const [accepted, taken] = await Promise.all([accept(a.ownerToken, a.bookingId), acceptQuote(a.hirerToken, quoted)]);
    expectOneWinner([accepted, taken]);
    expect(await statusOf(a.bookingId)).toBe(accepted.status === 200 ? "confirmed" : "requested");
    expect(await statusOf(quoted)).toBe(taken.status === 200 ? "confirmed" : "quoted");
  });

  it("a quote can't be accepted once the dates are held, and stays open", async () => {
    const a = await hire({ status: "confirmed" });
    const quoted = await copyTestBooking(a.bookingId, {
      status: "quoted",
      quoted_at: new Date(),
      quote_expires_at: new Date(Date.now() + DAY),
    });

    const res = await acceptQuote(a.hirerToken, quoted);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("dates_unavailable");
    const row = await db("bookings").where({ id: quoted }).first("status", "quote_expires_at");
    expect(row.status).toBe("quoted");
    expect(row.quote_expires_at).not.toBeNull();
  });

  it("back-to-back hires (A.dropoff_at === B.pickup_at) can both be accepted", async () => {
    const a = await hire();
    const b = await copyTestBooking(a.bookingId, { pickup_at: DROPOFF, dropoff_at: new Date(DROPOFF.getTime() + DAY) });

    expect((await accept(a.ownerToken, a.bookingId)).status).toBe(200);
    expect((await accept(a.ownerToken, b)).status).toBe(200);
  });
});

describe("answering a booking that changed after it was read", () => {
  it("accept after the renter withdrew: 409 already_answered, status stays cancelled", async () => {
    const a = await hire();
    const res = await whileBookingChanges(a.bookingId, { status: "cancelled" }, () => accept(a.ownerToken, a.bookingId));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("already_answered");
    expect(await statusOf(a.bookingId)).toBe("cancelled");
  });

  it("decline and cancel are 409 when the status changed after it was read", async () => {
    const a = await hire();
    const declined = await whileBookingChanges(a.bookingId, { status: "cancelled" }, () => decline(a.ownerToken, a.bookingId));
    expect(declined.status).toBe(409);
    expect(declined.body.error.code).toBe("already_answered");
    expect(await statusOf(a.bookingId)).toBe("cancelled");

    const b = await hire({ status: "active" });
    const cancelled = await whileBookingChanges(b.bookingId, { status: "completed" }, () => cancel(b.ownerToken, b.bookingId));
    expect(cancelled.status).toBe(409);
    expect(cancelled.body.error.code).toBe("booking_not_cancellable");
    expect(await statusOf(b.bookingId)).toBe("completed");
  });
});
