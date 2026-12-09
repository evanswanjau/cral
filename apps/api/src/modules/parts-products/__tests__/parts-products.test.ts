import { afterAll, describe, expect, it } from "vitest";
import request from "supertest";
import { ulid } from "ulid";
import { createApp } from "../../../app.js";
import { db } from "../../../db/client.js";
import { generateId } from "../../../lib/ids.js";
import { createVerifiedTestUser, testJpeg } from "../../../test/helpers.js";

/**
 * Merchant products in the parts store (Phase 5 PT4): drafts against the
 * merchant's own parts shop, leaf categories that may refuse used parts,
 * fitment on the make/model list, photos, the 20-product rule on submit,
 * stock that never drops below what is reserved, and delivery fees on the
 * shop. The merchant sees take-home shillings, never the rate.
 */

const app = createApp();
const userIds: string[] = [];
const merchantIds: string[] = [];
const outletIds: string[] = [];
const categoryIds: string[] = [];
const makeIds: string[] = [];

afterAll(async () => {
  if (merchantIds.length) {
    await db("parts_products").whereIn("merchant_id", merchantIds).delete();
    await db("outlets").whereIn("id", outletIds).delete();
  }
  if (userIds.length) await db("users").whereIn("id", userIds).delete();
  if (makeIds.length) {
    await db("vehicle_models").whereIn("make_id", makeIds).delete();
    await db("vehicle_makes").whereIn("id", makeIds).delete();
  }
  if (categoryIds.length) {
    await db("part_categories").whereIn("id", categoryIds).whereNotNull("parent_id").delete();
    await db("part_categories").whereIn("id", categoryIds).delete();
  }
  await db.destroy();
});

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
const tag = () => ulid().slice(-6);

async function seller(opts: { approved?: boolean; outlet?: "live" | "draft"; kind?: "parts" | "garage"; trusted?: boolean } = {}) {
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
    approved_at: opts.approved === false ? null : new Date(),
    parts_approved_products: opts.trusted ? 20 : 0,
  });
  const outletId = generateId("outlet");
  outletIds.push(outletId);
  await db("outlets").insert({
    id: outletId,
    merchant_id: merchantId,
    kind: opts.kind ?? "parts",
    name: `Spares ${tag()}`,
    address: "Kirinyaga Road, next to the mosque",
    county: "Nairobi",
    opening_hours: "Mon to Sat, 8am to 6pm",
    service_types: [],
    status: opts.outlet ?? "live",
  });
  return { token: owner.accessToken, merchantId, outletId };
}

async function catalogue() {
  const t = tag();
  const top = generateId("partCategory");
  const leaf = generateId("partCategory");
  const newOnly = generateId("partCategory");
  categoryIds.push(top, leaf, newOnly);
  await db("part_categories").insert({ id: top, name: `Brakes ${t}`, slug: `brakes-${t.toLowerCase()}` });
  await db("part_categories").insert([
    { id: leaf, parent_id: top, name: `Discs ${t}`, slug: `discs-${t.toLowerCase()}` },
    { id: newOnly, parent_id: top, name: `Pads ${t}`, slug: `pads-${t.toLowerCase()}`, used_allowed: false },
  ]);
  const makeId = generateId("vehicleMake");
  const modelId = generateId("vehicleModel");
  makeIds.push(makeId);
  await db("vehicle_makes").insert({ id: makeId, name: `Toyo ${t}` });
  await db("vehicle_models").insert({ id: modelId, make_id: makeId, name: "Fielder" });
  return { top, leaf, newOnly, modelId };
}

function body(outletId: string, categoryId: string, modelId: string, extra: Record<string, unknown> = {}) {
  return {
    outlet_id: outletId,
    category_id: categoryId,
    title: "Front brake discs",
    brand: "Bosch",
    description: "A pair of vented front discs, boxed.",
    condition: "new_aftermarket",
    price: { amount: 450_000, currency: "KES" },
    sku: `BD-${tag()}`,
    oem_numbers: ["43512-12690", " 43512 12690 "],
    fitments: [{ model_id: modelId, year_from: 2007, year_to: 2012, engine: "1.5 1NZ" }],
    stock_on_hand: 5,
    ...extra,
  };
}

