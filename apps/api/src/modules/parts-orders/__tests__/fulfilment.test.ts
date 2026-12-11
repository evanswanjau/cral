import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { ulid } from "ulid";
import { createApp } from "../../../app.js";
import { db } from "../../../db/client.js";
import { generateId } from "../../../lib/ids.js";
import { createTestAdmin, createVerifiedTestUser } from "../../../test/helpers.js";
import { handleCallback } from "../../payments/service.js";
import { payableOrders } from "../../payouts/service.js";
import { autoConfirmStoreOrders } from "../fulfilment.js";
import { executeRefund } from "../../../lib/refunds.js";

/**
 * Parts store orders after payment (Phase 5 PT8): sent and handed over,
 * confirmed (or after 72 h), per-item problems refunded by the shop or
 * settled by Ops, a whole unsent order cancelled after 3 days with its
 * stock back. Refunds are per item, once each; a partly refunded order
 * pays out what is left; a fully refunded one pays nothing.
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
  const refundIds = (await db("refunds").whereIn("checkout_id", checkoutIds).orWhereIn("order_id", orderIds).pluck("id")) as string[];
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
  await db("part_categories").insert({ id: top, name: `Lights ${T}`, slug: `lights-fu-${T}` });
  await db("part_categories").insert({ id: leaf, parent_id: top, name: `Bulbs ${T}`, slug: `bulbs-fu-${T}` });
});

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
const idem = () => ({ "Idempotency-Key": `ful-${ulid()}` });

async function shop() {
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
    delivery_in_county_amount: 20_000,
    delivery_in_county_currency: "KES",
  });
  return { token: owner.accessToken, merchantId, outletId };
}

async function product(s: { merchantId: string; outletId: string }, price: number) {
  const id = generateId("partsProduct");
  await db("parts_products").insert({
    id,
    merchant_id: s.merchantId,
    outlet_id: s.outletId,
    category_id: leaf,
    title: `Bulb ${T}`,
    description: "H4 bulb, boxed.",
    condition: "new_aftermarket",
    price_amount: price,
    price_currency: "KES",
    universal_fit: true,
    stock_on_hand: 10,
    status: "live",
    live_at: new Date(),
  });
  return id;
}

/** A paid two-item delivery order from one shop. */
async function paidOrder() {
  const s = await shop();
  const p1 = await product(s, 100_000);
  const p2 = await product(s, 50_000);
  const u = await createVerifiedTestUser();
  userIds.push(u.userId);
  await db("users").where({ id: u.userId }).update({ phone: `+2547${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}` });
  const c = await request(app)
    .post("/me/checkouts")
    .set(bearer(u.accessToken))
    .set(idem())
    .send({
      lines: [
        { product_id: p1, qty: 1 },
        { product_id: p2, qty: 1 },
      ],
      shops: [{ outlet_id: s.outletId, fulfilment: "delivery" }],
      delivery: { address: "Kilimani, Argwings Kodhek Road", county: "Nairobi" },
    });
  expect(c.status).toBe(201);
  await request(app).post(`/me/checkouts/${c.body.id}/pay`).set(bearer(u.accessToken)).set(idem()).send({ phone: "0712345678" });
  const pr = await db("payment_requests").where({ checkout_id: c.body.id }).first();
  await handleCallback({ reference: pr.provider_request_id, succeeded: true, receipt: `R${ulid().slice(-8)}`, amountShillings: Math.round(pr.amount_amount / 100) }, { ip: null, requestId: null });
  const order = await db("orders").where({ checkout_id: c.body.id }).first();
  const items = await db("order_items").where({ order_id: order.id }).orderBy("line_amount", "desc");
  return { s, customer: u.accessToken, orderId: order.id as string, items: items as { id: string; line_amount: number; product_id: string }[], p1 };
}

const handOver = async (o: Awaited<ReturnType<typeof paidOrder>>) => {
  expect((await request(app).post(`/merchant/parts-orders/${o.orderId}/sent`).set(bearer(o.s.token))).status).toBe(200);
  const r = await request(app).post(`/merchant/parts-orders/${o.orderId}/handed-over`).set(bearer(o.s.token));
  expect(r.body.status).toBe("ready");
};

