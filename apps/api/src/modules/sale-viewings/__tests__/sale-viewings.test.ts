import { afterAll, describe, expect, it } from "vitest";
import request from "supertest";
import { ulid } from "ulid";
import { createApp } from "../../../app.js";
import { db } from "../../../db/client.js";
import { generateId } from "../../../lib/ids.js";
import { nairobiDayKey } from "../../../lib/dates.js";
import { createTestAdmin, createVerifiedTestUser } from "../../../test/helpers.js";
import { sweepSaleViewings } from "../service.js";

/**
 * Viewing requests (Phase 6 CS3c). The rules the design names: a verified
 * phone to ask; one open request per buyer per car (several buyers per
 * car); phone numbers only once confirmed, both ways; the 7-day lapse;
 * `done` once the day passes; a sold or withdrawn listing closes its open
 * requests; Ops reads but never acts. Every change audited.
 */

const app = createApp();
const userIds: string[] = [];
const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

afterAll(async () => {
  if (userIds.length) await db("users").whereIn("id", userIds).delete();
  await db.destroy();
});

let phoneSeq = 0;
async function person(opts: { verified?: boolean } = {}) {
  const u = await createVerifiedTestUser();
  userIds.push(u.userId);
  const digits = `${Date.now() % 10_000_000}`.padStart(7, "0").slice(-7);
  const phone = `+2547${(phoneSeq++ % 10)}${digits}`.slice(0, 13);
  await db("users").where({ id: u.userId }).update({ full_name: "Achieng Otieno", phone, phone_verified: opts.verified !== false });
  return { ...u, phone };
}

async function liveListing() {
  const seller = await person();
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
    status: "live",
    live_at: new Date(),
  });
  return { seller, merchantId, listingId: id };
}

const today = () => nairobiDayKey(new Date());
const ask = (token: string, listingId: string, body: object = {}) =>
  request(app)
    .post(`/sale-listings/${listingId}/viewings`)
    .set(bearer(token))
    .send({ preferred_day: today(), preferred_slot: "morning", message: "Can I bring a mechanic?", ...body });
const tomorrowAt10 = () => new Date(Date.now() + 86_400_000).toISOString();

