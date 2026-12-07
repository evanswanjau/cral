import { afterAll, describe, expect, it } from "vitest";
import request from "supertest";
import { ulid } from "ulid";
import { createApp } from "../../../app.js";
import { db } from "../../../db/client.js";
import { generateId } from "../../../lib/ids.js";
import { createTestDriver, createVerifiedTestUser } from "../../../test/helpers.js";

/**
 * `GET /catalog/vehicles/{id}/quote` (Phase 7 C3): the live price slip's
 * figures come from the same functions `POST /bookings` prices with, so
 * the total a renter reads is the `total_due` the booking is written with.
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
const idem = () => ({ "Idempotency-Key": `hq-${ulid()}` });
let phoneSeed = 73_000_000 + Math.floor(Math.random() * 900_000);
const uniquePhone = () => `+2547${String(++phoneSeed).slice(-8)}`;

async function renter() {
  const u = await createVerifiedTestUser();
  userIds.push(u.userId);
  await db("users").where({ id: u.userId }).update({ full_name: "Amina Hassan", phone: uniquePhone(), phone_verified: true });
  for (const kind of ["national_id", "driving_licence"]) {
    await db("documents").insert({
      id: generateId("document"),
      user_id: u.userId,
      kind,
      storage_key: `test/renter/${u.userId}/${kind}`,
      original_name: `${kind}.pdf`,
      size_bytes: 1024,
      content_type: "application/pdf",
      review_state: "pending",
    });
  }
  return u;
}

async function merchant(car: Record<string, unknown> | null = {}) {
  const owner = await createVerifiedTestUser();
  userIds.push(owner.userId);
  await db("users").where({ id: owner.userId }).update({ phone: uniquePhone() });
  const merchantId = generateId("merchant");
  await db("merchants").insert({
    id: merchantId,
    user_id: owner.userId,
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
  });
  let vehicleId: string | null = null;
  if (car) {
    vehicleId = generateId("vehicle");
    await db("vehicles").insert({
      id: vehicleId,
      merchant_id: merchantId,
      type: "suv",
      make: "Toyota",
      model: "Prado",
      year: "2020",
      registration: `KD${ulid().slice(-5).toUpperCase()}`,
      transmission: "Automatic",
      fuel: "Diesel",
      seats: 7,
      county: "Nairobi",
      daily_rate_amount: 650_000,
      daily_rate_currency: "KES",
      minimum_hire_days: 1,
      chauffeured: false,
      status: "live",
      ...car,
    });
  }
  return { merchantId, vehicleId };
}

const DAY = 24 * 60 * 60 * 1000;
const NAIROBI = 3 * 60 * 60 * 1000;
function at(dayOffset: number, hour: number): string {
  const day = new Date(Date.now() + NAIROBI + dayOffset * DAY).toISOString().slice(0, 10);
  return new Date(Date.parse(`${day}T${String(hour).padStart(2, "0")}:00:00.000Z`) - NAIROBI).toISOString();
}

const quote = (vehicleId: string, q: Record<string, string>) =>
  request(app).get(`/catalog/vehicles/${vehicleId}/quote`).query(q);

describe("GET /catalog/vehicles/{id}/quote", () => {
  it("prices a 3-day self-drive car", async () => {
    const { vehicleId } = await merchant();
    const res = await quote(vehicleId!, { pickup_at: at(3, 9), dropoff_at: at(5, 17) });
    expect(res.status).toBe(200);
    expect(res.body.quoted).toBe(false);
    expect(res.body.lines).toEqual([
      {
        id: "hire",
        unit: "day",
        quantity: 3,
        rate: { amount: 650_000, currency: "KES" },
        amount: { amount: 1_950_000, currency: "KES" },
        separate: false,
      },
    ]);
    expect(res.body.total).toEqual({ amount: 1_950_000, currency: "KES" });
  });

  it("quote total equals the created booking's total_due", async () => {
    const hirer = await renter();
    const { merchantId, vehicleId } = await merchant();
    const driverId = await createTestDriver(merchantId, { daily_rate_amount: 300_000 });
    const dates = { pickup_at: at(3, 9), dropoff_at: at(4, 17) };

    const q = await quote(vehicleId!, { ...dates, driver_id: driverId });
    expect(q.status).toBe(200);
    expect(q.body.lines.map((l: { id: string }) => l.id)).toEqual(["hire", "driver"]);

    const created = await request(app)
      .post("/bookings")
      .set(bearer(hirer.accessToken))
      .set(idem())
      .send({ vehicle_id: vehicleId, driver_id: driverId, ...dates });
    expect(created.status).toBe(201);
    expect(q.body.total.amount).toBe(created.body.total_due.amount);
  });

  it("another owner's driver is a separate line, summed into the total", async () => {
    const hirer = await renter();
    const { vehicleId } = await merchant();
    const other = await merchant(null);
    const driverId = await createTestDriver(other.merchantId, { daily_rate_amount: 300_000 });
    const dates = { pickup_at: at(3, 9), dropoff_at: at(4, 17) };

    const q = await quote(vehicleId!, { ...dates, driver_id: driverId });
    expect(q.status).toBe(200);
    const driverLine = q.body.lines.find((l: { id: string }) => l.id === "driver");
    expect(driverLine.separate).toBe(true);

    const created = await request(app)
      .post("/bookings")
      .set(bearer(hirer.accessToken))
      .set(idem())
      .send({ vehicle_id: vehicleId, driver_id: driverId, ...dates });
    expect(created.status).toBe(201);
    const rows = await db("bookings").where({ hirer_id: hirer.userId });
    expect(rows).toHaveLength(2);
    const due = rows.reduce((s: number, b: { gross_amount: number; deposit_amount: number }) => s + b.gross_amount + b.deposit_amount, 0);
    expect(q.body.total.amount).toBe(due);
  });

  it("a quote-first listing has no total", async () => {
    const { vehicleId } = await merchant({ quote_required: true });
    const res = await quote(vehicleId!, { pickup_at: at(3, 9), dropoff_at: at(4, 17) });
    expect(res.status).toBe(200);
    expect(res.body.quoted).toBe(true);
    expect(res.body.total).toBeNull();
    expect(res.body.lines).toEqual([]);
  });

  it("below the minimum is 422 below_minimum_hire", async () => {
    const { vehicleId } = await merchant({ minimum_hire_days: 3 });
    const res = await quote(vehicleId!, { pickup_at: at(3, 9), dropoff_at: at(3, 17) });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("below_minimum_hire");
  });

  it("says nothing about commission or deposit", async () => {
    const { vehicleId } = await merchant();
    const res = await quote(vehicleId!, { pickup_at: at(3, 9), dropoff_at: at(4, 17) });
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toMatch(/commission|deposit/i);
  });
});
