import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { ulid } from "ulid";
import { createApp } from "../../../app.js";
import { db } from "../../../db/client.js";
import { generateId } from "../../../lib/ids.js";
import { createTestAdmin, createVerifiedTestUser } from "../../../test/helpers.js";
import { handleCallback } from "../../payments/service.js";

/**
 * Reviews (Phase 5 PT10): only from a completed, unrefunded purchase, once
 * per item; averages from visible reviews with their real count, nothing
 * when there are none; Ops removes abuse.
 */

const app = createApp();
const userIds: string[] = [];
const merchantIds: string[] = [];
const outletIds: string[] = [];
const categoryIds: string[] = [];
const adminIds: string[] = [];
const T = ulid().slice(-6).toLowerCase();
let leaf = "";

afterAll(async () => {
  const checkoutIds = (await db("checkouts").whereIn("user_id", userIds).pluck("id")) as string[];
  const orderIds = (await db("orders").whereIn("user_id", userIds).pluck("id")) as string[];
  if (orderIds.length) {
    await db("parts_product_reviews").whereIn("order_item_id", db("order_items").whereIn("order_id", orderIds).select("id")).delete();
    await db("order_items").whereIn("order_id", orderIds).delete();
    await db("orders").whereIn("id", orderIds).delete();
  }
  if (checkoutIds.length) {
    await db("payment_requests").whereIn("checkout_id", checkoutIds).delete();
    await db("checkouts").whereIn("id", checkoutIds).delete();
  }
  if (merchantIds.length) {
    await db("parts_products").whereIn("merchant_id", merchantIds).delete();
    await db("outlets").whereIn("id", outletIds).delete();
  }
  if (userIds.length) await db("users").whereIn("id", userIds).delete();
  if (adminIds.length) await db("admin_users").whereIn("id", adminIds).delete();
  if (categoryIds.length) {
    await db("part_categories").whereIn("id", categoryIds).whereNotNull("parent_id").delete();
    await db("part_categories").whereIn("id", categoryIds).delete();
  }
  await db.destroy();
});

beforeAll(async () => {
  const top = generateId("partCategory");
  leaf = generateId("partCategory");
  categoryIds.push(top, leaf);
  await db("part_categories").insert({ id: top, name: `Filters ${T}`, slug: `filters-rv-${T}` });
  await db("part_categories").insert({ id: leaf, parent_id: top, name: `Air filters ${T}`, slug: `air-filters-rv-${T}` });
});

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
const idem = () => ({ "Idempotency-Key": `rv-${ulid()}` });

async function boughtItem() {
  const owner = await createVerifiedTestUser();
  userIds.push(owner.userId);
  const merchantId = generateId("merchant");
  merchantIds.push(merchantId);
  await db("merchants").insert({
    id: merchantId,
    user_id: owner.userId,
    owner_type: "individual",
    first_name: "Parts",
    surname: "Seller",
    payout_method: "mpesa",
    payout_same: true,
    onboarding_step: 5,
    onboarding_max_step: 5,
    onboarding_screen: "done",
    onboarding_submitted: true,
    approved_at: new Date(),
  });
  const outletId = generateId("outlet");
  outletIds.push(outletId);
  await db("outlets").insert({
    id: outletId,
    merchant_id: merchantId,
    kind: "parts",
    name: `Shop ${T}`,
    address: "Kirinyaga Road",
    county: "Nairobi",
    opening_hours: "Mon to Sat",
    service_types: [],
    status: "live",
  });
  const productId = generateId("partsProduct");
  await db("parts_products").insert({
    id: productId,
    merchant_id: merchantId,
    outlet_id: outletId,
    category_id: leaf,
    title: `Air filter ${T}`,
    description: "Panel air filter, boxed.",
    condition: "new_aftermarket",
    price_amount: 120_000,
    price_currency: "KES",
    universal_fit: true,
    stock_on_hand: 5,
    status: "live",
    live_at: new Date(),
  });
  const buyer = await createVerifiedTestUser();
  userIds.push(buyer.userId);
  await db("users").where({ id: buyer.userId }).update({ full_name: "Achieng Otieno" });
  const c = await request(app).post("/me/checkouts").set(bearer(buyer.accessToken)).set(idem()).send({ lines: [{ product_id: productId, qty: 1 }] });
  await request(app).post(`/me/checkouts/${c.body.id}/pay`).set(bearer(buyer.accessToken)).set(idem()).send({ phone: "0712345678" });
  const pr = await db("payment_requests").where({ checkout_id: c.body.id }).first();
  await handleCallback({ reference: pr.provider_request_id, succeeded: true, receipt: `R${ulid().slice(-8)}`, amountShillings: Math.round(pr.amount_amount / 100) }, { ip: null, requestId: null });
  const order = await db("orders").where({ checkout_id: c.body.id }).first();
  const item = await db("order_items").where({ order_id: order.id }).first();
  return { shop: owner.accessToken, customer: buyer.accessToken, orderId: order.id as string, itemId: item.id as string, productId };
}

describe("reviews", () => {
  it("only after the order completes, once per item; averages count real reviews; Ops can remove one", async () => {
    const b = await boughtItem();
    const review = () => request(app).post(`/me/parts-orders/${b.orderId}/items/${b.itemId}/review`).set(bearer(b.customer)).send({ rating: 4, body: "Fits well" });
    const early = await review();
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe("not_reviewable");

    // No reviews yet: no rating at all, never a zero or a made-up count.
    expect((await request(app).get(`/parts/products/${b.productId}`)).body.rating).toBeNull();

    await request(app).post(`/merchant/parts-orders/${b.orderId}/handed-over`).set(bearer(b.shop));
    await request(app).post(`/me/parts-orders/${b.orderId}/confirm`).set(bearer(b.customer)).set(idem());
    expect((await review()).status).toBe(201);
    const again = await review();
    expect(again.body.error.code).toBe("already_reviewed");

    const page = await request(app).get(`/parts/products/${b.productId}`);
    expect(page.body.rating).toEqual({ average: 4, count: 1 });
    expect(page.body.shop.rating).toEqual({ average: 4, count: 1 });
    const list = await request(app).get(`/parts/products/${b.productId}/reviews`);
    expect(list.body.data[0]).toMatchObject({ rating: 4, body: "Fits well", reviewer: "Achieng" });

    const admin = await createTestAdmin("admin_reviewer", ["parts"]);
    adminIds.push(admin.adminId);
    const remove = await request(app).post(`/admin/parts/reviews/${list.body.data[0].id}/remove`).set(bearer(admin.token)).send({ note: "Abusive" });
    expect(remove.status).toBe(200);
    expect((await request(app).get(`/parts/products/${b.productId}`)).body.rating).toBeNull();
  });
});