describe("the happy path", () => {
  it("sent, handed over, confirmed by the customer: payable", async () => {
    const o = await paidOrder();
    await handOver(o);
    const view = await request(app).get(`/me/parts-orders/${o.orderId}`).set(bearer(o.customer));
    expect(view.body.auto_confirm_at).not.toBeNull();
    const done = await request(app).post(`/me/parts-orders/${o.orderId}/confirm`).set(bearer(o.customer)).set(idem());
    expect(done.body.status).toBe("completed");
    const payable = await payableOrders(db, o.s.merchantId);
    expect(payable.map((x) => x.id)).toContain(o.orderId);
  });

  it("confirms itself 72 h after hand-over", async () => {
    const o = await paidOrder();
    await handOver(o);
    await db("orders").where({ id: o.orderId }).update({ ready_at: new Date(Date.now() - 73 * 3600_000) });
    await autoConfirmStoreOrders();
    expect((await db("orders").where({ id: o.orderId }).first()).confirmed_by).toBe("auto");
  });
});

describe("problems", () => {
  it("the shop refunds one item; the rest completes and pays out less", async () => {
    const o = await paidOrder();
    await handOver(o);
    const [big, small] = o.items;
    const before = await db("orders").where({ id: o.orderId }).first();
    const rep = await request(app)
      .post(`/me/parts-orders/${o.orderId}/problem`)
      .set(bearer(o.customer))
      .send({ items: [{ item_id: small!.id, reason: "damaged" }], note: "Glass cracked" });
    expect(rep.body.status).toBe("problem");
    const shopView = await request(app).get(`/merchant/parts-orders/${o.orderId}`).set(bearer(o.s.token));
    expect(shopView.body.seller_answer_by).not.toBeNull();
    const refunded = await request(app).post(`/merchant/parts-orders/${o.orderId}/refund-items`).set(bearer(o.s.token)).set(idem()).send({ item_ids: [small!.id] });
    expect(refunded.status).toBe(200);
    expect(refunded.body.status).toBe("completed");
    const after = await db("orders").where({ id: o.orderId }).first();
    expect(after.gross_amount).toBe(before.gross_amount - small!.line_amount);
    expect(after.merchant_net_amount).toBeLessThan(before.merchant_net_amount);
    const refunds = await db("refunds").where({ order_id: o.orderId });
    expect(refunds).toHaveLength(1);
    expect(refunds[0]).toMatchObject({ reason: "item_refunded", scope_key: small!.id, amount_amount: small!.line_amount });
    expect(big).toBeDefined();
  });

  it("not received goes to Ops, who refunds everything including delivery; nothing is payable", async () => {
    const o = await paidOrder();
    await handOver(o);
    await request(app)
      .post(`/me/parts-orders/${o.orderId}/problem`)
      .set(bearer(o.customer))
      .send({ items: [{ item_id: o.items[0]!.id, reason: "not_received" }], note: "Nothing came" });
    const items = await db("order_items").where({ order_id: o.orderId });
    expect(items.every((i: { status: string; problem_reason: string }) => i.status === "problem" && i.problem_reason === "not_received")).toBe(true);
    const dispute = await request(app).post(`/merchant/parts-orders/${o.orderId}/dispute`).set(bearer(o.s.token)).send({ note: "Rider delivered it at 3pm" });
    expect(dispute.body.seller_disputed).toBe(true);

    const admin = await createTestAdmin("admin_support");
    adminIds.push(admin.adminId);
    const queue = await request(app).get("/admin/parts-orders?status=problem").set(bearer(admin.token));
    const row = queue.body.data.find((x: { id: string }) => x.id === o.orderId);
    expect(row.commission.amount).toBeGreaterThan(0);
    const resolved = await request(app)
      .post(`/admin/parts-orders/${o.orderId}/resolve`)
      .set(bearer(admin.token))
      .set(idem())
      .send({ refund_item_ids: o.items.map((i) => i.id), note: "No proof of delivery." });
    expect(resolved.body.status).toBe("refunded");
    const refunds = await db("refunds").where({ order_id: o.orderId });
    const total = refunds.reduce((n: number, r: { amount_amount: number }) => n + r.amount_amount, 0);
    expect(total).toBe(o.items.reduce((n, i) => n + i.line_amount, 0) + 20_000);
    expect((await payableOrders(db, o.s.merchantId)).map((x) => x.id)).not.toContain(o.orderId);
  });
});

