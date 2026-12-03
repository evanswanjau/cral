import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { ulid } from "ulid";
import { createApp } from "../../../app.js";
import { db } from "../../../db/client.js";
import { generateId } from "../../../lib/ids.js";
import { createVerifiedTestUser } from "../../../test/helpers.js";

/**
 * The parts store, customer side (Phase 5 PT6): only live products of
 * live shops of approved, unpaused sellers are public; search by words or
 * an exact part number; fits by model and year (universal always fits);
 * category by slug; stock; cursor paging; no private field leaks.
 */

const app = createApp();
const userIds: string[] = [];
const merchantIds: string[] = [];
const outletIds: string[] = [];
const categoryIds: string[] = [];
const makeIds: string[] = [];
const T = ulid().slice(-6).toLowerCase();

let leaf = "";
let topSlug = "";
let modelId = "";
let otherModelId = "";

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

beforeAll(async () => {
  const top = generateId("partCategory");
  leaf = generateId("partCategory");
  categoryIds.push(top, leaf);
  topSlug = `filters-${T}`;
  await db("part_categories").insert({ id: top, name: `Filters ${T}`, slug: topSlug });
  await db("part_categories").insert({ id: leaf, parent_id: top, name: `Oil filters ${T}`, slug: `oil-filters-${T}` });
  const makeId = generateId("vehicleMake");
  makeIds.push(makeId);
  modelId = generateId("vehicleModel");
  otherModelId = generateId("vehicleModel");
  await db("vehicle_makes").insert({ id: makeId, name: `Make ${T}` });
  await db("vehicle_models").insert([
    { id: modelId, make_id: makeId, name: "Fielder" },
    { id: otherModelId, make_id: makeId, name: "Axio" },
  ]);
});

async function seller(opts: { approved?: boolean; outlet?: string; paused?: boolean; county?: string } = {}) {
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
    parts_paused_at: opts.paused ? new Date() : null,
  });
  const outletId = generateId("outlet");
  outletIds.push(outletId);
  await db("outlets").insert({
    id: outletId,
    merchant_id: merchantId,
    kind: "parts",
    name: `Shop ${T}`,
    address: "Kirinyaga Road",
    county: opts.county ?? "Nairobi",
    opening_hours: "Mon to Sat",
    service_types: [],
    status: opts.outlet ?? "live",
    delivery_in_county_amount: 25_000,
    delivery_in_county_currency: "KES",
  });
  return { merchantId, outletId };
}

async function product(s: { merchantId: string; outletId: string }, extra: Record<string, unknown> = {}, fits: [string, number, number][] = []) {
  const id = generateId("partsProduct");
  await db("parts_products").insert({
    id,
    merchant_id: s.merchantId,
    outlet_id: s.outletId,
    category_id: leaf,
    title: `Oil filter ${T}`,
    description: "Spin-on oil filter, boxed.",
    condition: "new_aftermarket",
    price_amount: 90_000,
    price_currency: "KES",
    oem_numbers: [`90915YZZE1${T.toUpperCase()}`],
    stock_on_hand: 5,
    status: "live",
    live_at: new Date(),
    ...extra,
  });
  for (const [m, from, to] of fits) {
    const make = (await db("vehicle_models").where({ id: m }).select("make_id").first()) as { make_id: string };
    await db("parts_product_fitments").insert({ id: generateId("partsFitment"), product_id: id, make_id: make.make_id, model_id: m, year_from: from, year_to: to });
  }
  return id;
}

const search = (qs: Record<string, string>) => request(app).get(`/parts/products?${new URLSearchParams({ category: topSlug, limit: "50", ...qs })}`);
const ids = (res: { body: { data: { id: string }[] } }) => res.body.data.map((d) => d.id);

