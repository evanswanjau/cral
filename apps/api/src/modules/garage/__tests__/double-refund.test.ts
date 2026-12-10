import { afterAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { ulid } from "ulid";
import { createApp } from "../../../app.js";
import { db } from "../../../db/client.js";
import { generateId } from "../../../lib/ids.js";
import { createTestAdmin, createVerifiedTestUser } from "../../../test/helpers.js";
import { handleCallback } from "../../payments/service.js";

/**
 * A payment is never refunded more than it took, whatever the reasons
 * (owner, 2026-12-10). A garage payment refunded at settlement
 * (`order_duplicate` / `order_closed`) stays `success`, so Ops refunding a
 * problem used to send it back again as `order_refunded`.
 */

const app = createApp();
const userIds: string[] = [];
const adminIds: string[] = [];

afterAll(async () => {
  const orderIds = (await db("orders").whereIn("user_id", userIds).pluck("id")) as string[];
  if (orderIds.length) {
    const refundIds = (await db("refunds").whereIn("order_id", orderIds).pluck("id")) as string[];
    if (refundIds.length) {
      await db("disbursements").whereIn("refund_id", refundIds).delete();
      await db("refunds").whereIn("id", refundIds).delete();
    }
    await db("payment_requests").whereIn("order_id", orderIds).delete();
    await db("quotes").whereIn("order_id", orderIds).where({ kind: "extra" }).delete();
    await db("quotes").whereIn("order_id", orderIds).update({ order_id: null });
    await db("orders").whereIn("id", orderIds).delete();
  }
  if (userIds.length) {
    await db("quote_requests").whereIn("user_id", userIds).delete();
    await db("users").whereIn("id", userIds).delete();
  }
  if (adminIds.length) {
    await db("admin_sessions").whereIn("admin_user_id", adminIds).delete();
    await db("admin_users").whereIn("id", adminIds).delete();
  }
  await db.destroy();
});

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
const idem = () => ({ "Idempotency-Key": ulid() });

const TEST_ADDRESS = "Workshop Road (double refund)";
const SPARE = ["Kwale", "Kilifi", "Bomet", "Siaya", "Embu", "Vihiga"];
let COUNTY = SPARE[0]!;
let next = 0;
beforeEach(async () => {
  COUNTY = SPARE[next++ % SPARE.length]!;
  await db("outlets").where({ county: COUNTY, address: TEST_ADDRESS }).update({ status: "paused" });
});

async function user() {
  const u = await createVerifiedTestUser();
  userIds.push(u.userId);
  return u;
}

async function garage() {
  const owner = await user();
  const merchantId = generateId("merchant");
  await db("merchants").insert({
    id: merchantId,
    user_id: owner.userId,
    owner_type: "individual",
    first_name: "Garage",
    surname: `Owner ${ulid().slice(-4)}`,
    payout_method: "mpesa",
    payout_same: true,
    onboarding_step: 5,
    onboarding_max_step: 5,
    onboarding_screen: "done",
    onboarding_submitted: true,
    garage_only: true,
    approved_at: new Date(),
  });
  const outletId = generateId("outlet");
  await db("outlets").insert({
    id: outletId,
    merchant_id: merchantId,
    kind: "garage",
    name: `Garage ${ulid().slice(-5)}`,
    address: TEST_ADDRESS,
    county: COUNTY,
    opening_hours: "Mon to Sat, 8am to 6pm",
    service_types: ["service"],
    status: "live",
    decided_at: new Date(),
  });
  return { token: owner.accessToken, merchantId, outletId };
}

/** An accepted quote: order awaiting payment of KES 6,000 (600000 cents). */
async function acceptedOrder() {
  const g = await garage();
  const c = await user();
  const car = await request(app).post("/me/cars").set(bearer(c.accessToken)).send({ make: "Mazda", model: "Demio", year: 2015, plate: `KD${ulid().slice(-5)}` });
  expect(car.status).toBe(201);
  const req = await request(app)
    .post("/me/garage-requests")
    .set(bearer(c.accessToken))
    .send({ car_id: car.body.id, service_type: "service", description: "Brakes squeal and the pedal feels soft.", county: COUNTY });
  expect(req.status).toBe(201);
  const requestId = req.body.id as string;
  const quote = await request(app)
    .post(`/merchant/garage-requests/${requestId}/quote`)
    .set(bearer(g.token))
    .send({ lines: [{ kind: "labour", description: "Brakes", amount: 600000 }], days_needed: 1 });
  expect(quote.status).toBe(200);
  const quotes = (await request(app).get(`/me/garage-requests/${requestId}`).set(bearer(c.accessToken))).body.quotes as Array<{ id: string }>;
  const acc = await request(app).post(`/me/garage-requests/${requestId}/quotes/${quotes[0]!.id}/accept`).set(bearer(c.accessToken)).set(idem());
  expect(acc.status).toBe(201);
  return { g, c, orderId: acc.body.id as string };
}

async function pay(token: string, orderId: string) {
  const res = await request(app).post(`/me/garage-orders/${orderId}/pay`).set(bearer(token)).set(idem()).send({ phone: "0712345678" });
  expect(res.status).toBe(202);
  return db("payment_requests").where({ id: res.body.payment_request_id }).first();
}

async function succeed(p: { provider_request_id: string; amount_amount: number }) {
  await handleCallback(
    { reference: p.provider_request_id, succeeded: true, receipt: `R${ulid().slice(-8)}`, amountShillings: Math.round(p.amount_amount / 100) },
    { ip: null, requestId: null },
  );
}

async function opsRefund(orderId: string) {
  const support = await createTestAdmin("admin_support");
  adminIds.push(support.adminId);
  const res = await request(app)
    .post(`/admin/garage-orders/${orderId}/resolve`)
    .set(bearer(support.token))
    .set(idem())
    .send({ outcome: "refund", note: "Upheld the customer's problem; refunded." });
  expect(res.status).toBe(200);
  expect(res.body.status).toBe("refunded");
}

/** Per payment: paid cents vs the sum of its non-failed refunds. */
async function ledger(orderId: string) {
  const payments = await db("payment_requests").where({ order_id: orderId, status: "success" }).orderBy("created_at", "asc");
  const refunds = await db("refunds").where({ order_id: orderId }).whereNot({ status: "failed" });
  return payments.map((p) => {
    const mine = refunds.filter((r) => r.payment_request_id === p.id);
    return {
      payment_request_id: p.id as string,
      paid: p.amount_amount as number,
      refunded: mine.reduce((s, r) => s + (r.amount_amount as number), 0),
      reasons: mine.map((r) => r.reason as string).sort(),
    };
  });
}

/** Every payment on the order: nothing over what was paid. */
async function expectNoOverRefund(orderId: string) {
  const rows = await ledger(orderId);
  for (const r of rows) expect(r.refunded, `payment ${r.payment_request_id} reasons=${r.reasons.join(",")}`).toBeLessThanOrEqual(r.paid);
  return rows;
}

async function start(o: { orderId: string; g: { token: string } }) {
  const res: request.Response = await request(app).post(`/merchant/garage-orders/${o.orderId}/start`).set(bearer(o.g.token));
  expect(res.status).toBe(200);
}

async function raise(o: { orderId: string; c: { accessToken: string } }) {
  const res = await request(app).post(`/me/garage-orders/${o.orderId}/problem`).set(bearer(o.c.accessToken)).send({ note: "The brakes still squeal on the first stop." });
  expect(res.body.status).toBe("problem");
}

/** Two prompts, both answered: the second to land is refunded as a duplicate. */
async function duplicatePaid() {
  const o = await acceptedOrder();
  const first = await pay(o.c.accessToken, o.orderId);
  await db("payment_requests").where({ id: first.id }).update({ expires_at: new Date(Date.now() - 1000) });
  const second = await pay(o.c.accessToken, o.orderId);
  expect(second.id).not.toBe(first.id);
  await succeed(second);
  await succeed(first);
  const dup = await db("refunds").where({ order_id: o.orderId });
  expect(dup).toHaveLength(1);
  expect(dup[0]).toMatchObject({ reason: "order_duplicate", payment_request_id: first.id });
  expect((await db("payment_requests").where({ id: first.id }).first()).status).toBe("success");
  return { ...o, realId: second.id as string, dupId: first.id as string, dupRefundId: dup[0].id as string };
}

/** Paid and started, with an accepted KES 3,000 extra whose prompt is open. */
async function extraPrompted() {
  const o = await acceptedOrder();
  const original = await pay(o.c.accessToken, o.orderId);
  await succeed(original);
  await start(o);
  const extra = await request(app)
    .post(`/merchant/garage-orders/${o.orderId}/extras`)
    .set(bearer(o.g.token))
    .send({ lines: [{ kind: "part", description: "Brake disc", amount: 300000 }], days_needed: 1 });
  expect(extra.status).toBe(201);
  const extraId = extra.body.quotes.find((q: { kind: string }) => q.kind === "extra").id as string;
  expect((await request(app).post(`/me/garage-orders/${o.orderId}/extras/${extraId}/accept`).set(bearer(o.c.accessToken)).set(idem())).status).toBe(200);
  const extraPay = await pay(o.c.accessToken, o.orderId);
  expect(extraPay.quote_id).toBe(extraId);
  return { ...o, extraId, extraPay, originalId: original.id as string };
}

async function resolveAudit(orderId: string) {
  const row = await db("audit_log").where({ entity_id: orderId, action: "order.problem_refunded" }).first();
  return row.after as { refund_ids: string[]; skipped_payments: Array<{ payment_request_id: string; why: string }> };
}

const refundsOf = (paymentId: string) => db("refunds").where({ payment_request_id: paymentId }).orderBy("created_at", "asc");

describe("Ops refunding a garage problem", () => {
  it("route 1: leaves a duplicate payment that already went back alone", async () => {
    const o = await duplicatePaid();
    await start(o);
    await raise(o);
    await opsRefund(o.orderId);
    await expectNoOverRefund(o.orderId);
    expect((await refundsOf(o.dupId)).map((r) => r.reason)).toEqual(["order_duplicate"]);
    expect((await refundsOf(o.realId)).map((r) => [r.reason, r.amount_amount, r.status])).toEqual([["order_refunded", 600000, "success"]]);
    expect((await resolveAudit(o.orderId)).skipped_payments).toEqual([{ payment_request_id: o.dupId, why: "already_refunded" }]);
  });

  it("route 2: leaves extra-work money that landed after ready alone", async () => {
    const o = await extraPrompted();
    await db("payment_requests").where({ id: o.extraPay.id }).update({ expires_at: new Date(Date.now() - 1000) });
    expect((await request(app).post(`/merchant/garage-orders/${o.orderId}/extras/${o.extraId}/withdraw`).set(bearer(o.g.token))).status).toBe(200);
    expect((await request(app).post(`/merchant/garage-orders/${o.orderId}/ready`).set(bearer(o.g.token))).body.status).toBe("ready");
    await succeed(o.extraPay);
    await raise(o);
    await opsRefund(o.orderId);
    await expectNoOverRefund(o.orderId);
    expect((await refundsOf(o.extraPay.id)).map((r) => r.reason)).toEqual(["order_closed"]);
    expect((await refundsOf(o.originalId)).map((r) => r.reason)).toEqual(["order_refunded"]);
  });

  it("route 3: leaves extra-work money that landed while the problem was open alone", async () => {
    const o = await extraPrompted();
    await raise(o); // the prompt is still open on the customer's phone
    await succeed(o.extraPay);
    await opsRefund(o.orderId);
    await expectNoOverRefund(o.orderId);
    expect((await refundsOf(o.extraPay.id)).map((r) => r.reason)).toEqual(["order_closed"]);
    expect((await refundsOf(o.originalId)).map((r) => r.reason)).toEqual(["order_refunded"]);
    expect((await resolveAudit(o.orderId)).skipped_payments).toEqual([{ payment_request_id: o.extraPay.id, why: "already_refunded" }]);
  });

  it("route 3: extra-work money landing after Ops refunded goes back once", async () => {
    const o = await extraPrompted();
    await raise(o);
    await opsRefund(o.orderId);
    await succeed(o.extraPay);
    const rows = await expectNoOverRefund(o.orderId);
    expect(rows.map((r) => [r.paid, r.refunded])).toEqual([
      [600000, 600000],
      [300000, 300000],
    ]);
  });

  it("route 3: released instead, the late extra goes back once and the garage's figure doesn't move", async () => {
    const o = await extraPrompted();
    const before = await db("orders").where({ id: o.orderId }).first();
    await raise(o);
    await succeed(o.extraPay);
    const support = await createTestAdmin("admin_support");
    adminIds.push(support.adminId);
    const res = await request(app).post(`/admin/garage-orders/${o.orderId}/resolve`).set(bearer(support.token)).set(idem()).send({ outcome: "release", note: "Checked with the customer." });
    expect(res.body.status).toBe("completed");
    const after = await db("orders").where({ id: o.orderId }).first();
    expect(after).toMatchObject({ gross_amount: before.gross_amount, commission_amount: before.commission_amount, merchant_net_amount: before.merchant_net_amount });
    expect((await ledger(o.orderId)).map((r) => [r.paid, r.refunded])).toEqual([
      [600000, 0],
      [300000, 300000],
    ]);
  });

  it("still sends back the original and a paid extra in full", async () => {
    const o = await extraPrompted();
    await succeed(o.extraPay);
    await raise(o);
    await opsRefund(o.orderId);
    expect((await ledger(o.orderId)).map((r) => [r.paid, r.refunded, r.reasons])).toEqual([
      [600000, 600000, ["order_refunded"]],
      [300000, 300000, ["order_refunded"]],
    ]);
    expect((await resolveAudit(o.orderId)).skipped_payments).toEqual([]);
  });

  it("sends a duplicate whose own refund failed before anything left", async () => {
    const o = await duplicatePaid();
    await db("disbursements").where({ refund_id: o.dupRefundId }).delete();
    await db("refunds").where({ id: o.dupRefundId }).update({ status: "failed", failure_reason: "no usable phone" });
    await start(o);
    await raise(o);
    await opsRefund(o.orderId);
    await expectNoOverRefund(o.orderId);
    expect((await refundsOf(o.dupId)).map((r) => [r.reason, r.status])).toEqual([
      ["order_duplicate", "failed"],
      ["order_refunded", "success"],
    ]);
  });

  it("does not resend a duplicate whose refund failed after it was sent, and tells Ops", async () => {
    const o = await duplicatePaid();
    await db("disbursements").where({ refund_id: o.dupRefundId }).update({ status: "failed" }); // sent_at stays set
    await db("refunds").where({ id: o.dupRefundId }).update({ status: "failed", failure_reason: "Gateway timeout" });
    await start(o);
    await raise(o);
    await opsRefund(o.orderId);
    expect((await refundsOf(o.dupId)).map((r) => r.reason)).toEqual(["order_duplicate"]);
    expect((await resolveAudit(o.orderId)).skipped_payments).toEqual([{ payment_request_id: o.dupId, why: "earlier_refund_failed_after_send" }]);
  });
});
