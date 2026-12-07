import { afterAll, describe, expect, it } from "vitest";
import request from "supertest";
import { ulid } from "ulid";
import { createApp } from "../../../app.js";
import { db } from "../../../db/client.js";
import { generateId } from "../../../lib/ids.js";
import { createTestDriver, createVerifiedTestUser } from "../../../test/helpers.js";

/**
 * `GET /catalog/drivers/{id}/quote` (Phase 7 C4): a driver for the renter's
 * own car, priced by the same functions `POST /bookings` uses, so the
 * slip's total is the `total_due` the driver-only booking is written with.
 */

const app = createApp();
const userIds: string[] = [];

afterAll(async () => {
  if (userIds.length) {
    await db("bookings").whereIn("hirer_id", userIds).delete();
    await db("users").whereIn("id", userIds).delete();
  }
  await db.destroy();
});

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
const idem = () => ({ "Idempotency-Key": `dq-${ulid()}` });
let phoneSeed = 74_000_000 + Math.floor(Math.random() * 900_000);
const uniquePhone = () => `+2547${String(++phoneSeed).slice(-8)}`;

async function renter() {
  const u = await createVerifiedTestUser();
  userIds.push(u.userId);
  await db("users").where({ id: u.userId }).update({ full_name: "Amina Hassan", phone: uniquePhone(), phone_verified: true });
  await db("documents").insert({
    id: generateId("document"),
    user_id: u.userId,
    kind: "national_id",
    storage_key: `test/renter/${u.userId}/national_id`,
    original_name: "national_id.pdf",
    size_bytes: 1024,
    content_type: "application/pdf",
    review_state: "pending",
  });
  return u;
}

async function owner(extra: Record<string, unknown> = {}) {
  const u = await createVerifiedTestUser();
  userIds.push(u.userId);
  await db("users").where({ id: u.userId }).update({ phone: uniquePhone() });
  const merchantId = generateId("merchant");
  await db("merchants").insert({
    id: merchantId,
    user_id: u.userId,
    owner_type: "individual",
    first_name: "Grace",
    surname: "Wanjiru",
    payout_method: "mpesa",
    payout_same: true,
    onboarding_step: 5,
    onboarding_max_step: 5,
    onboarding_screen: "done",
    onboarding_submitted: true,
    approved_at: new Date(),
    drivers_only: true,
    ...extra,
  });
  return merchantId;
}

const DAY = 24 * 60 * 60 * 1000;
const NAIROBI = 3 * 60 * 60 * 1000;
/** An instant `dayOffset` Nairobi days from now, at `hh:mm` Nairobi time. */
function at(dayOffset: number, hhmm: string): string {
  const day = new Date(Date.now() + NAIROBI + dayOffset * DAY).toISOString().slice(0, 10);
  return new Date(Date.parse(`${day}T${hhmm}:00.000Z`) - NAIROBI).toISOString();
}

const RATES = { daily_rate_amount: 300_000, hourly_rate_amount: 50_000, trip_rate_amount: 150_000 };
const quote = (driverId: string, q: Record<string, string>) => request(app).get(`/catalog/drivers/${driverId}/quote`).query(q);

async function bookAndCompare(unit: "day" | "hour" | "trip" | undefined, dates: { pickup_at: string; dropoff_at: string }) {
  const hirer = await renter();
  const driverId = await createTestDriver(await owner(), RATES);
  const q = await quote(driverId, { ...dates, ...(unit ? { unit } : {}) });
  expect(q.status).toBe(200);
  const created = await request(app)
    .post("/bookings")
    .set(bearer(hirer.accessToken))
    .set(idem())
    .send({ driver_id: driverId, ...(unit ? { driver_unit: unit } : {}), hire_car_details: "White Fielder KDA 123A", ...dates });
  expect(created.status).toBe(201);
  expect(q.body.total.amount).toBe(created.body.total_due.amount);
  return q.body;
}

