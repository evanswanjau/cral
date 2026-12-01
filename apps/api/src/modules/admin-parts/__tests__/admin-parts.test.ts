import { afterAll, describe, expect, it } from "vitest";
import request from "supertest";
import { ulid } from "ulid";
import { createApp } from "../../../app.js";
import { db } from "../../../db/client.js";
import { generateId } from "../../../lib/ids.js";
import { createTestAdmin, createVerifiedTestUser, testJpeg } from "../../../test/helpers.js";

/**
 * Ops moderation of parts products (Phase 5 PT5): the checklist-first
 * review of a seller's first products, the 20-rule count, customer
 * reports, takedowns, and pausing a seller's parts.
 */

const app = createApp();
const userIds: string[] = [];
const adminIds: string[] = [];
const merchantIds: string[] = [];
const outletIds: string[] = [];
const categoryIds: string[] = [];

afterAll(async () => {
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

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
const idem = () => ({ "Idempotency-Key": `prt-${ulid()}` });
const tag = () => ulid().slice(-6);

async function newAdmin(role: Parameters<typeof createTestAdmin>[0] = "admin_reviewer", queues: string[] = ["parts"]) {
  const a = await createTestAdmin(role, queues);
  adminIds.push(a.adminId);
  return a;
}

async function leafCategory(): Promise<string> {
  const t = tag();
  const top = generateId("partCategory");
  const leaf = generateId("partCategory");
  categoryIds.push(top, leaf);
  await db("part_categories").insert({ id: top, name: `Lights ${t}`, slug: `lights-${t.toLowerCase()}` });
  await db("part_categories").insert({ id: leaf, parent_id: top, name: `Bulbs ${t}`, slug: `bulbs-${t.toLowerCase()}` });
  return leaf;
}

/** A seller with a live shop and one product sent to CRAL. */
async function sentProduct(opts: { approvedProducts?: number } = {}) {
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
    parts_approved_products: opts.approvedProducts ?? 0,
  });
  const outletId = generateId("outlet");
  outletIds.push(outletId);
  await db("outlets").insert({
    id: outletId,
    merchant_id: merchantId,
    kind: "parts",
    name: `Spares ${tag()}`,
    address: "Kirinyaga Road",
    county: "Nairobi",
    opening_hours: "Mon to Sat",
    service_types: [],
    status: "live",
  });
  const created = await request(app)
    .post("/merchant/parts/products")
    .set(bearer(owner.accessToken))
    .send({
      outlet_id: outletId,
      category_id: await leafCategory(),
      title: "H4 headlight bulb",
      description: "Twin pack, 60/55W, boxed.",
      condition: "new_aftermarket",
      price: { amount: 80_000, currency: "KES" },
      universal_fit: true,
      stock_on_hand: 10,
    });
  expect(created.status).toBe(201);
  const productId = created.body.id as string;
  await request(app)
    .post(`/merchant/parts/products/${productId}/photos`)
    .set(bearer(owner.accessToken))
    .attach("file", testJpeg("bulb"), { filename: "bulb.jpg", contentType: "image/jpeg" });
  const sent = await request(app).post(`/merchant/parts/products/${productId}/submit`).set(bearer(owner.accessToken));
  expect(sent.status).toBe(200);
  return { token: owner.accessToken, merchantId, productId, status: sent.body.status as string };
}

async function answerAll(token: string, productId: string, result: "pass" | "flag" = "pass") {
  const c = await request(app).get(`/admin/parts/products/${productId}`).set(bearer(token));
  const items = c.body.checklist.items as { id: string }[];
  for (const it of items) {
    await request(app).post(`/admin/parts/products/${productId}/checklist`).set(bearer(token)).send({ item_id: it.id, result });
  }
}