async function withPhoto(token: string, productId: string) {
  const res = await request(app)
    .post(`/merchant/parts/products/${productId}/photos`)
    .set(bearer(token))
    .attach("file", testJpeg("disc"), { filename: "disc.jpg", contentType: "image/jpeg" });
  expect(res.status).toBe(200);
  return res;
}

describe("creating and reading products", () => {
  it("creates a draft with fitment, normalised part numbers, opening stock and take-home", async () => {
    const s = await seller();
    const c = await catalogue();
    const res = await request(app).post("/merchant/parts/products").set(bearer(s.token)).send(body(s.outletId, c.leaf, c.modelId));
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      status: "draft",
      condition: "new_aftermarket",
      price: { amount: 450_000, currency: "KES" },
      oem_numbers: ["4351212690"],
      stock: { on_hand: 5, reserved: 0, available: 5, state: "ok" },
      units_sold: 0,
    });
    expect(res.body.fitments).toHaveLength(1);
    expect(res.body.fitments[0]).toMatchObject({ model: "Fielder", year_from: 2007, year_to: 2012, engine: "1.5 1NZ" });
    // Shillings kept, never the rate.
    expect(res.body.take_home.amount).toBeLessThan(450_000);
    expect(JSON.stringify(res.body)).not.toMatch(/commission|rate/i);

    const moves = await request(app).get(`/merchant/parts/products/${res.body.id}/stock-movements`).set(bearer(s.token));
    expect(moves.body.data).toHaveLength(1);
    expect(moves.body.data[0]).toMatchObject({ kind: "adjust", on_hand_change: 5, reason: "Opening stock", by: "you" });
  });

  it("refuses a garage outlet, a top-level category, used parts where not allowed, and an unknown model", async () => {
    const s = await seller();
    const garage = await seller({ kind: "garage" });
    const c = await catalogue();
    const post = (b: Record<string, unknown>, token = s.token) => request(app).post("/merchant/parts/products").set(bearer(token)).send(b);
    expect((await post(body(garage.outletId, c.leaf, c.modelId), garage.token)).body.error.code).toBe("outlet_not_parts");
    expect((await post(body(s.outletId, c.top, c.modelId))).body.error.code).toBe("category_not_leaf");
    expect((await post(body(s.outletId, c.newOnly, c.modelId, { condition: "used" }))).body.error.code).toBe("used_not_allowed");
    const unknown = await post(body(s.outletId, c.leaf, c.modelId, { fitments: [{ model_id: `vmd_${ulid()}`, year_from: 2010, year_to: 2012 }] }));
    expect(unknown.body.error.code).toBe("model_not_found");
    // Another merchant's outlet is not yours to list from.
    expect((await post(body(s.outletId, c.leaf, c.modelId), garage.token)).body.error.code).toBe("outlet_not_parts");
  });

  it("keeps SKUs unique per seller and finds products by part number", async () => {
    const s = await seller();
    const c = await catalogue();
    const b = body(s.outletId, c.leaf, c.modelId, { sku: "SAME-1" });
    expect((await request(app).post("/merchant/parts/products").set(bearer(s.token)).send(b)).status).toBe(201);
    const dup = await request(app).post("/merchant/parts/products").set(bearer(s.token)).send({ ...b, sku: "same-1" });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe("sku_taken");

    const found = await request(app).get("/merchant/parts/products?q=43512-12690").set(bearer(s.token));
    expect(found.body.data).toHaveLength(1);
    expect(found.body.counts.all).toBe(1);
    const other = await seller();
    expect((await request(app).get(`/merchant/parts/products/${found.body.data[0].id}`).set(bearer(other.token))).status).toBe(404);
  });
});