describe("GET /catalog/drivers/{id}/quote", () => {
  it("by the day: three days at the day rate, equal to the booking's total_due", async () => {
    const body = await bookAndCompare("day", { pickup_at: at(3, "09:00"), dropoff_at: at(5, "17:00") });
    expect(body.quoted).toBe(false);
    expect(body.lines).toEqual([
      {
        id: "driver",
        unit: "day",
        quantity: 3,
        rate: { amount: 300_000, currency: "KES" },
        amount: { amount: 900_000, currency: "KES" },
        separate: false,
      },
    ]);
    expect(body.total).toEqual({ amount: 900_000, currency: "KES" });
  });

  it("by the hour: 09:00 to 13:30 is five hours, equal to the booking's total_due", async () => {
    const body = await bookAndCompare("hour", { pickup_at: at(4, "09:00"), dropoff_at: at(4, "13:30") });
    expect(body.lines[0]).toMatchObject({ unit: "hour", quantity: 5 });
    expect(body.total).toEqual({ amount: 250_000, currency: "KES" });
  });

  it("for a trip: the flat rate, equal to the booking's total_due", async () => {
    const body = await bookAndCompare("trip", { pickup_at: at(5, "08:00"), dropoff_at: at(5, "18:00") });
    expect(body.lines[0]).toMatchObject({ unit: "trip", quantity: 1 });
    expect(body.total).toEqual({ amount: 150_000, currency: "KES" });
  });

  it("no unit: the driver's first rate, as the request with no driver_unit", async () => {
    const body = await bookAndCompare(undefined, { pickup_at: at(6, "09:00"), dropoff_at: at(7, "17:00") });
    expect(body.lines[0]).toMatchObject({ unit: "day", quantity: 2 });
  });

  it("by the hour across midnight UTC (00:30 to 02:00 Nairobi) is two hours", async () => {
    const body = await bookAndCompare("hour", { pickup_at: at(7, "00:30"), dropoff_at: at(7, "02:00") });
    expect(body.lines[0]).toMatchObject({ unit: "hour", quantity: 2 });
  });

  it("a return at or before the pickup is 422 invalid_dates", async () => {
    const driverId = await createTestDriver(await owner(), RATES);
    const res = await quote(driverId, { pickup_at: at(3, "13:00"), dropoff_at: at(3, "13:00"), unit: "hour" });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("invalid_dates");
  });

  it("a rate the driver doesn't offer is 422 driver_rate_unavailable", async () => {
    const driverId = await createTestDriver(await owner(), { daily_rate_amount: 300_000 });
    const res = await quote(driverId, { pickup_at: at(3, "09:00"), dropoff_at: at(3, "13:00"), unit: "hour" });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("driver_rate_unavailable");
  });

  it("a sample driver is 409 sample_listing", async () => {
    const driverId = await createTestDriver(await owner({ is_sample: true }), RATES);
    const res = await quote(driverId, { pickup_at: at(3, "09:00"), dropoff_at: at(3, "17:00"), unit: "day" });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("sample_listing");
  });

  it("a driver who isn't live is 404", async () => {
    const driverId = await createTestDriver(await owner(), { ...RATES, status: "draft" });
    const res = await quote(driverId, { pickup_at: at(3, "09:00"), dropoff_at: at(3, "17:00") });
    expect(res.status).toBe(404);
  });

  it("a malformed time is a validation error, not a price", async () => {
    const driverId = await createTestDriver(await owner(), RATES);
    const res = await quote(driverId, { pickup_at: "tomorrow", dropoff_at: at(3, "17:00") });
    expect([400, 422]).toContain(res.status);
    expect(res.body.error).toBeDefined();
  });

  it("says nothing about commission or deposit", async () => {
    const driverId = await createTestDriver(await owner(), RATES);
    const res = await quote(driverId, { pickup_at: at(3, "09:00"), dropoff_at: at(4, "17:00"), unit: "day" });
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toMatch(/commission|deposit/i);
  });
});
