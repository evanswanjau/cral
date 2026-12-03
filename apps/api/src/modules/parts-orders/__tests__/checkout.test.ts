import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { ulid } from "ulid";
import { createApp } from "../../../app.js";
import { db } from "../../../db/client.js";
import { generateId } from "../../../lib/ids.js";
import { createVerifiedTestUser } from "../../../test/helpers.js";
import { handleCallback } from "../../payments/service.js";
import { expireCheckouts } from "../checkout.js";

/**
 * Parts checkout (Phase 5 PT7): a cart from two shops is priced on the
 * server (delivery or pickup per shop), holds its stock, is paid with one
 * STK push through the shared `applySettlement`, and splits into one part
 * order per shop with order items. Stock is held, sold or given back;
 * money that can't be applied is refunded, never kept; a shop never sees
 * the commission; the M-Pesa limit holds.
 */

const app = createApp();
const userIds: string[] = [];
const merchantIds: string[] = [];
const outletIds: string[] = [];
const categoryIds: string[] = [];
const T = ulid().slice(-6).toLowerCase();
let leaf = "";

afterAll(async () => {
  const checkoutIds = (await db("checkouts").whereIn("user_id", userIds).pluck("id")) as string[];
  const orderIds = (await db("orders").whereIn("user_id", userIds).pluck("id")) as string[];
  const refundIds = (await db("refunds").whereIn("checkout_id", checkoutIds).pluck("id")) as string[];
  if (refundIds.length) {
    await db("disbursements").whereIn("refund_id", refundIds).delete();
    await db("refunds").whereIn("id", refundIds).delete();
  }
  if (orderIds.length) {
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
  await db("part_categories").insert({ id: top, name: `Brakes ${T}`, slug: `brakes-co-${T}` });
  await db("part_categories").insert({ id: leaf, parent_id: top, name: `Pads ${T}`, slug: `pads-co-${T}` });
});

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
const idem = () => ({ "Idempotency-Key": `chk-${ulid()}` });

async function shop(county = "Nairobi", fees: { in?: number | null; out?: number | null } = { in: 30_000, out: 80_000 }) {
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
    county,
    opening_hours: "Mon to Sat",
    service_types: [],
    status: "live",
    delivery_in_county_amount: fees.in ?? null,
    delivery_in_county_currency: fees.in === null ? null : "KES",
    delivery_elsewhere_amount: fees.out ?? null,
    delivery_elsewhere_currency: fees.out === null ? null : "KES",
  });
  return { token: owner.accessToken, merchantId, outletId };
}

async function product(s: { merchantId: string; outletId: string }, price: number, stock: number) {
  const id = generateId("partsProduct");
  await db("parts_products").insert({
    id,
    merchant_id: s.merchantId,
    outlet_id: s.outletId,
    category_id: leaf,
    title: `Pads ${T}`,
    description: "Front pads, boxed.",
    condition: "new_aftermarket",
    price_amount: price,
    price_currency: "KES",
    universal_fit: true,
    stock_on_hand: stock,
    status: "live",
    live_at: new Date(),
  });
  return id;
}

async function buyer() {
  const u = await createVerifiedTestUser();
  userIds.push(u.userId);
  // A phone a delivering shop can call (shown only on open delivery orders).
  await db("users").where({ id: u.userId }).update({ phone: `+2547${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`, full_name: "Wanjiru Test" });
  return u.accessToken;
}

async function settle(checkoutId: string, opts: { amountShillings?: number } = {}) {
  const pr = await db("payment_requests").where({ checkout_id: checkoutId }).orderBy("created_at", "desc").first();
  await handleCallback(
    { reference: pr.provider_request_id, succeeded: true, receipt: `R${ulid().slice(-8)}`, amountShillings: opts.amountShillings ?? Math.round(pr.amount_amount / 100) },
    { ip: null, requestId: null },
  );
  return pr;
}

const stockOf = async (id: string) => (await db("parts_products").where({ id }).first("stock_on_hand", "stock_reserved")) as { stock_on_hand: number; stock_reserved: number };