describe("submitting", () => {
  it("needs an approved account, a live shop, a photo and fitment; a new seller waits for Ops", async () => {
    const c = await catalogue();
    const pending = await seller({ approved: false });
    const p1 = await request(app).post("/merchant/parts/products").set(bearer(pending.token)).send(body(pending.outletId, c.leaf, c.modelId));
    expect((await request(app).post(`/merchant/parts/products/${p1.body.id}/submit`).set(bearer(pending.token))).body.error.code).toBe(
      "merchant_not_approved",
    );

    const draftShop = await seller({ outlet: "draft" });
    const p2 = await request(app).post("/merchant/parts/products").set(bearer(draftShop.token)).send(body(draftShop.outletId, c.leaf, c.modelId));
    expect((await request(app).post(`/merchant/parts/products/${p2.body.id}/submit`).set(bearer(draftShop.token))).body.error.code).toBe(
      "outlet_not_live",
    );

    const s = await seller();
    const p3 = await request(app)
      .post("/merchant/parts/products")
      .set(bearer(s.token))
      .send(body(s.outletId, c.leaf, c.modelId, { fitments: [] }));
    const submit = () => request(app).post(`/merchant/parts/products/${p3.body.id}/submit`).set(bearer(s.token));
    expect((await submit()).body.error.code).toBe("photos_required");
    await withPhoto(s.token, p3.body.id);
    expect((await submit()).body.error.code).toBe("fitment_required");
    await request(app).patch(`/merchant/parts/products/${p3.body.id}`).set(bearer(s.token)).send({ universal_fit: true });
    const sent = await submit();
    expect(sent.status).toBe(200);
    expect(sent.body.status).toBe("pending");

    // While Ops has it, details are locked but stock can move.
    const edit = await request(app).patch(`/merchant/parts/products/${p3.body.id}`).set(bearer(s.token)).send({ title: "New name" });
    expect(edit.status).toBe(409);
    expect(edit.body.error.code).toBe("product_locked");
    const stock = await request(app).post(`/merchant/parts/products/${p3.body.id}/stock`).set(bearer(s.token)).send({ change: 3, reason: "Delivery" });
    expect(stock.status).toBe(200);
    expect(stock.body.stock.on_hand).toBe(8);
  });

  it("lists a trusted seller's product at once; pause and resume", async () => {
    const c = await catalogue();
    const s = await seller({ trusted: true });
    const p = await request(app).post("/merchant/parts/products").set(bearer(s.token)).send(body(s.outletId, c.leaf, c.modelId));
    await withPhoto(s.token, p.body.id);
    const sent = await request(app).post(`/merchant/parts/products/${p.body.id}/submit`).set(bearer(s.token));
    expect(sent.body.status).toBe("live");
    expect(sent.body.live_at).not.toBeNull();

    const paused = await request(app).post(`/merchant/parts/products/${p.body.id}/pause`).set(bearer(s.token));
    expect(paused.body.status).toBe("paused");
    expect((await request(app).post(`/merchant/parts/products/${p.body.id}/pause`).set(bearer(s.token))).status).toBe(409);
    expect((await request(app).post(`/merchant/parts/products/${p.body.id}/resume`).set(bearer(s.token))).body.status).toBe("live");

    // A trusted seller's fitment change keeps it live; only drafts delete.
    const edited = await request(app)
      .patch(`/merchant/parts/products/${p.body.id}`)
      .set(bearer(s.token))
      .send({ fitments: [{ model_id: c.modelId, year_from: 2008, year_to: 2014 }] });
    expect(edited.body.status).toBe("live");
    expect((await request(app).delete(`/merchant/parts/products/${p.body.id}`).set(bearer(s.token))).status).toBe(409);
  });

  it("sends a live product of a new seller back to Ops when its fitment changes", async () => {
    const c = await catalogue();
    const s = await seller();
    const p = await request(app).post("/merchant/parts/products").set(bearer(s.token)).send(body(s.outletId, c.leaf, c.modelId));
    // As if Ops had approved it (PT5).
    await db("parts_products").where({ id: p.body.id }).update({ status: "live", live_at: new Date() });
    const price = await request(app).patch(`/merchant/parts/products/${p.body.id}`).set(bearer(s.token)).send({ price: { amount: 500_000, currency: "KES" } });
    expect(price.body.status).toBe("live");
    const fit = await request(app).patch(`/merchant/parts/products/${p.body.id}`).set(bearer(s.token)).send({ condition: "refurbished" });
    expect(fit.body.status).toBe("pending");
  });
});

