import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { ulid } from "ulid";
import { createApp } from "../../../app.js";
import { db } from "../../../db/client.js";
import { generateId } from "../../../lib/ids.js";
import { setHireSettingsKeyForTests } from "../../../lib/hire-settings.js";
import { createTestHire, deleteTestHires, markBookingPaid } from "../../../test/helpers.js";
import { handleCallback } from "../../payments/service.js";

/** No keys without the money (hire safety HS3), and who hears when it lands. */

const app = createApp();
const KEY = `hire.payment_required.p-${ulid().slice(-12).toLowerCase()}`;
const userIds: string[] = [];

beforeAll(() => setHireSettingsKeyForTests(KEY));
afterEach(async () => {
  await db("platform_settings").where({ key: KEY }).delete();
});
afterAll(async () => {
  await deleteTestHires(userIds);
  await db.destroy();
});

const headers = (token: string) => ({ Authorization: `Bearer ${token}`, "Idempotency-Key": `pp-${ulid()}` });
type Hire = Awaited<ReturnType<typeof createTestHire>>;
const open = (h: Hire) =>
  request(app).post(`/merchant/bookings/${h.bookingId}/handovers`).set(headers(h.ownerToken)).send({ kind: "pickup" });
const complete = (h: Hire, id: string) => request(app).post(`/merchant/handovers/${id}/complete`).set(headers(h.ownerToken));

/** A pickup with everything done but the last step. */
async function confirmedPickup(h: Hire): Promise<string> {
  const id = generateId("handover");
  await db("handovers").insert({
    id,
    booking_id: h.bookingId,
    kind: "pickup",
    state: "confirmed",
    otp_attempts: 0,
    expires_at: new Date(Date.now() + 20 * 60_000),
  });
  return id;
}

describe("starting a hire", () => {
  it("opening or completing a pickup on an unpaid booking is 409 booking_not_paid; with the switch off it is allowed", async () => {
    const h = await createTestHire(userIds);
    const refused = await open(h);
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe("booking_not_paid");

    const id = await confirmedPickup(h);
    const held = await complete(h, id);
    expect(held.status).toBe(409);
    expect(held.body.error.code).toBe("booking_not_paid");
    expect((await db("bookings").where({ id: h.bookingId }).first()).status).toBe("confirmed");

    await db("platform_settings").insert({ key: KEY, value: JSON.stringify(false) });
    expect((await open(h)).status).toBe(201);
    expect((await complete(h, id)).status).toBe(200);
  });

  it("a deposit alone does not start a hire; the full price does", async () => {
    const h = await createTestHire(userIds);
    const paymentId = await markBookingPaid(h.bookingId);
    await db("payment_requests").where({ id: paymentId }).update({ purpose: "deposit", amount_amount: 75_000 });
    expect((await open(h)).body.error.code).toBe("booking_not_paid");

    await db("payment_requests").where({ id: paymentId }).update({ purpose: "full" });
    expect((await open(h)).status).toBe(201);
  });
});

describe("who is told", () => {
  it("paid: owner and renter are notified; renter cancels: the owner is notified", async () => {
    const h = await createTestHire(userIds);
    await db("vehicles").where({ id: h.vehicleId }).update({ pickup_address: "17 Ndemi Road, Kilimani" });
    const reference = ulid();
    await db("payment_requests").insert({
      id: generateId("payment"),
      booking_id: h.bookingId,
      purpose: "full",
      amount_amount: 500_000,
      amount_currency: "KES",
      phone: "+254712345678",
      status: "pending",
      provider: "console",
      provider_request_id: reference,
      expires_at: new Date(Date.now() + 5 * 60_000),
    });
    await handleCallback({ reference, succeeded: true, receipt: "RTEST1", amountShillings: null }, { ip: null, requestId: null });

    const ref = (await db("bookings").where({ id: h.bookingId }).first()).ref;
    const toRenter = await db("notifications").where({ user_id: h.hirerId, subject_id: h.bookingId });
    expect(toRenter).toHaveLength(1);
    expect(toRenter[0]).toMatchObject({ title: `${ref} paid` });
    expect(toRenter[0].body).toContain("Pick up at 17 Ndemi Road, Kilimani.");
    const toOwner = () => db("notifications").where({ merchant_id: h.merchantId, subject_id: h.bookingId }).orderBy("created_at");
    expect((await toOwner()).map((n) => n.title)).toEqual([`${ref} paid`]);
    expect((await toOwner())[0].body).not.toMatch(/%|commission|deposit/i);

    const cancelled = await request(app).post(`/bookings/${h.bookingId}/cancel`).set(headers(h.hirerToken)).send({ reason: "Trip is off" });
    expect(cancelled.status).toBe(200);
    expect((await toOwner()).map((n) => n.title)).toEqual([`${ref} paid`, `${ref} cancelled by the renter`]);
  });
});