describe("a two-shop checkout", () => {
  it("prices delivery and pickup per shop, holds stock, pays once and splits into two orders", async () => {
    const a = await shop("Nairobi");
    const b = await shop("Kiambu");
    const pa = await product(a, 250_000, 5);
    const pb = await product(b, 120_000, 3);
    const token = await buyer();
    const body = {
      lines: [
        { product_id: pa, qty: 2 },
        { product_id: pb, qty: 1 },
      ],
      shops: [
        { outlet_id: a.outletId, fulfilment: "delivery" },
        { outlet_id: b.outletId, fulfilment: "pickup" },
      ],
      delivery: { address: "Kilimani, Argwings Kodhek Road, gate 4", county: "Nairobi" },
    };

    const preview = await request(app).post("/me/checkouts/preview").set(bearer(token)).send(body);
    expect(preview.status).toBe(200);
    expect(preview.body.problems).toEqual([]);
    // 2 x 2,500 + 1 x 1,200 items, KES 300 delivery in county for shop A, pickup free.
    expect(preview.body.items_total.amount).toBe(620_000);
    expect(preview.body.delivery_total.amount).toBe(30_000);
    expect(preview.body.total.amount).toBe(650_000);

    const created = await request(app).post("/me/checkouts").set(bearer(token)).set(idem()).send(body);
    expect(created.status).toBe(201);
    expect(created.body.status).toBe("awaiting_payment");
    expect(await stockOf(pa)).toEqual({ stock_on_hand: 5, stock_reserved: 2 });

    const pay = await request(app).post(`/me/checkouts/${created.body.id}/pay`).set(bearer(token)).set(idem()).send({ phone: "0712345678" });
    expect(pay.status).toBe(200);
    const pr = await settle(created.body.id);
    expect(pr.amount_amount).toBe(650_000);

    const done = await request(app).get(`/me/checkouts/${created.body.id}`).set(bearer(token));
    expect(done.body.status).toBe("paid");
    expect(done.body.orders).toHaveLength(2);
    expect(await stockOf(pa)).toEqual({ stock_on_hand: 3, stock_reserved: 0 });
    expect(await stockOf(pb)).toEqual({ stock_on_hand: 2, stock_reserved: 0 });

    const orders = await db("orders").where({ checkout_id: created.body.id });
    const oa = orders.find((o: { outlet_id: string }) => o.outlet_id === a.outletId);
    const ob = orders.find((o: { outlet_id: string }) => o.outlet_id === b.outletId);
    expect(oa).toMatchObject({ status: "paid", kind: "part", fulfilment: "delivery", delivery_fee_amount: 30_000, gross_amount: 530_000 });
    expect(ob).toMatchObject({ fulfilment: "pickup", delivery_fee_amount: 0, gross_amount: 120_000 });
    // The seller keeps the whole delivery fee: commission is on the items only.
    expect(oa.merchant_net_amount - oa.gross_amount + oa.commission_amount).toBe(0);
    expect(oa.commission_amount).toBeLessThan(500_000);
    expect(oa.ref).toMatch(/^P-\d{6}-\d{3}$/);

    // The shop sees what it keeps, the customer's phone on a delivery, never the commission.
    const mine = await request(app).get(`/merchant/parts-orders/${oa.id}`).set(bearer(a.token));
    expect(mine.status).toBe(200);
    expect(mine.body.take_home.amount).toBe(oa.merchant_net_amount);
    expect(mine.body.customer.phone).not.toBeNull();
    expect(JSON.stringify(mine.body)).not.toMatch(/commission/i);
    const pickup = await request(app).get(`/merchant/parts-orders/${ob.id}`).set(bearer(b.token));
    expect(pickup.body.customer.phone).toBeNull();
    // Another shop can't read it.
    expect((await request(app).get(`/merchant/parts-orders/${oa.id}`).set(bearer(b.token))).status).toBe(404);

    // The customer's view has the shop's address for pickup.
    const theirs = await request(app).get(`/me/parts-orders/${ob.id}`).set(bearer(token));
    expect(theirs.body.shop.address).toBe("Kirinyaga Road");
    expect(theirs.body.items).toHaveLength(1);

    // The garage engine's lists don't see store orders.
    const garageList = await request(app).get("/me/garage-orders?kind=part").set(bearer(token));
    expect(garageList.body.data ?? []).toHaveLength(0);
  });
});

describe("refusals", () => {
  it("refuses a shop that doesn't deliver there, more than in stock, and a total over the M-Pesa limit", async () => {
    const s = await shop("Nairobi", { in: 30_000, out: null });
    const p = await product(s, 100_000, 2);
    const big = await product(s, 30_000_000, 5);
    const token = await buyer();
    const far = await request(app)
      .post("/me/checkouts")
      .set(bearer(token))
      .set(idem())
      .send({ lines: [{ product_id: p, qty: 1 }], shops: [{ outlet_id: s.outletId, fulfilment: "delivery" }], delivery: { address: "Nyali, Links Road", county: "Mombasa" } });
    expect(far.status).toBe(422);
    expect(far.body.error.code).toBe("delivery_unavailable");
    const tooMany = await request(app).post("/me/checkouts").set(bearer(token)).set(idem()).send({ lines: [{ product_id: p, qty: 3 }] });
    expect(tooMany.status).toBe(409);
    expect(tooMany.body.error.code).toBe("not_enough_stock");
    const over = await request(app).post("/me/checkouts").set(bearer(token)).set(idem()).send({ lines: [{ product_id: big, qty: 1 }] });
    expect(over.status).toBe(422);
    expect(over.body.error.code).toBe("checkout_over_mpesa_limit");
    expect(await stockOf(p)).toEqual({ stock_on_hand: 2, stock_reserved: 0 });
  });

  it("shows a sample shop's product tagged and never sells it", async () => {
    const s = await shop();
    await db("merchants").where({ id: s.merchantId }).update({ is_sample: true });
    const p = await product(s, 100_000, 5);
    const token = await buyer();

    const page = await request(app).get(`/parts/products/${p}`);
    expect(page.status).toBe(200);
    expect(page.body.sample).toBe(true);

    const preview = await request(app).post("/me/checkouts/preview").set(bearer(token)).send({ lines: [{ product_id: p, qty: 1 }] });
    expect(preview.status).toBe(200);
    expect(preview.body.problems).toContainEqual({ code: "sample_listing", product_id: p });

    const create = await request(app).post("/me/checkouts").set(bearer(token)).set(idem()).send({ lines: [{ product_id: p, qty: 1 }] });
    expect(create.status).toBe(409);
    expect(create.body.error.code).toBe("sample_listing");
    expect(await stockOf(p)).toEqual({ stock_on_hand: 5, stock_reserved: 0 });
  });
});