describe("stock", () => {
  it("never drops below what is reserved, and records each change", async () => {
    const c = await catalogue();
    const s = await seller();
    const p = await request(app).post("/merchant/parts/products").set(bearer(s.token)).send(body(s.outletId, c.leaf, c.modelId, { stock_on_hand: 4 }));
    // Two held for a customer paying now (PT7).
    await db("parts_products").where({ id: p.body.id }).update({ stock_reserved: 2 });
    const adjust = (change: number) =>
      request(app).post(`/merchant/parts/products/${p.body.id}/stock`).set(bearer(s.token)).send({ change, reason: "Count" });
    const tooFar = await adjust(-3);
    expect(tooFar.status).toBe(422);
    expect(tooFar.body.error.code).toBe("stock_below_reserved");
    const ok = await adjust(-2);
    expect(ok.body.stock).toMatchObject({ on_hand: 2, reserved: 2, available: 0, state: "out" });
    const moves = await request(app).get(`/merchant/parts/products/${p.body.id}/stock-movements`).set(bearer(s.token));
    expect(moves.body.data.map((m: { on_hand_change: number }) => m.on_hand_change)).toEqual([-2, 4]);

    const list = await request(app).get("/merchant/parts/products?stock=out").set(bearer(s.token));
    expect(list.body.data.map((x: { id: string }) => x.id)).toEqual([p.body.id]);
    expect(list.body.counts.out_of_stock).toBe(1);
  });
});

describe("list filters (Phase 7 M7a)", () => {
  it("with_cral lists pending and review; low and out leave out removed products, as the counts do", async () => {
    const c = await catalogue();
    const s = await seller();
    const make = async (stock: number) =>
      (await request(app).post("/merchant/parts/products").set(bearer(s.token)).send(body(s.outletId, c.leaf, c.modelId, { stock_on_hand: stock }))).body
        .id as string;
    const pending = await make(5);
    const review = await make(5);
    const draft = await make(5);
    const outLive = await make(0);
    const outRemoved = await make(0);
    const lowLive = await make(1);
    const lowRemoved = await make(1);
    // As if the product had moved on (PT5 review, Ops take-down).
    await db("parts_products").whereIn("id", [pending]).update({ status: "pending" });
    await db("parts_products").whereIn("id", [review]).update({ status: "review" });
    await db("parts_products").whereIn("id", [outLive, lowLive]).update({ status: "live", live_at: new Date() });
    await db("parts_products").whereIn("id", [outRemoved, lowRemoved]).update({ status: "removed" });

    const ids = async (qs: string) => {
      const res = await request(app).get(`/merchant/parts/products?${qs}`).set(bearer(s.token));
      expect(res.status).toBe(200);
      return { ids: (res.body.data as { id: string }[]).map((x) => x.id).sort(), counts: res.body.counts };
    };

    const withCral = await ids("status=with_cral");
    expect(withCral.ids).toEqual([pending, review].sort());
    expect(withCral.counts.with_cral).toBe(2);
    expect(withCral.ids).not.toContain(draft);

    const out = await ids("stock=out");
    expect(out.ids).toEqual([outLive]);
    expect(out.counts.out_of_stock).toBe(1);

    const low = await ids("stock=low");
    expect(low.ids).toEqual([lowLive]);
    expect(low.counts.low_stock).toBe(1);

    // A removed product still lists under All and under its own status.
    expect((await ids("status=all")).ids).toContain(outRemoved);
    expect((await ids("status=removed")).ids).toEqual([outRemoved, lowRemoved].sort());

    const bad = await request(app).get("/merchant/parts/products?status=with_ops").set(bearer(s.token));
    expect(bad.status).toBe(422);
  });
});

describe("delivery fees and price preview", () => {
  it("sets a parts shop's fees; a garage has none", async () => {
    const s = await seller();
    const res = await request(app)
      .put(`/merchant/outlets/${s.outletId}/delivery-fees`)
      .set(bearer(s.token))
      .send({ delivery_in_county: { amount: 30_000, currency: "KES" }, delivery_elsewhere: null });
    expect(res.status).toBe(200);
    expect(res.body.delivery_fees).toEqual({ in_county: { amount: 30_000, currency: "KES" }, elsewhere: null });

    const g = await seller({ kind: "garage" });
    const bad = await request(app)
      .put(`/merchant/outlets/${g.outletId}/delivery-fees`)
      .set(bearer(g.token))
      .send({ delivery_in_county: null, delivery_elsewhere: null });
    expect(bad.status).toBe(422);
  });

  it("previews take-home in shillings only", async () => {
    const s = await seller();
    const res = await request(app).post("/merchant/parts/price-preview").set(bearer(s.token)).send({ price: { amount: 100_000, currency: "KES" } });
    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual(["price", "take_home"]);
    expect(res.body.take_home.amount).toBeLessThanOrEqual(100_000);
  });
});
