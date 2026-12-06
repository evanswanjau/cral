import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { ulid } from "ulid";
import { createApp } from "../../../app.js";
import { db } from "../../../db/client.js";
import { generateId } from "../../../lib/ids.js";
import { createTestAdmin, createVerifiedTestUser } from "../../../test/helpers.js";

/**
 * Phase 7 R6: the Ops Ctrl-K search. Finds a booking by its car's H- ref
 * or its own CB- ref, a person by phone however it is typed, and only
 * ever returns what the admin's role and queues can open.
 */

const app = createApp();
const userIds: string[] = [];
const merchantIds: string[] = [];
const bookingIds: string[] = [];
const adminIds: string[] = [];

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

async function newAdmin(role: Parameters<typeof createTestAdmin>[0], queues: string[] = []) {
  const a = await createTestAdmin(role, queues);
  adminIds.push(a.adminId);
  return a.token;
}

/** A unique Kenyan mobile for this run: +2547 then 8 digits. */
function uniquePhone(): string {
  const digits = ulid().slice(-8).replace(/[^0-9]/g, (c) => String(c.charCodeAt(0) % 10));
  return `+2547${digits}`;
}

// A listing ref in a day no real data uses (Nairobi date 00-01-01), with a
// per-run sequence so parallel runs on the shared DB don't collide.
const seq = String(Math.floor(Math.random() * 900) + 100);
const listingRef = `H-000101-${seq}`;
const bookingRef = `CB-000101-${seq}`;

let merchantId = "";
let vehicleId = "";
let driverBookingId = "";
let outsiderId = "";
let bookingId = "";
let hirerId = "";
let hirerPhone = "";
const tag = ulid().slice(-6);
const hirerName = `Wanjiru Searchable ${tag}`;
const companyName = `Searchable Motors ${tag}`;

beforeAll(async () => {
  const owner = await createVerifiedTestUser();
  userIds.push(owner.userId);
  await db("users").where({ id: owner.userId }).update({ full_name: "Peter Mwangi", phone: uniquePhone() });

  merchantId = generateId("merchant");
  await db("merchants").insert({
    id: merchantId,
    user_id: owner.userId,
    owner_type: "company",
    company_name: companyName,
    first_name: "Peter",
    surname: "Mwangi",
    payout_method: "mpesa",
    payout_same: true,
    onboarding_step: 5,
    onboarding_max_step: 5,
    onboarding_screen: "done",
    onboarding_submitted: true,
    approved_at: new Date(),
  });
  merchantIds.push(merchantId);

  vehicleId = generateId("vehicle");
  await db("vehicles").insert({
    id: vehicleId,
    merchant_id: merchantId,
    type: "sedan",
    make: "Toyota",
    model: "Corolla",
    year: "2020",
    registration: `KA${ulid().slice(-5).toUpperCase()}`,
    transmission: "Automatic",
    fuel: "Petrol",
    seats: 5,
    county: "Nairobi",
    daily_rate_amount: 400_000,
    daily_rate_currency: "KES",
    minimum_hire_days: 1,
    chauffeured: false,
    status: "live",
    listing_ref: listingRef,
  });

  const hirer = await createVerifiedTestUser();
  userIds.push(hirer.userId);
  hirerId = hirer.userId;
  hirerPhone = uniquePhone();
  await db("users").where({ id: hirerId }).update({ full_name: hirerName, phone: hirerPhone });
  // A renter is someone with identity papers on file (`/admin/renters/:id` 404s otherwise).
  await db("documents").insert({
    id: generateId("document"),
    merchant_id: null,
    user_id: hirerId,
    vehicle_id: null,
    kind: "national_id",
    storage_key: `test/${hirerId}/national_id`,
    original_name: "national_id.pdf",
    size_bytes: 100,
    content_type: "application/pdf",
    review_state: "pending",
  });

  // Same name, no papers: not a renter, so never a person hit.
  const outsider = await createVerifiedTestUser();
  userIds.push(outsider.userId);
  outsiderId = outsider.userId;
  await db("users").where({ id: outsiderId }).update({ full_name: `${hirerName} Two`, phone: uniquePhone() });

  bookingId = generateId("booking");
  await db("bookings").insert({
    id: bookingId,
    ref: bookingRef,
    merchant_id: merchantId,
    vehicle_id: vehicleId,
    hirer_id: hirerId,
    status: "confirmed",
    pickup_at: new Date(Date.now() + 3 * 86400e3),
    dropoff_at: new Date(Date.now() + 5 * 86400e3),
    pickup_location: "Nairobi",
    dropoff_location: "Nairobi",
    gross_amount: 800_000,
    gross_currency: "KES",
    commission_amount: 80_000,
    commission_currency: "KES",
    merchant_net_amount: 720_000,
    merchant_net_currency: "KES",
    deposit_amount: 0,
    deposit_currency: "KES",
    payout_method: "mpesa",
    payout_detail: "0722000000",
    payout_account_name: "Peter Mwangi",
  });
  bookingIds.push(bookingId);

  // A driver-only booking: no vehicle, so its title comes from the driver.
  const driverId = generateId("driver");
  await db("drivers").insert({
    id: driverId,
    merchant_id: merchantId,
    full_name: "Otieno Driver",
    phone: uniquePhone(),
    // Both carry unique indexes: per-run values, so a killed run can't block the next.
    national_id: ulid().slice(-8),
    kra_pin: "A000000000Z",
    licence_number: `DL${ulid().slice(-8)}`,
    licence_expiry: "2030-01-01",
    county: "Nairobi",
  });
  driverBookingId = generateId("booking");
  await db("bookings").insert({
    id: driverBookingId,
    ref: `CB-000102-${seq}`,
    merchant_id: merchantId,
    vehicle_id: null,
    driver_id: driverId,
    hire_car_details: "Mazda Demio",
    hirer_id: hirerId,
    status: "requested",
    pickup_at: new Date(Date.now() + 3 * 86400e3),
    dropoff_at: new Date(Date.now() + 4 * 86400e3),
    pickup_location: "Nairobi",
    dropoff_location: "Nairobi",
    gross_amount: 300_000,
    gross_currency: "KES",
    commission_amount: 30_000,
    commission_currency: "KES",
    merchant_net_amount: 270_000,
    merchant_net_currency: "KES",
    deposit_amount: 0,
    deposit_currency: "KES",
    payout_method: "mpesa",
    payout_detail: "0722000000",
    payout_account_name: "Peter Mwangi",
  });
  bookingIds.push(driverBookingId);
});