describe("an order never sent", () => {
  it("can be cancelled 3 days after payment: refunded in full, stock back", async () => {
    const o = await paidOrder();
    const early = await request(app).post(`/me/parts-orders/${o.orderId}/cancel`).set(bearer(o.customer)).set(idem());
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe("too_soon_to_cancel");
    const stockBefore = (await db("parts_products").where({ id: o.p1 }).first()).stock_on_hand;
    await db("orders").where({ id: o.orderId }).update({ paid_at: new Date(Date.now() - 4 * 24 * 3600_000) });
    const res = await request(app).post(`/me/parts-orders/${o.orderId}/cancel`).set(bearer(o.customer)).set(idem());
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("refunded");
    const order = await db("orders").where({ id: o.orderId }).first();
    const refund = await db("refunds").where({ order_id: o.orderId }).first();
    expect(refund).toMatchObject({ reason: "order_not_sent", amount_amount: order.gross_amount });
    expect((await db("parts_products").where({ id: o.p1 }).first()).stock_on_hand).toBe(stockBefore + 1);
  });
});

/** A customer's checkout of one part from each shop, delivered by each. */
async function checkoutFrom(shops: Array<{ outletId: string; productId: string }>) {
  const u = await createVerifiedTestUser();
  userIds.push(u.userId);
  await db("users").where({ id: u.userId }).update({ phone: `+2547${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}` });
  const c = await request(app)
    .post("/me/checkouts")
    .set(bearer(u.accessToken))
    .set(idem())
    .send({
      lines: shops.map((s) => ({ product_id: s.productId, qty: 1 })),
      shops: shops.map((s) => ({ outlet_id: s.outletId, fulfilment: "delivery" })),
      delivery: { address: "Kilimani, Argwings Kodhek Road", county: "Nairobi" },
    });
  expect(c.status).toBe(201);
  return { token: u.accessToken, checkoutId: c.body.id as string };
}

async function prompt(token: string, checkoutId: string) {
  const res: request.Response = await request(app).post(`/me/checkouts/${checkoutId}/pay`).set(bearer(token)).set(idem()).send({ phone: "0712345678" });
  expect(res.status).toBe(200);
  return db("payment_requests").where({ id: res.body.payment_request_id }).first();
}

async function land(p: { provider_request_id: string; amount_amount: number }) {
  await handleCallback({ reference: p.provider_request_id, succeeded: true, receipt: `R${ulid().slice(-8)}`, amountShillings: Math.round(p.amount_amount / 100) }, { ip: null, requestId: null });
}

/** Hands one order over, reports everything on it, and the shop refunds the lot. */
async function refundWholeOrder(order: { id: string }, shopToken: string, token: string) {
  const items = (await db("order_items").where({ order_id: order.id })) as { id: string }[];
  const sent: request.Response = await request(app).post(`/merchant/parts-orders/${order.id}/sent`).set(bearer(shopToken));
  expect(sent.status).toBe(200);
  const handed: request.Response = await request(app).post(`/merchant/parts-orders/${order.id}/handed-over`).set(bearer(shopToken));
  expect(handed.body.status).toBe("ready");
  const problem: request.Response = await request(app)
    .post(`/me/parts-orders/${order.id}/problem`)
    .set(bearer(token))
    .send({ items: items.map((i) => ({ item_id: i.id, reason: "damaged" })), note: "Glass cracked" });
  expect(problem.body.status).toBe("problem");
  const done: request.Response = await request(app)
    .post(`/merchant/parts-orders/${order.id}/refund-items`)
    .set(bearer(shopToken))
    .set(idem())
    .send({ item_ids: items.map((i) => i.id) });
  expect(done.body.status).toBe("refunded");
}