describe("holds and late money", () => {
  it("one open checkout per customer: a new one gives the old one's stock back", async () => {
    const s = await shop();
    const p = await product(s, 100_000, 3);
    const token = await buyer();
    const first = await request(app).post("/me/checkouts").set(bearer(token)).set(idem()).send({ lines: [{ product_id: p, qty: 2 }] });
    expect(await stockOf(p)).toEqual({ stock_on_hand: 3, stock_reserved: 2 });
    const second = await request(app).post("/me/checkouts").set(bearer(token)).set(idem()).send({ lines: [{ product_id: p, qty: 1 }] });
    expect(second.status).toBe(201);
    expect(await stockOf(p)).toEqual({ stock_on_hand: 3, stock_reserved: 1 });
    expect((await request(app).get(`/me/checkouts/${first.body.id}`).set(bearer(token))).body.status).toBe("cancelled");
  });

  it("an expired hold gives stock back; money after it is held again if it can be", async () => {
    const s = await shop();
    const p = await product(s, 100_000, 2);
    const token = await buyer();
    const c = await request(app).post("/me/checkouts").set(bearer(token)).set(idem()).send({ lines: [{ product_id: p, qty: 1 }] });
    await request(app).post(`/me/checkouts/${c.body.id}/pay`).set(bearer(token)).set(idem()).send({ phone: "0712345678" });
    // The prompt is still open: the sweep waits.
    await db("checkouts").where({ id: c.body.id }).update({ reserved_until: new Date(Date.now() - 60_000) });
    await expireCheckouts();
    expect((await db("checkouts").where({ id: c.body.id }).first("status")).status).toBe("awaiting_payment");
    // The prompt runs out too: the hold is released.
    await db("payment_requests").where({ checkout_id: c.body.id }).update({ expires_at: new Date(Date.now() - 1000) });
    await expireCheckouts();
    expect((await db("checkouts").where({ id: c.body.id }).first("status")).status).toBe("expired");
    expect(await stockOf(p)).toEqual({ stock_on_hand: 2, stock_reserved: 0 });
    // The customer paid anyway, late: there is still stock, so the order is placed.
    await settle(c.body.id);
    expect((await db("checkouts").where({ id: c.body.id }).first("status")).status).toBe("paid");
    expect(await db("orders").where({ checkout_id: c.body.id })).toHaveLength(1);
    expect(await stockOf(p)).toEqual({ stock_on_hand: 1, stock_reserved: 0 });
  });

  it("money after the hold, with the stock gone, is refunded in full", async () => {
    const s = await shop();
    const p = await product(s, 100_000, 1);
    const token = await buyer();
    const c = await request(app).post("/me/checkouts").set(bearer(token)).set(idem()).send({ lines: [{ product_id: p, qty: 1 }] });
    await request(app).post(`/me/checkouts/${c.body.id}/pay`).set(bearer(token)).set(idem()).send({ phone: "0712345678" });
    await request(app).post(`/me/checkouts/${c.body.id}/cancel`).set(bearer(token)).set(idem()).send({});
    // Someone else buys the last one.
    await db("parts_products").where({ id: p }).update({ stock_on_hand: 0 });
    const pr = await settle(c.body.id);
    const refund = await db("refunds").where({ checkout_id: c.body.id }).first();
    expect(refund).toMatchObject({ reason: "checkout_closed", amount_amount: pr.amount_amount, payment_request_id: pr.id });
    expect(await db("orders").where({ checkout_id: c.body.id })).toHaveLength(0);
  });

  it("a payment for the wrong amount changes nothing", async () => {
    const s = await shop();
    const p = await product(s, 100_000, 2);
    const token = await buyer();
    const c = await request(app).post("/me/checkouts").set(bearer(token)).set(idem()).send({ lines: [{ product_id: p, qty: 1 }] });
    await request(app).post(`/me/checkouts/${c.body.id}/pay`).set(bearer(token)).set(idem()).send({ phone: "0712345678" });
    await settle(c.body.id, { amountShillings: 10 });
    expect((await db("checkouts").where({ id: c.body.id }).first("status")).status).toBe("awaiting_payment");
    expect(await db("orders").where({ checkout_id: c.body.id })).toHaveLength(0);
  });
});
