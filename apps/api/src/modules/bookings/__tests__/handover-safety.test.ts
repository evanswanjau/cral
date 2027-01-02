import { afterAll, describe, expect, it } from "vitest";
import request from "supertest";
import { ulid } from "ulid";
import { createApp } from "../../../app.js";
import { db } from "../../../db/client.js";
import { generateId } from "../../../lib/ids.js";
import { hashCode } from "../../../lib/otp.js";
import {
  accessTokenFor,
  createTestBooking,
  createVerifiedTestUser,
  deleteTestHires,
  markBookingPaid,
  whileBookingChanges,
} from "../../../test/helpers.js";

/**
 * The pickup code can't be stepped over, and a cancelled booking can't be
 * brought back by a pickup that was already open (hire safety HS1). Every
 * hire here is paid: the payment gate is `paid-pickup.test.ts`.
 */

const app = createApp();
const userIds: string[] = [];
const DAY = 24 * 60 * 60 * 1000;
const CODE = "4821";

afterAll(async () => {
  await deleteTestHires(userIds);
  await db.destroy();
});

const headers = (token: string) => ({ Authorization: `Bearer ${token}`, "Idempotency-Key": `hs-${ulid()}` });

async function hire(opts: { status?: string; papers?: boolean } = {}) {
  const hirer = await createVerifiedTestUser();
  const b = await createTestBooking(hirer.userId, {
    status: opts.status ?? "confirmed",
    pickup_at: new Date(Date.now() + DAY),
    dropoff_at: new Date(Date.now() + 3 * DAY),
  });
  userIds.push(hirer.userId, b.ownerUserId);
  await markBookingPaid(b.bookingId);
  if (opts.papers !== false) await clearPapers(hirer.userId);
  return { ...b, hirerId: hirer.userId, hirerToken: hirer.accessToken, ownerToken: await accessTokenFor(b.ownerUserId) };
}

async function clearPapers(userId: string) {
  for (const kind of ["national_id", "driving_licence"]) {
    await db("documents").insert({
      id: generateId("document"),
      merchant_id: null,
      user_id: userId,
      vehicle_id: null,
      kind,
      storage_key: `test/${userId}/${kind}`,
      original_name: `${kind}.pdf`,
      size_bytes: 100,
      content_type: "application/pdf",
      review_state: "ok",
    });
  }
}

const step = (token: string, handoverId: string, name: string, body: object = {}) =>
  request(app).post(`/merchant/handovers/${handoverId}/${name}`).set(headers(token)).send(body);

async function open(token: string, bookingId: string, kind: "pickup" | "return"): Promise<string> {
  const res = await request(app).post(`/merchant/bookings/${bookingId}/handovers`).set(headers(token)).send({ kind });
  expect(res.status).toBe(201);
  // Only the hash is stored, so the test gives the session a code it knows.
  if (kind === "pickup") await db("handovers").where({ id: res.body.id }).update({ otp_code_hash: hashCode(CODE) });
  return res.body.id as string;
}

/** A pickup taken right up to its last step. */
async function readyPickup(token: string, bookingId: string): Promise<string> {
  const id = await open(token, bookingId, "pickup");
  expect((await step(token, id, "otp/verify", { code: CODE })).status).toBe(200);
  expect((await step(token, id, "condition")).status).toBe(200);
  expect((await step(token, id, "confirm")).status).toBe(200);
  return id;
}

const stateOf = async (id: string) => (await db("handovers").where({ id }).first("state")).state as string;
const statusOf = async (id: string) => (await db("bookings").where({ id }).first("status")).status as string;

describe("the pickup code", () => {
  it("condition on a pickup still at otp_sent: 409 code_not_verified, state unchanged", async () => {
    const h = await hire();
    const id = await open(h.ownerToken, h.bookingId, "pickup");

    const res = await step(h.ownerToken, id, "condition", { odometer_km: 42_000 });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("code_not_verified");
    expect(await stateOf(id)).toBe("otp_sent");

    const confirm = await step(h.ownerToken, id, "confirm");
    expect(confirm.status).toBe(409);
    expect(confirm.body.error.code).toBe("required_steps_incomplete");
  });

  it("condition on a return needs no code", async () => {
    const h = await hire({ status: "active" });
    const id = await open(h.ownerToken, h.bookingId, "return");
    const res = await step(h.ownerToken, id, "condition", { odometer_km: 42_500 });
    expect(res.status).toBe(200);
    expect(res.body.state).toBe("condition_logged");
  });

  it("lets the merchant run the last steps again after the papers held up a pickup", async () => {
    const h = await hire({ papers: false });
    const id = await readyPickup(h.ownerToken, h.bookingId);
    const held = await step(h.ownerToken, id, "complete");
    expect(held.body.error.code).toBe("hirer_documents_not_accepted");

    await clearPapers(h.hirerId);
    expect((await step(h.ownerToken, id, "condition")).status).toBe(200);
    expect((await step(h.ownerToken, id, "confirm")).status).toBe(200);
    expect((await step(h.ownerToken, id, "complete")).status).toBe(200);
    expect(await statusOf(h.bookingId)).toBe("active");
  });
});

describe("a cancelled booking stays cancelled", () => {
  it("cancel while a pickup is open: completing it is 409 and the booking stays cancelled", async () => {
    const h = await hire();
    const id = await readyPickup(h.ownerToken, h.bookingId);

    const cancelled = await request(app)
      .post(`/merchant/bookings/${h.bookingId}/cancel`)
      .set(headers(h.ownerToken))
      .send({ reason: "The car broke down" });
    expect(cancelled.status).toBe(200);
    expect(await stateOf(id)).toBe("expired");

    expect((await step(h.ownerToken, id, "complete")).status).toBe(409);
    expect(await statusOf(h.bookingId)).toBe("cancelled");
  });

  it("the renter's own cancel closes the open pickup too", async () => {
    const h = await hire();
    const id = await readyPickup(h.ownerToken, h.bookingId);

    const cancelled = await request(app).post(`/bookings/${h.bookingId}/cancel`).set(headers(h.hirerToken)).send({});
    expect(cancelled.status).toBe(200);
    expect(await stateOf(id)).toBe("expired");

    expect((await step(h.ownerToken, id, "complete")).status).toBe(409);
    expect(await statusOf(h.bookingId)).toBe("cancelled");
  });

  it("a cancel that lands while the pickup is completing wins: 409 booking_changed", async () => {
    const h = await hire();
    const id = await readyPickup(h.ownerToken, h.bookingId);

    const res = await whileBookingChanges(h.bookingId, { status: "cancelled" }, () => step(h.ownerToken, id, "complete"));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("booking_changed");
    expect(await statusOf(h.bookingId)).toBe("cancelled");
    // Rolled back whole: the session isn't left saying the keys changed hands.
    expect(await stateOf(id)).toBe("confirmed");
  });

  it("completing the same handover twice at once activates the booking once", async () => {
    const h = await hire();
    const id = await readyPickup(h.ownerToken, h.bookingId);

    const results = await Promise.all([step(h.ownerToken, id, "complete"), step(h.ownerToken, id, "complete")]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await statusOf(h.bookingId)).toBe("active");
    expect(await db("audit_log").where({ entity_id: h.bookingId, action: "booking.activated" })).toHaveLength(1);
  });
});