describe("refunds never pass the payment", () => {
  it("every partial across two shops' orders goes back in full, and no more", async () => {
    const a = await shop();
    const b = await shop();
    const { token, checkoutId } = await checkoutFrom([
      { outletId: a.outletId, productId: await product(a, 100_000) },
      { outletId: b.outletId, productId: await product(b, 50_000) },
    ]);
    const paid = await prompt(token, checkoutId);
    await land(paid);
    for (const s of [a, b]) {
      const order = await db("orders").where({ checkout_id: checkoutId, outlet_id: s.outletId }).first();
      await refundWholeOrder(order, s.token, token);
    }
    const refunds = await db("refunds").where({ payment_request_id: paid.id }).orderBy("amount_amount");
    expect(refunds.map((r) => [r.reason, r.amount_amount, r.status])).toEqual([
      ["fee_refunded", 20_000, "success"],
      ["fee_refunded", 20_000, "success"],
      ["item_refunded", 50_000, "success"],
      ["item_refunded", 100_000, "success"],
    ]);
    expect(paid.amount_amount).toBe(190_000);
    const orderIds = (await db("orders").where({ checkout_id: checkoutId }).pluck("id")) as string[];
    expect(await db("audit_log").whereIn("entity_id", orderIds).where({ action: "refund.limited" })).toHaveLength(0);
  });

  it("refunds items against the payment that bought them, not a duplicate already sent back", async () => {
    const s = await shop();
    const { token, checkoutId } = await checkoutFrom([{ outletId: s.outletId, productId: await product(s, 100_000) }]);
    const first = await prompt(token, checkoutId);
    await db("payment_requests").where({ id: first.id }).update({ expires_at: new Date(Date.now() - 1000) });
    const second = await prompt(token, checkoutId);
    expect(second.id).not.toBe(first.id);
    await land(second); // pays the checkout
    await land(first); // the older prompt lands late and goes back
    const order = await db("orders").where({ checkout_id: checkoutId }).first();
    await refundWholeOrder(order, s.token, token);

    const late = await db("refunds").where({ payment_request_id: first.id });
    expect(late.map((r) => [r.reason, r.amount_amount])).toEqual([["checkout_duplicate", first.amount_amount]]);
    const real = await db("refunds").where({ payment_request_id: second.id }).orderBy("amount_amount");
    expect(real.map((r) => [r.reason, r.amount_amount, r.status])).toEqual([
      ["fee_refunded", 20_000, "success"],
      ["item_refunded", 100_000, "success"],
    ]);
  });

  it("blocks the send that would pass the payment, and says why", async () => {
    const s = await shop();
    const { token, checkoutId } = await checkoutFrom([{ outletId: s.outletId, productId: await product(s, 100_000) }]);
    const paid = await prompt(token, checkoutId);
    await land(paid);
    const order = await db("orders").where({ checkout_id: checkoutId }).first();
    const row = (id: string, scope: string) => ({
      id,
      order_id: order.id,
      payment_request_id: paid.id,
      amount_amount: 100_000,
      amount_currency: "KES",
      phone: paid.phone,
      reason: "item_refunded",
      scope_key: scope,
      status: "pending",
      provider: "console",
    });
    const [one, two] = [generateId("refund"), generateId("refund")];
    await db("refunds").insert([row(one, "test:one"), row(two, "test:two")]);
    await executeRefund(one, order.ref);
    await executeRefund(two, order.ref);
    expect((await db("refunds").where({ id: one }).first()).status).toBe("success");
    const blocked = await db("refunds").where({ id: two }).first();
    expect(blocked.status).toBe("failed");
    expect(blocked.failure_reason).toMatch(/^Not sent: it would pass what the payment took/);
    expect(await db("disbursements").where({ refund_id: two })).toHaveLength(0);
  });
});
