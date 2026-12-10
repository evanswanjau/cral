import { afterAll, describe, expect, it } from "vitest";
import request from "supertest";
import { ulid } from "ulid";
import { createApp } from "../../../app.js";
import { db } from "../../../db/client.js";
import { generateId } from "../../../lib/ids.js";
import { nairobiDayKey } from "../../../lib/dates.js";
import { createTestAdmin, createVerifiedTestUser } from "../../../test/helpers.js";
import { askAfterViewings } from "../service.js";

/**
 * Who bought it (Phase 6 CS3d). Either side's yes records the sale, the
 * buyer's even on a withdrawn listing; a disagreement holds the listing
 * for Ops; "Mark sold" names the buyer or "someone else"; the day after a
 * viewing both sides are asked once, a "still deciding" buyer once more.
 */

const app = createApp();
const userIds: string[] = [];
const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
const idem = (key = `sar-${ulid()}`) => ({ "Idempotency-Key": key });

afterAll(async () => {
  if (userIds.length) await db("users").whereIn("id", userIds).delete();
  await db.destroy();
});

let phoneSeq = 0;
async function person(name = "Achieng Otieno") {
  const u = await createVerifiedTestUser();
  userIds.push(u.userId);
  const phone = `+2547${String(phoneSeq++ % 10)}${String(Date.now() % 10_000_000).padStart(7, "0")}`.slice(0, 13);
  await db("users").where({ id: u.userId }).update({ full_name: name, phone, phone_verified: true });
  return { ...u, phone };
}

async function liveListing() {
  const seller = await person("Jane Wairimu");
  const merchantId = generateId("merchant");
  await db("merchants").insert({
    id: merchantId, user_id: seller.userId, owner_type: "individual", first_name: "Jane", surname: "Wairimu",
    payout_method: "mpesa", payout_same: true, onboarding_step: 5, onboarding_max_step: 5, onboarding_screen: "done",
    onboarding_submitted: true, approved_at: new Date(),
  });
  const id = generateId("saleListing");
  await db("sale_listings").insert({
    id, merchant_id: merchantId, ref: `S-TEST-${ulid().slice(-6)}`, body_type: "sedan", make: "Toyota", model: "Axio",
    year: 2016, registration: `KZR ${ulid().slice(-4)}`, mileage_km: 90000, transmission: "automatic", fuel: "petrol",
    import_status: "locally_used", accident_history: "none", known_faults: "None known", encumbered: false,
    asking_price_amount: 1_200_000_00, asking_price_currency: "KES", county: "Nairobi", viewing_area: "Kilimani",
    status: "live", live_at: new Date(),
  });
  return { seller, merchantId, listingId: id };
}

/** A buyer whose viewing of the listing is confirmed, then (by default) done. */
async function viewed(listingId: string, sellerToken: string, done = true) {
  const buyer = await person();
  const ask = await request(app)
    .post(`/sale-listings/${listingId}/viewings`)
    .set(bearer(buyer.accessToken))
    .send({ preferred_day: nairobiDayKey(new Date()), preferred_slot: "morning" });
  expect(ask.status).toBe(201);
  const id = ask.body.id as string;
  const ok = await request(app)
    .post(`/merchant/sale-viewings/${id}/confirm`)
    .set(bearer(sellerToken))
    .send({ scheduled_at: new Date(Date.now() + 86_400_000).toISOString(), place: "Yaya Centre" });
  expect(ok.status).toBe(200);
  if (done) await db("sale_viewings").where({ id }).update({ status: "done", scheduled_at: new Date(Date.now() - 86_400_000), closed_at: new Date() });
  return { buyer, viewingId: id };
}

const buyerSays = (token: string, id: string, answer: string) =>
  request(app).post(`/me/sale-viewings/${id}/answer`).set(bearer(token)).send({ answer });
const sellerSays = (token: string, id: string, answer: string) =>
  request(app).post(`/merchant/sale-viewings/${id}/answer`).set(bearer(token)).send({ answer });
const listingStatus = async (id: string) => (await db("sale_listings").where({ id }).first("status")).status as string;
const records = (listingId: string) => db("sale_records").where({ sale_listing_id: listingId });