describe("what is public", () => {
  it("shows only live products of live shops of approved, unpaused sellers", async () => {
    const ok = await seller();
    const shown = await product(ok, {}, [[modelId, 2007, 2012]]);
    const draft = await product(ok, { status: "draft", live_at: null });
    const notApproved = await product(await seller({ approved: false }));
    const shopNotLive = await product(await seller({ outlet: "paused" }));
    const paused = await product(await seller({ paused: true }));
    const res = await search({});
    expect(res.status).toBe(200);
    const got = ids(res);
    expect(got).toContain(shown);
    for (const hidden of [draft, notApproved, shopNotLive, paused]) expect(got).not.toContain(hidden);
    for (const hidden of [draft, notApproved, shopNotLive, paused]) {
      expect((await request(app).get(`/parts/products/${hidden}`)).status).toBe(404);
    }
  });

  it("the product page shows the shop, fees and fits, never private fields", async () => {
    const s = await seller();
    const id = await product(s, { sku: "SKU-1" }, [[modelId, 2007, 2012]]);
    const res = await request(app).get(`/parts/products/${id}`);
    expect(res.status).toBe(200);
    expect(res.body.shop).toMatchObject({ name: `Shop ${T}`, county: "Nairobi", delivery_in_county: { amount: 25_000 }, delivery_elsewhere: null });
    expect(res.body.fitments[0]).toMatchObject({ model: "Fielder", year_from: 2007, year_to: 2012 });
    expect(res.body.available).toBe(5);
    const text = JSON.stringify(res.body);
    for (const leak of ["phone", "email", "commission", "reviewer_note", "merchant_id", "stock_reserved", "take_home"]) {
      expect(text).not.toContain(leak);
    }
  });
});

describe("search and filters", () => {
  it("finds by words and by an exact part number", async () => {
    const s = await seller();
    const id = await product(s, { title: `Brake booster ${T}` });
    expect(ids(await search({ q: `booster ${T}` }))).toEqual([id]);
    expect(ids(await search({ q: `90915-YZZE1-${T}` }))).toContain(id);
  });

  it("fits by model and year; universal parts always fit", async () => {
    const s = await seller();
    const fielder = await product(s, {}, [[modelId, 2007, 2012]]);
    const axio = await product(s, {}, [[otherModelId, 2007, 2012]]);
    const universal = await product(s, { universal_fit: true });
    const res = ids(await search({ model_id: modelId, year: "2010" }));
    expect(res).toContain(fielder);
    expect(res).toContain(universal);
    expect(res).not.toContain(axio);
    expect(ids(await search({ model_id: modelId, year: "2015" }))).not.toContain(fielder);
  });

  it("hides out-of-stock unless asked, filters condition, county and price, and sorts by price", async () => {
    const s = await seller();
    const far = await seller({ county: "Mombasa" });
    const out = await product(s, { stock_on_hand: 2, stock_reserved: 2 });
    const used = await product(s, { condition: "used", price_amount: 50_000 });
    const pricey = await product(s, { price_amount: 500_000 });
    const coast = await product(far);
    expect(ids(await search({}))).not.toContain(out);
    expect(ids(await search({ in_stock: "false" }))).toContain(out);
    expect(ids(await search({ condition: "used" }))).toEqual([used]);
    expect(ids(await search({ county: "Mombasa" }))).toEqual([coast]);
    expect(ids(await search({ max_price: "60000" }))).toEqual([used]);
    const asc = ids(await search({ sort: "price_asc" }));
    expect(asc.indexOf(used)).toBeLessThan(asc.indexOf(pricey));
  });

  it("pages by cursor", async () => {
    const s = await seller();
    for (let i = 0; i < 3; i++) await product(s, { title: `Pager ${T} ${i}` });
    const first = await search({ q: `Pager ${T}`, limit: "2" });
    expect(first.body.data).toHaveLength(2);
    expect(first.body.has_more).toBe(true);
    const second = await search({ q: `Pager ${T}`, limit: "2", cursor: first.body.next_cursor });
    expect(second.body.data).toHaveLength(1);
    expect(new Set([...ids(first), ...ids(second)]).size).toBe(3);
  });
});
