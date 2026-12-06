import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { ulid } from "ulid";
import { createApp } from "../../../app.js";
import { db } from "../../../db/client.js";
import { generateId } from "../../../lib/ids.js";
import { nairobiDayKey } from "../../../lib/dates.js";
import { createTestAdmin, createVerifiedTestUser } from "../../../test/helpers.js";
import { handleCallback } from "../../payments/service.js";
import { handleCoopCallback } from "../../payments/coopbank-callback.js";
import type { DisbursementAdapter } from "../../../adapters/disbursement/types.js";
import { feeFor, FeeBandsSchema, remindInvoices, type FeeBands } from "../service.js";

/**
 * The car sale fee (Phase 6 CS3e). A recorded sale raises one invoice at
 * the band's fixed shilling fee, frozen; a disputed sale voids it; the
 * seller pays by M-Pesa through the shared settlement; unpaid past 7 days
 * the seller can't list another car and their cars for sale are hidden;
 * reminders on day 3 and the due day; Ops waives with a reason. While the
 * bands aren't agreed nothing is raised.
 */

const app = createApp();
const userIds: string[] = [];
const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
const idem = () => ({ "Idempotency-Key": `fee-${ulid()}` });
let savedBands: unknown;

const AGREED: FeeBands = {
  agreed: true,
  bands: [
    { up_to_amount: 500_000_00, fee_amount: 5_000_00 },
    { up_to_amount: 1_500_000_00, fee_amount: 10_000_00 },
    { up_to_amount: null, fee_amount: 30_000_00 },
  ],
};
const setBands = (b: FeeBands) =>
  db("platform_settings").insert({ key: "sales.fee_bands", value: JSON.stringify(b) }).onConflict("key").merge();

beforeAll(async () => {
  savedBands = (await db("platform_settings").where({ key: "sales.fee_bands" }).first())?.value;
  await setBands(AGREED);
});

