import { afterAll, describe, expect, it } from "vitest";
import request from "supertest";
import { ulid } from "ulid";
import { createApp } from "../../../app.js";
import { db } from "../../../db/client.js";
import { generateId } from "../../../lib/ids.js";
import { createVerifiedTestUser } from "../../../test/helpers.js";

/**
 * The seller's phone (owner's call, 2026-12-10): straight to a signed-in
 * buyer with a verified phone, and to nobody else.
 */

const app = createApp();
const userIds: string[] = [];
const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

afterAll(async () => {
  if (userIds.length) await db("users").whereIn("id", userIds).delete();
  await db.destroy();
});

let seq = 0;
async function person(opts: { phone?: boolean; verified?: boolean } = {}) {
  const u = await createVerifiedTestUser();
  userIds.push(u.userId);
  const tail = `${Date.now() % 10_000_000}`.padStart(7, "0");
  const phone = opts.phone === false ? null : `+2547${seq++ % 10}${tail}`;
  await db("users").where({ id: u.userId }).update({ phone, phone_verified: phone !== null && opts.verified !== false });
  return { ...u, phone };
}

async function listing(opts: { sellerVerified?: boolean; status?: string; sample?: boolean } = {}) {
  const seller = await person({ verified: opts.sellerVerified !== false });
  const merchantId = generateId("merchant");
  await db("merchants").insert({
    id: merchantId,
    user_id: seller.userId,
    owner_type: "individual",
    first_name: "Jane",
    surname: "Wairimu",
    payout_method: "mpesa",
    payout_same: true,
    onboarding_step: 5,
    onboarding_max_step: 5,
    onboarding_screen: "done",
    onboarding_submitted: true,
    approved_at: new Date(),
    is_sample: opts.sample === true,
  });
  const id = generateId("saleListing");
  await db("sale_listings").insert({
    id,
    merchant_id: merchantId,
    ref: `S-TEST-${ulid().slice(-6)}`,
    body_type: "sedan",
    make: "Toyota",
    model: "Axio",
    year: 2016,
    registration: `KZV ${ulid().slice(-4)}`,
    mileage_km: 90000,
    transmission: "automatic",
    fuel: "petrol",
    import_status: "locally_used",
    accident_history: "none",
    known_faults: "None known",
    encumbered: false,
    asking_price_amount: 1_200_000_00,
    asking_price_currency: "KES",
    county: "Nairobi",
    viewing_area: "Kilimani",
    status: opts.status ?? "live",
    live_at: new Date(),
  });
  return { seller, id };
}

const contact = (id: string, token?: string) => {
  const req = request(app).post(`/sale-listings/${id}/contact`);
  return (token ? req.set(bearer(token)) : req).send({});
};

describe("seller contact", () => {
  it("shows the name and phone to a signed-in buyer with a verified phone, and audits it", async () => {
    const car = await listing();
    const buyer = await person();
    const res = await contact(car.id, buyer.accessToken);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ seller_name: "Jane", phone: car.seller.phone });
    expect(res.headers["cache-control"]).toBe("no-store");
    const audit = await db("audit_log").where({ entity_id: car.id, action: "sale_listing.contact_shown", actor_id: buyer.userId });
    expect(audit).toHaveLength(1);
  });

  it("never sends the phone to someone signed out, without a phone, or not verified", async () => {
    const car = await listing();
    const out = await contact(car.id);
    expect(out.status).toBe(401);

    const noPhone = await contact(car.id, (await person({ phone: false })).accessToken);
    expect(noPhone.status).toBe(422);
    expect(noPhone.body.error.code).toBe("phone_required");

    const unverified = await contact(car.id, (await person({ verified: false })).accessToken);
    expect(unverified.status).toBe(422);
    expect(unverified.body.error.code).toBe("phone_verification_required");

    const page = await request(app).get(`/sale-listings/${car.id}`);
    expect(page.status).toBe(200);
    for (const res of [out, noPhone, unverified, page]) expect(JSON.stringify(res.body)).not.toContain(car.seller.phone);
  });

  it("only for a public listing that isn't a sample or the buyer's own", async () => {
    const buyer = await person();
    const paused = await listing({ status: "paused" });
    expect((await contact(paused.id, buyer.accessToken)).status).toBe(404);

    const sample = await contact((await listing({ sample: true })).id, buyer.accessToken);
    expect(sample.status).toBe(409);
    expect(sample.body.error.code).toBe("sample_listing");

    const own = await listing();
    const mine = await contact(own.id, own.seller.accessToken);
    expect(mine.status).toBe(409);
    expect(mine.body.error.code).toBe("own_listing");
  });

  it("gives no number the seller hasn't verified", async () => {
    const car = await listing({ sellerVerified: false });
    const res = await contact(car.id, (await person()).accessToken);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ seller_name: "Jane", phone: null });
  });
});