describe("sale viewings", () => {
  it("needs a verified phone, and keeps one open request per buyer per car while others can ask", async () => {
    const { listingId } = await liveListing();
    const unverified = await person({ verified: false });
    const res = await ask(unverified.accessToken, listingId);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("phone_verification_required");

    const buyer = await person();
    const first = await ask(buyer.accessToken, listingId);
    expect(first.status).toBe(201);
    expect(first.body.status).toBe("requested");
    expect(first.body.id).toMatch(/^svw_/);
    const again = await ask(buyer.accessToken, listingId);
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("viewing_already_requested");

    const other = await person();
    expect((await ask(other.accessToken, listingId)).status).toBe(201);

    const audit = await db("audit_log").where({ entity_type: "sale_viewing", entity_id: first.body.id, action: "sale_viewing.requested" });
    expect(audit).toHaveLength(1);
  });

  it("refuses a day out of range, the seller's own car and a listing that isn't live", async () => {
    const { listingId, seller } = await liveListing();
    const buyer = await person();
    expect((await ask(buyer.accessToken, listingId, { preferred_day: "2020-01-01" })).body.error.code).toBe("preferred_day_out_of_range");
    expect((await ask(seller.accessToken, listingId)).body.error.code).toBe("own_listing");
    await db("sale_listings").where({ id: listingId }).update({ status: "paused" });
    expect((await ask(buyer.accessToken, listingId)).status).toBe(404);
  });

  it("shows neither phone before a confirmation, and both after it", async () => {
    const { listingId, seller } = await liveListing();
    const buyer = await person();
    const req = await ask(buyer.accessToken, listingId);
    const id = req.body.id as string;

    const sellerList = await request(app).get(`/merchant/sale-listings/${listingId}/viewings`).set(bearer(seller.accessToken));
    const before = sellerList.body.data.find((v: { id: string }) => v.id === id);
    expect(before.buyer).toEqual({ name: "Achieng", phone: null });
    expect(JSON.stringify(sellerList.body)).not.toContain(buyer.phone);
    const mine = await request(app).get("/me/sale-viewings").set(bearer(buyer.accessToken));
    expect(mine.body.data[0].seller).toEqual({ name: "Jane", phone: null });
    expect(JSON.stringify(mine.body)).not.toContain(seller.phone);

    const list = await request(app).get("/merchant/sale-listings").set(bearer(seller.accessToken));
    expect(list.body.counts.viewings_waiting).toBe(1);

    const ok = await request(app)
      .post(`/merchant/sale-viewings/${id}/confirm`)
      .set(bearer(seller.accessToken))
      .send({ scheduled_at: tomorrowAt10(), place: "Yaya Centre car park" });
    expect(ok.status).toBe(200);
    expect(ok.body.status).toBe("confirmed");
    expect(ok.body.buyer).toEqual({ name: "Achieng Otieno", phone: buyer.phone });

    const after = await request(app).get("/me/sale-viewings").set(bearer(buyer.accessToken));
    expect(after.body.data[0].seller).toEqual({ name: "Jane W.", phone: seller.phone });
    expect(after.body.data[0].place).toBe("Yaya Centre car park");

    const note = await db("notifications").where({ user_id: buyer.userId, subject_type: "sale_viewing", subject_id: id }).first();
    expect(note?.title).toMatch(/^Viewing confirmed/);

    // A second answer to the same request is refused.
    const twice = await request(app).post(`/merchant/sale-viewings/${id}/decline`).set(bearer(seller.accessToken)).send({ reason: "Sold" });
    expect(twice.status).toBe(409);

    // Once cancelled, the numbers are gone again.
    const cancel = await request(app).post(`/me/sale-viewings/${id}/cancel`).set(bearer(buyer.accessToken)).send({ reason: "Found another" });
    expect(cancel.body.status).toBe("cancelled");
    expect(cancel.body.seller.phone).toBeNull();
    const sellerNote = await db("notifications").where({ subject_type: "sale_listing", subject_id: listingId }).orderBy("created_at", "desc").first();
    expect(sellerNote?.title).toMatch(/^Viewing cancelled/);
  });

  it("lets a seller decline with a reason the buyer reads, and nobody else touch the request", async () => {
    const { listingId, seller } = await liveListing();
    const buyer = await person();
    const id = (await ask(buyer.accessToken, listingId)).body.id as string;
    const stranger = await person();
    expect((await request(app).post(`/merchant/sale-viewings/${id}/confirm`).set(bearer(stranger.accessToken)).send({ scheduled_at: tomorrowAt10(), place: "x y" })).status).toBe(404);
    expect((await request(app).post(`/me/sale-viewings/${id}/cancel`).set(bearer(stranger.accessToken)).send({})).status).toBe(404);

    const no = await request(app).post(`/merchant/sale-viewings/${id}/decline`).set(bearer(seller.accessToken)).send({ reason: "Already promised to someone" });
    expect(no.body.status).toBe("declined");
    const mine = await request(app).get("/me/sale-viewings").set(bearer(buyer.accessToken));
    expect(mine.body.data[0].decline_reason).toBe("Already promised to someone");
    // A closed request frees the buyer to ask again.
    expect((await ask(buyer.accessToken, listingId)).status).toBe(201);
  });

  it("closes open requests when the seller marks the car sold, and tells each buyer", async () => {
    const { listingId, seller } = await liveListing();
    const a = await person();
    const b = await person();
    const ida = (await ask(a.accessToken, listingId)).body.id as string;
    const idb = (await ask(b.accessToken, listingId)).body.id as string;
    await request(app).post(`/merchant/sale-viewings/${idb}/confirm`).set(bearer(seller.accessToken)).send({ scheduled_at: tomorrowAt10(), place: "Kilimani" });

    const sold = await request(app).post(`/merchant/sale-listings/${listingId}/status`).set(bearer(seller.accessToken)).send({ to: "sold" });
    expect(sold.status).toBe(200);
    const rows = await db("sale_viewings").whereIn("id", [ida, idb]);
    expect(rows.map((r) => [r.status, r.cancelled_by, r.cancel_reason])).toEqual([
      ["cancelled", "system", "listing_sold"],
      ["cancelled", "system", "listing_sold"],
    ]);
    const notes = await db("notifications").whereIn("user_id", [a.userId, b.userId]).where("title", "like", "Viewing closed%");
    expect(notes).toHaveLength(2);
  });

  it("lapses a request after 7 days unanswered and marks a confirmed viewing done once its day has passed", async () => {
    const { listingId, seller } = await liveListing();
    const a = await person();
    const b = await person();
    const ida = (await ask(a.accessToken, listingId)).body.id as string;
    const idb = (await ask(b.accessToken, listingId)).body.id as string;
    await request(app).post(`/merchant/sale-viewings/${idb}/confirm`).set(bearer(seller.accessToken)).send({ scheduled_at: tomorrowAt10(), place: "Kilimani" });

    await db("sale_viewings").where({ id: ida }).update({ created_at: new Date(Date.now() - 8 * 86_400_000) });
    await db("sale_viewings").where({ id: idb }).update({ scheduled_at: new Date(Date.now() - 2 * 86_400_000) });
    await sweepSaleViewings();
    const rows = Object.fromEntries((await db("sale_viewings").whereIn("id", [ida, idb])).map((r) => [r.id, r.status]));
    expect(rows[ida]).toBe("lapsed");
    expect(rows[idb]).toBe("done");
    expect(await db("audit_log").where({ entity_id: ida, action: "sale_viewing.lapsed" })).toHaveLength(1);
  });

  it("lets Ops read every request, with names and no phones, and filter those waiting over a day", async () => {
    const { listingId } = await liveListing();
    const buyer = await person();
    const id = (await ask(buyer.accessToken, listingId)).body.id as string;
    await db("sale_viewings").where({ id }).update({ created_at: new Date(Date.now() - 30 * 3_600_000) });
    const ops = await createTestAdmin("admin_reviewer", ["sales"]);
    const res = await request(app).get("/admin/sale-viewings").query({ waiting_over_hours: 24, limit: 100 }).set(bearer(ops.token));
    expect(res.status).toBe(200);
    const row = res.body.data.find((v: { id: string }) => v.id === id);
    expect(row.buyer).toEqual({ name: "Achieng Otieno", phone: null });
    expect(row.seller.phone).toBeNull();
    expect(res.body.counts.waiting_over_24h).toBeGreaterThanOrEqual(1);
    expect((await request(app).get("/admin/sale-viewings").set(bearer(buyer.accessToken))).status).not.toBe(200);
  });
});