describe("sale records", () => {
  it("records the sale on the buyer's yes, closes the other requests and tells the seller", async () => {
    const { listingId, seller, merchantId } = await liveListing();
    const { buyer, viewingId } = await viewed(listingId, seller.accessToken);
    const other = await viewed(listingId, seller.accessToken, false);

    // Not before the viewing day has passed.
    expect((await buyerSays(other.buyer.accessToken, other.viewingId, "bought")).body.error.code).toBe("sale_viewing_not_done");

    const res = await buyerSays(buyer.accessToken, viewingId, "bought");
    expect(res.status).toBe(200);
    expect(res.body.buyer_answer).toBe("bought");
    expect(await listingStatus(listingId)).toBe("sold");
    const [rec] = await records(listingId);
    expect(rec).toMatchObject({ status: "recorded", source: "buyer_answered", buyer_user_id: buyer.userId, listing_status_before: "live" });
    expect(rec.id).toMatch(/^sar_/);
    expect(Number(rec.asking_price_amount)).toBe(1_200_000_00);
    expect((await db("sale_viewings").where({ id: other.viewingId }).first()).status).toBe("cancelled");
    expect(await db("notifications").where({ merchant_id: merchantId }).where("title", "like", "Sale recorded%")).toHaveLength(1);
    expect(await db("audit_log").where({ entity_id: listingId, action: "sale_record.recorded" })).toHaveLength(1);

    // Saying it twice changes nothing.
    expect((await buyerSays(buyer.accessToken, viewingId, "bought")).status).toBe(200);
    expect(await records(listingId)).toHaveLength(1);
  });

  it("counts the buyer's yes on a withdrawn listing", async () => {
    const { listingId, seller } = await liveListing();
    const { buyer, viewingId } = await viewed(listingId, seller.accessToken);
    expect((await request(app).post(`/merchant/sale-listings/${listingId}/status`).set(bearer(seller.accessToken)).send({ to: "withdrawn" })).status).toBe(200);
    await buyerSays(buyer.accessToken, viewingId, "bought");
    expect(await listingStatus(listingId)).toBe("sold");
    expect((await records(listingId))[0]).toMatchObject({ status: "recorded", listing_status_before: "withdrawn" });
  });

  it("holds the listing when the seller says it's still available, and Ops dismissing puts it back", async () => {
    const { listingId, seller } = await liveListing();
    const { buyer, viewingId } = await viewed(listingId, seller.accessToken);
    await buyerSays(buyer.accessToken, viewingId, "bought");
    const no = await sellerSays(seller.accessToken, viewingId, "available");
    expect(no.status).toBe(200);
    expect(await listingStatus(listingId)).toBe("held");
    expect((await records(listingId))[0]).toMatchObject({ status: "disputed", disputed_by: "seller" });
    expect((await request(app).get(`/sale-listings/${listingId}`)).status).toBe(404);

    const ops = await createTestAdmin("admin_reviewer", ["sales"]);
    const list = await request(app).get("/admin/sale-records").set(bearer(ops.token));
    const row = list.body.data.find((r: { listing: { id: string } }) => r.listing.id === listingId);
    expect(row.buyer.phone).toBe(buyer.phone);
    expect(row.seller.phone).toBe(seller.phone);
    expect(row.viewing).toMatchObject({ buyer_answer: "bought", seller_answer: "available" });

    const out = await request(app).post(`/admin/sale-records/${row.id}/decide`).set(bearer(ops.token)).set(idem()).send({ action: "dismiss", note: "Spoke to both; the buyer picked another car." });
    expect(out.status).toBe(200);
    expect(out.body.status).toBe("dismissed");
    expect(out.body.buyer.phone).toBeNull();
    expect(await listingStatus(listingId)).toBe("live");
    expect((await request(app).post(`/admin/sale-records/${row.id}/decide`).set(bearer(ops.token)).set(idem()).send({ action: "record", note: "again" })).status).toBe(409);
    expect((await request(app).get("/admin/sale-records").set(bearer(buyer.accessToken))).status).not.toBe(200);
  });

  it("disputes when the seller said available first, and Ops recording makes it sold", async () => {
    const { listingId, seller } = await liveListing();
    const { buyer, viewingId } = await viewed(listingId, seller.accessToken);
    await sellerSays(seller.accessToken, viewingId, "available");
    expect(await listingStatus(listingId)).toBe("live");
    await buyerSays(buyer.accessToken, viewingId, "bought");
    expect(await listingStatus(listingId)).toBe("held");
    const [rec] = await records(listingId);
    const ops = await createTestAdmin("admin_reviewer", ["sales"]);
    await request(app).post(`/admin/sale-records/${rec.id}/decide`).set(bearer(ops.token)).set(idem()).send({ action: "record", note: "The seller confirmed on the phone." });
    expect(await listingStatus(listingId)).toBe("sold");
    expect((await records(listingId))[0].status).toBe("recorded");
  });

  it("takes an Idempotency-Key on Ops' decide: required, replayed once, refused on another body", async () => {
    const { listingId, seller } = await liveListing();
    const { buyer, viewingId } = await viewed(listingId, seller.accessToken);
    await sellerSays(seller.accessToken, viewingId, "available");
    await buyerSays(buyer.accessToken, viewingId, "bought");
    const [rec] = await records(listingId);
    const ops = await createTestAdmin("admin_reviewer", ["sales"]);
    const url = `/admin/sale-records/${rec.id}/decide`;
    const body = { action: "record", note: "The seller confirmed on the phone." };

    const bare = await request(app).post(url).set(bearer(ops.token)).send(body);
    expect(bare.status).toBe(400);
    expect(bare.body.error.code).toBe("idempotency_key_required");
    expect((await records(listingId))[0].status).toBe("disputed");

    const key = `sar-${ulid()}`;
    const first: request.Response = await request(app).post(url).set(bearer(ops.token)).set(idem(key)).send(body);
    expect(first.status).toBe(200);
    expect(first.body.status).toBe("recorded");
    const invoicesAfterFirst = await db("invoices").where({ sale_record_id: rec.id });
    const auditAfterFirst = await db("audit_log").where({ entity_id: listingId, action: "sale_record.upheld" });
    expect(auditAfterFirst).toHaveLength(1);

    const replay: request.Response = await request(app).post(url).set(bearer(ops.token)).set(idem(key)).send(body);
    expect(replay.status).toBe(200);
    expect(replay.body).toEqual(first.body);
    expect(await db("invoices").where({ sale_record_id: rec.id })).toHaveLength(invoicesAfterFirst.length);
    expect(await db("audit_log").where({ entity_id: listingId, action: "sale_record.upheld" })).toHaveLength(1);

    const other: request.Response = await request(app).post(url).set(bearer(ops.token)).set(idem(key)).send({ action: "dismiss", note: "Changed my mind." });
    expect(other.status).toBe(409);
    expect(other.body.error.code).toBe("idempotency_conflict");
    expect((await records(listingId))[0].status).toBe("recorded");
  });

  it("asks who bought it on Mark sold, and the named buyer can say no", async () => {
    const { listingId, seller } = await liveListing();
    const { buyer, viewingId } = await viewed(listingId, seller.accessToken, false);
    const bad = await request(app).post(`/merchant/sale-listings/${listingId}/status`).set(bearer(seller.accessToken)).send({ to: "sold", buyer_viewing_id: "svw_nope" });
    expect(bad.body.error.code).toBe("buyer_viewing_invalid");
    expect(await listingStatus(listingId)).toBe("live");

    const sold = await request(app).post(`/merchant/sale-listings/${listingId}/status`).set(bearer(seller.accessToken)).send({ to: "sold", buyer_viewing_id: viewingId });
    expect(sold.status).toBe(200);
    expect((await records(listingId))[0]).toMatchObject({ source: "seller_marked", buyer_user_id: buyer.userId });
    const v = await db("sale_viewings").where({ id: viewingId }).first();
    expect([v.status, v.seller_answer]).toEqual(["done", "sold"]);
    const sale = await request(app).get(`/merchant/sale-listings/${listingId}/sale`).set(bearer(seller.accessToken));
    expect(sale.body.sale).toMatchObject({ status: "recorded", buyer_name: "Achieng Otieno" });

    await buyerSays(buyer.accessToken, viewingId, "not_bought");
    expect(await listingStatus(listingId)).toBe("held");
    expect((await records(listingId))[0]).toMatchObject({ status: "disputed", disputed_by: "buyer" });
  });

  it("records 'someone else' with no buyer, and refuses a second sale to another buyer", async () => {
    const { listingId, seller } = await liveListing();
    const { viewingId } = await viewed(listingId, seller.accessToken);
    await request(app).post(`/merchant/sale-listings/${listingId}/status`).set(bearer(seller.accessToken)).send({ to: "sold" });
    expect((await records(listingId))[0]).toMatchObject({ status: "recorded", buyer_user_id: null, source: "seller_marked" });
    expect((await sellerSays(seller.accessToken, viewingId, "sold")).body.error.code).toBe("sale_already_recorded");
  });

  it("asks both sides once the day after, and a deciding buyer once more after 7 days", async () => {
    const { listingId, seller, merchantId } = await liveListing();
    const { buyer, viewingId } = await viewed(listingId, seller.accessToken);
    await askAfterViewings();
    await askAfterViewings();
    expect(await db("notifications").where({ user_id: buyer.userId }).where("title", "like", "Did you buy%")).toHaveLength(1);
    expect(await db("notifications").where({ merchant_id: merchantId }).where("title", "like", "Did you sell%")).toHaveLength(1);

    await buyerSays(buyer.accessToken, viewingId, "deciding");
    await db("sale_viewings").where({ id: viewingId }).update({ buyer_answered_at: new Date(Date.now() - 8 * 86_400_000) });
    await askAfterViewings();
    await askAfterViewings();
    expect(await db("notifications").where({ user_id: buyer.userId }).where("title", "like", "Still thinking%")).toHaveLength(1);
    expect(await listingStatus(listingId)).toBe("live");
  });
});