describe("the review queue", () => {
  it("needs the parts queue", async () => {
    const other = await newAdmin("admin_reviewer", ["sales"]);
    expect((await request(app).get("/admin/parts/products").set(bearer(other.token))).status).toBe(403);
  });

  it("approves only with every check answered, and counts the product once toward the 20-rule", async () => {
    const a = await newAdmin();
    const s = await sentProduct();
    expect(s.status).toBe("pending");

    const q = await request(app).get("/admin/parts/products?filter=open").set(bearer(a.token));
    expect(q.body.data.some((p: { id: string }) => p.id === s.productId)).toBe(true);

    const caseRes = await request(app).get(`/admin/parts/products/${s.productId}`).set(bearer(a.token));
    expect(caseRes.body.commission.amount).toBeGreaterThan(0);
    expect(caseRes.body.photos).toHaveLength(1);

    const early = await request(app).post(`/admin/parts/products/${s.productId}/decision`).set(bearer(a.token)).set(idem()).send({ action: "approve" });
    expect(early.status).toBe(422);
    expect(early.body.error.code).toBe("checklist_incomplete");

    await answerAll(a.token, s.productId);
    const ok = await request(app).post(`/admin/parts/products/${s.productId}/decision`).set(bearer(a.token)).set(idem()).send({ action: "approve" });
    expect(ok.status).toBe(200);
    expect(ok.body.status).toBe("live");
    expect(ok.body.merchant.parts_approved_products).toBe(1);

    // The seller hears about it.
    const n = await db("notifications").where({ merchant_id: s.merchantId, subject_type: "parts_product", subject_id: s.productId });
    expect(n.some((r: { title: string }) => r.title.includes("on sale"))).toBe(true);

    // A change that sends it back, approved again, doesn't count twice.
    await request(app).patch(`/merchant/parts/products/${s.productId}`).set(bearer(s.token)).send({ condition: "refurbished" });
    await answerAll(a.token, s.productId);
    const again = await request(app).post(`/admin/parts/products/${s.productId}/decision`).set(bearer(a.token)).set(idem()).send({ action: "approve" });
    expect(again.body.merchant.parts_approved_products).toBe(1);
  });

  it("sends changes back with a note the seller reads", async () => {
    const a = await newAdmin();
    const s = await sentProduct();
    await answerAll(a.token, s.productId, "flag");
    const noNote = await request(app).post(`/admin/parts/products/${s.productId}/decision`).set(bearer(a.token)).set(idem()).send({ action: "request_changes" });
    expect(noNote.body.error.code).toBe("reason_required");
    const res = await request(app)
      .post(`/admin/parts/products/${s.productId}/decision`)
      .set(bearer(a.token))
      .set(idem())
      .send({ action: "request_changes", note: "Show the box label." });
    expect(res.body.status).toBe("action");
    const mine = await request(app).get(`/merchant/parts/products/${s.productId}`).set(bearer(s.token));
    expect(mine.body.reviewer_note).toBe("Show the box label.");
  });
});

describe("reports and takedowns", () => {
  it("a customer reports a live product once; Ops takes it down and the report closes", async () => {
    const a = await newAdmin();
    const s = await sentProduct({ approvedProducts: 20 });
    expect(s.status).toBe("live");
    const buyer = await createVerifiedTestUser();
    userIds.push(buyer.userId);

    const report = () =>
      request(app).post(`/parts/products/${s.productId}/reports`).set(bearer(buyer.accessToken)).send({ reason: "counterfeit", details: "Fake box" });
    expect((await report()).status).toBe(201);
    expect((await report()).body.error.code).toBe("already_reported");

    const list = await request(app).get("/admin/parts/reports?filter=open").set(bearer(a.token));
    const mine = list.body.data.find((r: { product: { id: string } }) => r.product.id === s.productId);
    expect(mine.reason).toBe("counterfeit");

    const noNote = await request(app).post(`/admin/parts/reports/${mine.id}/resolve`).set(bearer(a.token)).set(idem()).send({ action: "take_down" });
    expect(noNote.status).toBe(422);
    const done = await request(app)
      .post(`/admin/parts/reports/${mine.id}/resolve`)
      .set(bearer(a.token))
      .set(idem())
      .send({ action: "take_down", note: "Counterfeit packaging." });
    expect(done.status).toBe(200);
    expect(done.body.status).toBe("actioned");
    expect(done.body.product.status).toBe("removed");

    // Final for the seller.
    const edit = await request(app).patch(`/merchant/parts/products/${s.productId}`).set(bearer(s.token)).send({ title: "Again" });
    expect(edit.body.error.code).toBe("product_removed");
    // And no longer reportable.
    expect((await report()).status).toBe(404);
  });
});

describe("pausing a seller's parts", () => {
  it("pauses live products, blocks resume and submit, and lifting restores only those", async () => {
    const a = await newAdmin();
    const s = await sentProduct({ approvedProducts: 20 });
    expect(s.status).toBe("live");

    const paused = await request(app)
      .post(`/admin/merchants/${s.merchantId}/parts-pause`)
      .set(bearer(a.token))
      .set(idem())
      .send({ note: "Several counterfeit reports." });
    expect(paused.status).toBe(200);
    expect(paused.body.products_paused).toBe(1);

    const mine = await request(app).get(`/merchant/parts/products/${s.productId}`).set(bearer(s.token));
    expect(mine.body).toMatchObject({ status: "paused", paused_by_cral: true });
    const resume = await request(app).post(`/merchant/parts/products/${s.productId}/resume`).set(bearer(s.token));
    expect(resume.status).toBe(409);
    expect(resume.body.error.code).toBe("parts_paused");

    const lifted = await request(app).post(`/admin/merchants/${s.merchantId}/parts-resume`).set(bearer(a.token)).set(idem()).send({});
    expect(lifted.body.products_resumed).toBe(1);
    const back = await request(app).get(`/merchant/parts/products/${s.productId}`).set(bearer(s.token));
    expect(back.body).toMatchObject({ status: "live", paused_by_cral: false });
  });
});