afterAll(async () => {
  if (bookingIds.length) await db("bookings").whereIn("id", bookingIds).delete();
  if (merchantIds.length) {
    await db("vehicles").whereIn("merchant_id", merchantIds).delete();
    await db("drivers").whereIn("merchant_id", merchantIds).delete();
    await db("merchants").whereIn("id", merchantIds).delete();
  }
  if (userIds.length) {
    await db("documents").whereIn("user_id", userIds).delete();
    await db("users").whereIn("id", userIds).delete();
  }
  if (adminIds.length) await db("admin_users").whereIn("id", adminIds).delete();
  await db.destroy();
});

type Hit = { kind: string; id: string; ref: string | null; title: string; detail: string | null; status: string | null };

async function search(token: string, q: string): Promise<Hit[]> {
  const res = await request(app).get("/admin/search").query({ q }).set(bearer(token));
  expect(res.status).toBe(200);
  return res.body.data as Hit[];
}

describe("GET /admin/search", () => {
  it("finds a booking by its car's H- ref", async () => {
    const token = await newAdmin("admin_support", ["bookings"]);
    const hits = await search(token, listingRef);
    expect(hits).toContainEqual(
      expect.objectContaining({ kind: "booking", id: bookingId, ref: bookingRef, title: "Toyota Corolla", detail: hirerName, status: "confirmed" }),
    );
    // Support has no vehicles queue: the listing itself is not shown.
    expect(hits.some((h) => h.kind === "vehicle")).toBe(false);
  });

  it("finds a booking by its CB- ref typed without hyphens, any case", async () => {
    const token = await newAdmin("admin_support", ["bookings"]);
    const hits = await search(token, bookingRef.replace(/-/g, "").toLowerCase());
    expect(hits.map((h) => h.id)).toEqual([bookingId]);
  });

  it("finds a person by phone, however it is typed", async () => {
    const token = await newAdmin("admin_reviewer", ["renters"]);
    const local = `0${hirerPhone.slice(4)}`;
    for (const q of [hirerPhone, hirerPhone.slice(1), `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}`]) {
      const hits = await search(token, q);
      expect(hits.filter((h) => h.kind === "person")).toEqual([
        expect.objectContaining({ id: hirerId, title: hirerName, detail: hirerPhone, ref: null }),
      ]);
    }
  });

  it("finds a renter by part of their name, never someone without papers", async () => {
    const token = await newAdmin("admin_reviewer", ["renters"]);
    const ids = (await search(token, hirerName.slice(9).toUpperCase())).map((h) => h.id);
    expect(ids).toContain(hirerId);
    expect(ids).not.toContain(outsiderId);
  });

  it("finds a merchant by company name", async () => {
    const token = await newAdmin("admin_reviewer", ["merchants"]);
    const hits = await search(token, `motors ${tag}`);
    expect(hits).toEqual([expect.objectContaining({ kind: "merchant", id: merchantId, title: companyName, status: "approved" })]);
  });

  it("titles a driver-only booking by its driver", async () => {
    const token = await newAdmin("admin_support", ["bookings"]);
    const hits = await search(token, `CB-000102-${seq}`);
    expect(hits).toEqual([expect.objectContaining({ id: driverBookingId, title: "Driver Otieno Driver - Mazda Demio" })]);
  });

  it("returns only what the role and queues can open", async () => {
    const finance = await newAdmin("admin_finance");
    expect(await search(finance, bookingRef)).toEqual([]);

    const renterReviewer = await newAdmin("admin_reviewer", ["renters"]);
    expect(await search(renterReviewer, listingRef)).toEqual([]);

    const vehicleReviewer = await newAdmin("admin_reviewer", ["vehicles"]);
    expect((await search(vehicleReviewer, listingRef)).map((h) => h.kind)).toEqual(["vehicle"]);

    const owner = await newAdmin("admin_super");
    const kinds = (await search(owner, listingRef)).map((h) => `${h.kind}:${h.id}`);
    expect(kinds).toEqual([`booking:${bookingId}`, `vehicle:${vehicleId}`]);
  });

  it("matches % and _ as text, not as wildcards", async () => {
    const token = await newAdmin("admin_reviewer", ["renters"]);
    expect(await search(token, "%%")).toEqual([]);
    expect(await search(token, "__")).toEqual([]);
  });

  it("rejects a q under 2 characters, and a missing token", async () => {
    const token = await newAdmin("admin_super");
    const short = await request(app).get("/admin/search").query({ q: " a " }).set(bearer(token));
    expect(short.status).toBe(422);
    expect(short.body.error.field).toBe("q");
    const anon = await request(app).get("/admin/search").query({ q: listingRef });
    expect(anon.status).toBe(401);
  });
});
