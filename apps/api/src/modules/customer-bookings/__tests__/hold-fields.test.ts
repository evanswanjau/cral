import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { ulid } from "ulid";
import { createApp } from "../../../app.js";
import { db } from "../../../db/client.js";
import { setHireSettingsKeyForTests } from "../../../lib/hire-settings.js";
import { generateId } from "../../../lib/ids.js";
import { copyTestBooking, createTestDriver, createTestHire, createVerifiedTestUser, deleteTestHires, markBookingPaid } from "../../../test/helpers.js";

/** What the renter's booking detail says about the dates, the place and the money (hire safety HS4). */

const app = createApp();
const KEY = `hire.payment_required.f-${ulid().slice(-12).toLowerCase()}`;
const userIds: string[] = [];
const HOUR = 60 * 60 * 1000;
const ADDRESS = "17 Ndemi Road, Kilimani";

beforeAll(() => setHireSettingsKeyForTests(KEY));
afterEach(async () => {
  await db("platform_settings").where({ key: KEY }).delete();
});
afterAll(async () => {
  await deleteTestHires(userIds);
  await db.destroy();
});

const read = (token: string, id: string) => request(app).get(`/bookings/${id}`).set({ Authorization: `Bearer ${token}` });
async function detail(h: { hirerToken: string; bookingId: string }) {
  const res = await read(h.hirerToken, h.bookingId);
  expect(res.status).toBe(200);
  return res.body;
}

describe("pickup_address", () => {
  it("is null before payment and the vehicle's live address after", async () => {
    const h = await createTestHire(userIds);
    await db("vehicles").where({ id: h.vehicleId }).update({ pickup_address: ADDRESS });
    const before = await detail(h);
    expect(before.pickup_address).toBeNull();
    expect(JSON.stringify(before)).not.toContain(ADDRESS);

    await markBookingPaid(h.bookingId);
    expect((await detail(h)).pickup_address).toBe(ADDRESS);

    await db("vehicles").where({ id: h.vehicleId }).update({ pickup_address: "4 Riverside Drive" });
    expect((await detail(h)).pickup_address).toBe("4 Riverside Drive");

    // Called off: the place is private again.
    await db("bookings").where({ id: h.bookingId }).update({ status: "cancelled" });
    expect((await detail(h)).pickup_address).toBeNull();
  });

  it("is null for a deposit alone, a truck and a driver alone", async () => {
    const deposit = await createTestHire(userIds);
    await db("vehicles").where({ id: deposit.vehicleId }).update({ pickup_address: ADDRESS });
    const paymentId = await markBookingPaid(deposit.bookingId);
    await db("payment_requests").where({ id: paymentId }).update({ purpose: "deposit" });
    expect((await detail(deposit)).pickup_address).toBeNull();

    const truck = await createTestHire(userIds);
    await db("vehicles").where({ id: truck.vehicleId }).update({ type: "truck", pickup_address: ADDRESS });
    await markBookingPaid(truck.bookingId);
    expect((await detail(truck)).pickup_address).toBeNull();

    const driver = await createTestHire(userIds);
    const driverId = await createTestDriver(driver.merchantId);
    await db("bookings").where({ id: driver.bookingId }).update({ vehicle_id: null, driver_id: driverId });
    await markBookingPaid(driver.bookingId);
    expect((await detail(driver)).pickup_address).toBeNull();
  });

  it("another renter gets 404, as today", async () => {
    const h = await createTestHire(userIds);
    await markBookingPaid(h.bookingId);
    const other = await createVerifiedTestUser();
    userIds.push(other.userId);
    expect((await read(other.accessToken, h.bookingId)).status).toBe(404);
  });
});

describe("hold, dates_held and can_cancel", () => {
  it("shows the step and deadline, and nothing once paid", async () => {
    const due = new Date(Date.now() + 5 * HOUR);
    const h = await createTestHire(userIds, { hold_step: "pay", hold_due_at: due });
    expect(await detail(h)).toMatchObject({
      hold: { step: "pay", due_at: due.toISOString() },
      dates_held: false,
      close_reason: null,
      can_cancel: true,
      money_back: "none",
    });
    await markBookingPaid(h.bookingId);
    expect((await detail(h)).hold).toBeNull();
  });

  it("an open request says someone else has the dates, never who", async () => {
    const h = await createTestHire(userIds, { status: "requested" });
    expect((await detail(h)).dates_held).toBe(false);
    const other = await createVerifiedTestUser();
    userIds.push(other.userId);
    const holder = await copyTestBooking(h.bookingId, { hirer_id: other.userId, status: "confirmed" });
    const held = await detail(h);
    expect(held.dates_held).toBe(true);
    expect(JSON.stringify(held)).not.toContain(other.userId);
    expect(JSON.stringify(held)).not.toContain(holder);
  });
});

describe("money_back", () => {
  const payment = (bookingId: string, status: string) =>
    db("payment_requests").insert({
      id: generateId("payment"),
      booking_id: bookingId,
      purpose: "full",
      amount_amount: 500_000,
      amount_currency: "KES",
      phone: "+254712345678",
      status,
      provider: "console",
      expires_at: new Date(Date.now() + 5 * 60_000),
    });

  it("is none when nothing was paid, and checking while a prompt is undecided", async () => {
    const h = await createTestHire(userIds, { status: "expired", close_reason: "not_paid" });
    expect(await detail(h)).toMatchObject({ money_back: "none", close_reason: "not_paid", can_cancel: false });
    await payment(h.bookingId, "failed");
    expect((await detail(h)).money_back).toBe("none");
    await payment(h.bookingId, "pending");
    expect((await detail(h)).money_back).toBe("checking");
  });

  it("follows the refund: on_its_way, sent, problem", async () => {
    const h = await createTestHire(userIds);
    const paymentId = await markBookingPaid(h.bookingId);
    await db("bookings").where({ id: h.bookingId }).update({ status: "cancelled" });
    // Paid, closed and no refund on record: never "none".
    expect((await detail(h)).money_back).toBe("problem");

    const refundId = generateId("refund");
    await db("refunds").insert({
      id: refundId,
      booking_id: h.bookingId,
      payment_request_id: paymentId,
      amount_amount: 500_000,
      amount_currency: "KES",
      phone: "+254712345678",
      reason: "hirer_cancelled",
      status: "pending",
      provider: "console",
    });
    for (const [status, says] of [["pending", "on_its_way"], ["success", "sent"], ["failed", "problem"]] as const) {
      await db("refunds").where({ id: refundId }).update({ status });
      expect((await detail(h)).money_back).toBe(says);
    }
  });
});