afterAll(async () => {
  if (savedBands !== undefined) await setBands(savedBands as FeeBands);
  if (userIds.length) {
    const merchants = db("merchants").whereIn("user_id", userIds).select("id");
    const invoiceIds = db("invoices").whereIn("merchant_id", merchants).select("id");
    await db("payment_requests").whereIn("invoice_id", invoiceIds).delete();
    await db("users").whereIn("id", userIds).delete();
  }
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

async function listing(merchantId: string, status = "live", asking = 1_200_000_00) {
  const id = generateId("saleListing");
  await db("sale_listings").insert({
    id, merchant_id: merchantId, ref: `S-FEE-${ulid().slice(-6)}`, body_type: "sedan", make: "Toyota", model: "Axio",
    year: 2016, registration: `KZF ${ulid().slice(-4)}`, mileage_km: 90000, transmission: "automatic", fuel: "petrol",
    import_status: "locally_used", accident_history: "none", known_faults: "None known", encumbered: false,
    asking_price_amount: asking, asking_price_currency: "KES", county: "Nairobi", viewing_area: "Kilimani",
    status, ...(status === "live" ? { live_at: new Date() } : {}),
  });
  return id;
}

async function seller() {
  const s = await person("Jane Wairimu");
  const merchantId = generateId("merchant");
  await db("merchants").insert({
    id: merchantId, user_id: s.userId, owner_type: "individual", first_name: "Jane", surname: "Wairimu",
    payout_method: "mpesa", payout_same: true, onboarding_step: 5, onboarding_max_step: 5, onboarding_screen: "done",
    onboarding_submitted: true, approved_at: new Date(),
  });
  return { ...s, merchantId };
}

/** A sale recorded the way it happens: a done viewing, then the buyer says "bought". */
async function soldCar(asking = 1_200_000_00) {
  const s = await seller();
  const listingId = await listing(s.merchantId, "live", asking);
  const buyer = await person();
  const ask = await request(app)
    .post(`/sale-listings/${listingId}/viewings`)
    .set(bearer(buyer.accessToken))
    .send({ preferred_day: nairobiDayKey(new Date()), preferred_slot: "morning" });
  expect(ask.status).toBe(201);
  const viewingId = ask.body.id as string;
  expect(
    (
      await request(app)
        .post(`/merchant/sale-viewings/${viewingId}/confirm`)
        .set(bearer(s.accessToken))
        .send({ scheduled_at: new Date(Date.now() + 86_400_000).toISOString(), place: "Yaya Centre" })
    ).status,
  ).toBe(200);
  await db("sale_viewings").where({ id: viewingId }).update({ status: "done", scheduled_at: new Date(Date.now() - 86_400_000), closed_at: new Date() });
  const said = await request(app).post(`/me/sale-viewings/${viewingId}/answer`).set(bearer(buyer.accessToken)).send({ answer: "bought" });
  expect(said.status).toBe(200);
  return { seller: s, listingId, viewingId, buyer };
}

const invoicesOf = (merchantId: string) => db("invoices").where({ merchant_id: merchantId });

describe("paid through Co-op", () => {
  it("settles from Co-op's own STK Status answer when the callback arrives, never from the callback body", async () => {
    const { seller: s } = await soldCar();
    const [inv] = await invoicesOf(s.merchantId);
    const reference = ulid();
    const prId = generateId("payment");
    await db("payment_requests").insert({
      id: prId, invoice_id: inv.id, purpose: "invoice", phone: s.phone, amount_amount: inv.amount_amount, amount_currency: "KES",
      provider: "coopbank", provider_request_id: reference, status: "pending", expires_at: new Date(Date.now() + 10 * 60_000),
    });
    const shillings = `${Number(inv.amount_amount) / 100}.0`;
    const answer = {
      MessageReference: reference, MessageCode: "0", MessageDescription: "FULL SUCCESS",
      TransactionMetadata: { Items: [{ Name: "Amount", Value: shillings }, { Name: "Narration", Value: `CRAL fee~UK94J2GG2D~2026-12-06` }] },
    };
    const queryStk = async () => ({ status: 200, body: answer });
    const disbursements = { provider: "coopbank", send: async () => { throw new Error("unused"); }, queryStatus: async () => null } as unknown as DisbursementAdapter;

    // The callback's own claims (a forged receipt, a wrong amount) are ignored.
    const outcome = await handleCoopCallback({ MessageReference: reference, TransactionID: "FORGED0001", TransactionAmount: "1" }, { ip: null, requestId: null }, { queryStk, disbursements });
    expect(outcome).toBe("settled");
    expect(await db("invoices").where({ id: inv.id }).first()).toMatchObject({ status: "paid", payment_request_id: prId });
    expect(await db("payment_requests").where({ id: prId }).first()).toMatchObject({ status: "success", provider_receipt: "UK94J2GG2D" });
    // A second callback finds nothing open and asks nothing.
    expect(await handleCoopCallback({ MessageReference: reference }, { ip: null, requestId: null }, { queryStk, disbursements })).toBe("unknown_reference");
  });
});

describe("fee bands", () => {
  it("picks the band by asking price and gives nothing while not agreed", () => {
    expect(feeFor(AGREED, 500_000_00)?.amount).toBe(5_000_00);
    expect(feeFor(AGREED, 500_001_00)?.amount).toBe(10_000_00);
    expect(feeFor(AGREED, 9_000_000_00)?.amount).toBe(30_000_00);
    expect(feeFor({ ...AGREED, agreed: false }, 1_000_000_00)).toBeNull();
  });

  it("rejects bands that aren't ascending, open-ended last, or whole shillings", () => {
    expect(FeeBandsSchema.safeParse({ agreed: true, bands: [{ up_to_amount: 100_00, fee_amount: 10_00 }] }).success).toBe(false);
    expect(
      FeeBandsSchema.safeParse({ agreed: true, bands: [{ up_to_amount: 200_00, fee_amount: 10_00 }, { up_to_amount: 100_00, fee_amount: 10_00 }, { up_to_amount: null, fee_amount: 10_00 }] }).success,
    ).toBe(false);
    expect(FeeBandsSchema.safeParse({ agreed: true, bands: [{ up_to_amount: null, fee_amount: 10_50 }] }).success).toBe(false);
    expect(FeeBandsSchema.safeParse(AGREED).success).toBe(true);
  });

  it("lets only the owner role change them, and audits it", async () => {
    const reviewer = await createTestAdmin("admin_reviewer", ["sales"]);
    const owner = await createTestAdmin("admin_super");
    const got = await request(app).get("/admin/settings/sale-fee-bands").set(bearer(reviewer.token));
    expect(got.status).toBe(200);
    expect(got.body.bands[0].fee).toEqual({ amount: 5_000_00, currency: "KES" });
    expect((await request(app).put("/admin/settings/sale-fee-bands").set(bearer(reviewer.token)).send(AGREED)).status).toBe(403);
    const put = await request(app).put("/admin/settings/sale-fee-bands").set(bearer(owner.token)).send(AGREED);
    expect(put.status).toBe(200);
    expect(await db("audit_log").where({ actor_id: owner.adminId, action: "settings.sale_fee_bands_updated" })).toHaveLength(1);
  });
});

describe("the sale fee", () => {
  it("raises one invoice at the band's fee when a sale is recorded, frozen against later band changes", async () => {
    const { seller: s } = await soldCar(1_200_000_00);
    const [inv] = await invoicesOf(s.merchantId);
    expect(inv).toMatchObject({ kind: "sale_fee", status: "open" });
    expect(inv.id).toMatch(/^inv_/);
    expect(Number(inv.amount_amount)).toBe(10_000_00);
    expect(new Date(inv.due_at).getTime() - new Date(inv.created_at).getTime()).toBeGreaterThan(6.9 * 86_400_000);
    expect(await db("audit_log").where({ entity_id: inv.id, action: "invoice.raised" })).toHaveLength(1);
    expect(await db("notifications").where({ merchant_id: s.merchantId, subject_type: "invoice" })).toHaveLength(1);

    // A band change later never rewrites it.
    await setBands({ ...AGREED, bands: [{ up_to_amount: null, fee_amount: 99_000_00 }] });
    const list = await request(app).get("/merchant/sale-fees").set(bearer(s.accessToken));
    await setBands(AGREED);
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0]).toMatchObject({ status: "open", amount: { amount: 10_000_00, currency: "KES" } });
    expect(JSON.stringify(list.body)).not.toMatch(/%|percent|rate/i);
  });

  it("raises nothing while the bands aren't agreed", async () => {
    await setBands({ ...AGREED, agreed: false });
    try {
      const { seller: s } = await soldCar();
      expect(await invoicesOf(s.merchantId)).toHaveLength(0);
      const list = await request(app).get("/merchant/sale-fees").set(bearer(s.accessToken));
      expect(list.body).toMatchObject({ data: [], fee_bands: null });
    } finally {
      await setBands(AGREED);
    }
  });

  it("voids the invoice when the seller disputes the sale", async () => {
    const { seller: s, viewingId } = await soldCar();
    const no = await request(app).post(`/merchant/sale-viewings/${viewingId}/answer`).set(bearer(s.accessToken)).send({ answer: "available" });
    expect(no.status).toBe(200);
    const [inv] = await invoicesOf(s.merchantId);
    expect(inv).toMatchObject({ status: "void" });
    expect(await db("audit_log").where({ entity_id: inv.id, action: "invoice.voided" })).toHaveLength(1);
    expect((await request(app).get("/merchant/sale-fees").set(bearer(s.accessToken))).body.data).toHaveLength(0);
  });

  it("is paid by M-Pesa through the shared settlement", async () => {
    const { seller: s } = await soldCar();
    const [inv] = await invoicesOf(s.merchantId);
    expect((await request(app).post(`/merchant/sale-fees/${inv.id}/pay`).set(bearer(s.accessToken)).send({ phone: s.phone })).status).toBe(400);
    const pay = await request(app).post(`/merchant/sale-fees/${inv.id}/pay`).set(bearer(s.accessToken)).set(idem()).send({ phone: s.phone });
    expect(pay.status).toBe(202);
    const pr = await db("payment_requests").where({ invoice_id: inv.id }).first();
    expect(Number(pr.amount_amount)).toBe(Number(inv.amount_amount));

    // Someone else's invoice is not found.
    const other = await person();
    expect((await request(app).post(`/merchant/sale-fees/${inv.id}/pay`).set(bearer(other.accessToken)).set(idem()).send({ phone: s.phone })).status).toBe(404);

    await handleCallback(
      { reference: pr.provider_request_id, succeeded: true, receipt: `R${ulid().slice(-8)}`, amountShillings: Math.round(pr.amount_amount / 100) },
      { ip: null, requestId: null },
    );
    const after = await db("invoices").where({ id: inv.id }).first();
    expect(after).toMatchObject({ status: "paid", payment_request_id: pr.id });
    expect(await db("audit_log").where({ entity_id: inv.id, action: "invoice.paid" })).toHaveLength(1);
    const state = await request(app).get(`/merchant/sale-fees/${inv.id}/payment`).set(bearer(s.accessToken));
    expect(state.body).toMatchObject({ invoice: { status: "paid" }, payment: { status: "success" } });
    expect((await request(app).post(`/merchant/sale-fees/${inv.id}/pay`).set(bearer(s.accessToken)).set(idem()).send({ phone: s.phone })).body.error.code).toBe(
      "invoice_not_payable",
    );
  });

  it("past the due day: reminds, blocks a new listing, hides the seller's cars; paying lifts it", async () => {
    const { seller: s } = await soldCar();
    const other = await listing(s.merchantId, "live");
    const draft = await listing(s.merchantId, "draft");
    const [inv] = await invoicesOf(s.merchantId);

    // Day 3.
    await db("invoices").where({ id: inv.id }).update({ created_at: new Date(Date.now() - 3.5 * 86_400_000) });
    await remindInvoices();
    expect((await db("invoices").where({ id: inv.id }).first()).reminded_day3_at).not.toBeNull();
    expect((await request(app).get(`/sale-listings/${other}`)).status).toBe(200);

    // Overdue.
    await db("invoices").where({ id: inv.id }).update({ due_at: new Date(Date.now() - 60_000) });
    await remindInvoices();
    await remindInvoices();
    expect(await db("notifications").where({ merchant_id: s.merchantId, subject_type: "invoice" }).where("title", "like", "Fee overdue%")).toHaveLength(1);
    const blocked = await request(app).post(`/merchant/sale-listings/${draft}/submit`).set(bearer(s.accessToken));
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe("sale_fee_overdue");
    expect((await request(app).get(`/sale-listings/${other}`)).status).toBe(404);
    expect((await request(app).get("/merchant/sale-fees").set(bearer(s.accessToken))).body.data[0].status).toBe("overdue");

    await db("invoices").where({ id: inv.id }).update({ status: "paid", paid_at: new Date() });
    expect((await request(app).get(`/sale-listings/${other}`)).status).toBe(200);
  });

  it("Ops sees the money and the owner role waives with a reason", async () => {
    const { seller: s } = await soldCar();
    const [inv] = await invoicesOf(s.merchantId);
    const reviewer = await createTestAdmin("admin_reviewer", ["sales"]);
    const owner = await createTestAdmin("admin_super");

    const list = await request(app).get("/admin/sale-invoices?status=open&limit=100").set(bearer(reviewer.token));
    expect(list.status).toBe(200);
    expect(list.body.data.find((r: { id: string }) => r.id === inv.id)).toMatchObject({ merchant: { id: s.merchantId, name: "Jane Wairimu" } });
    expect(list.body.summary.open.count).toBeGreaterThanOrEqual(1);

    expect((await request(app).post(`/admin/sale-invoices/${inv.id}/waive`).set(bearer(reviewer.token)).set(idem()).send({ reason: "Goodwill" })).status).toBe(403);
    const w = await request(app).post(`/admin/sale-invoices/${inv.id}/waive`).set(bearer(owner.token)).set(idem()).send({ reason: "Goodwill" });
    expect(w.status).toBe(200);
    expect(w.body).toMatchObject({ status: "waived", waive_reason: "Goodwill" });
    expect(await db("audit_log").where({ entity_id: inv.id, action: "invoice.waived", actor_id: owner.adminId })).toHaveLength(1);
    const again = await request(app).post(`/admin/sale-invoices/${inv.id}/waive`).set(bearer(owner.token)).set(idem()).send({ reason: "Goodwill" });
    expect(again.body.error.code).toBe("invoice_not_open");
  });
});
