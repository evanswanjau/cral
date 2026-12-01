import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { ulid } from "ulid";
import { createApp } from "../../../app.js";
import { db } from "../../../db/client.js";
import { generateId } from "../../../lib/ids.js";
import { createVerifiedTestUser } from "../../../test/helpers.js";
import { parseCsv } from "../tools.js";

/**
 * A parts seller's tools (Phase 5 PT9): low-stock alerts once per
 * crossing, the overview counted from real rows, and the CSV import
 * (preview with every row's errors; commit all or nothing; new rows are
 * drafts, known SKUs update price and stock with a movement).
 */

const app = createApp();
const userIds: string[] = [];
const merchantIds: string[] = [];
const outletIds: string[] = [];
const categoryIds: string[] = [];
const makeIds: string[] = [];
const T = ulid().slice(-6).toLowerCase();
let leafSlug = "";
let makeName = "";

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
  const leaf = generateId("partCategory");
  categoryIds.push(top, leaf);
  leafSlug = `wipers-${T}`;
  await db("part_categories").insert({ id: top, name: `Service ${T}`, slug: `service-${T}` });
  await db("part_categories").insert({ id: leaf, parent_id: top, name: `Wipers ${T}`, slug: leafSlug });
  const makeId = generateId("vehicleMake");
  makeIds.push(makeId);
  makeName = `Make${T}`;
  await db("vehicle_makes").insert({ id: makeId, name: makeName });
  await db("vehicle_models").insert({ id: generateId("vehicleModel"), make_id: makeId, name: "Fielder" });
});

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

async function seller() {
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
  return { token: owner.accessToken, merchantId, outletId };
}

async function product(s: { merchantId: string; outletId: string }, extra: Record<string, unknown> = {}) {
  const id = generateId("partsProduct");
  const leaf = (await db("part_categories").where({ slug: leafSlug }).first("id")) as { id: string };
  await db("parts_products").insert({
    id,
    merchant_id: s.merchantId,
    outlet_id: s.outletId,
    category_id: leaf.id,
    title: `Wiper ${T}`,
    description: "A pair of wiper blades.",
    condition: "new_aftermarket",
    price_amount: 80_000,
    price_currency: "KES",
    universal_fit: true,
    stock_on_hand: 5,
    low_stock_threshold: 2,
    status: "live",
    live_at: new Date(),
    ...extra,
  });
  return id;
}

describe("low-stock alerts", () => {
  it("tells the seller once on going low, once on running out, and again after a refill", async () => {
    const s = await seller();
    const p = await product(s);
    const adjust = (change: number) => request(app).post(`/merchant/parts/products/${p}/stock`).set(bearer(s.token)).send({ change, reason: "Count" });
    const alerts = async () => (await db("notifications").where({ merchant_id: s.merchantId, subject_id: p }).orderBy("created_at")).map((n: { title: string }) => n.title);
    await adjust(-3); // 2 left: low
    await adjust(-1); // 1 left: still low, no second alert
    expect(await alerts()).toEqual([`Wiper ${T} is running low`]);
    await adjust(-1); // out
    expect((await alerts()).at(-1)).toBe(`Wiper ${T} is out of stock`);
    await adjust(10); // back above: resets, tells nobody
    await adjust(-9); // 1 left: low again
    expect((await alerts()).filter((t) => t.endsWith("running low"))).toHaveLength(2);
  });
});

describe("overview", () => {
  it("counts products by status and stock from real rows, with take-home in shillings only", async () => {
    const s = await seller();
    await product(s);
    await product(s, { stock_on_hand: 0 });
    await product(s, { status: "draft", live_at: null });
    const res = await request(app).get("/merchant/parts/overview").set(bearer(s.token));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ orders_to_send: 0, open_problems: 0, out_of_stock: 1, products_by_status: { live: 2, draft: 1 } });
    expect(res.body.take_home_this_month).toEqual({ amount: 0, currency: "KES" });
    expect(JSON.stringify(res.body)).not.toMatch(/commission|rate/i);
  });
});

describe("CSV import", () => {
  it("parses quotes and commas", () => {
    expect(parseCsv('a,b\n"x, y","say ""hi"""\r\n')).toEqual([
      ["a", "b"],
      ["x, y", 'say "hi"'],
    ]);
  });

  it("previews every row, refuses to commit with errors, then creates drafts and updates by SKU", async () => {
    const s = await seller();
    const existing = await product(s, { sku: `W-${T}` });
    const header = "sku,title,category,condition,price_kes,stock,brand,description,oem_numbers,fits,shop,low_stock_threshold";
    const good = `NEW-${T},Front wiper blade,${leafSlug},aftermarket,900,4,Bosch,"Front blade, 24 inch",85222-12345,${makeName}|Fielder|2007-2012,,3`;
    const update = `W-${T},,,,950,12,,,,,,`;
    const bad = `BAD-${T},X,nowhere,shiny,abc,-1,,short,,Nope|Car|2010,,`;
    const preview = await request(app)
      .post("/merchant/parts/products/import")
      .set(bearer(s.token))
      .send({ csv: [header, good, update, bad].join("\n"), commit: false });
    expect(preview.status).toBe(200);
    expect(preview.body.counts).toEqual({ create: 1, update: 1, error: 1 });
    const badRow = preview.body.rows.find((r: { row: number }) => r.row === 4);
    expect(badRow.errors.length).toBeGreaterThan(3);

    const refused = await request(app)
      .post("/merchant/parts/products/import")
      .set(bearer(s.token))
      .send({ csv: [header, good, update, bad].join("\n"), commit: true });
    expect(refused.status).toBe(422);
    expect(await db("parts_products").where({ merchant_id: s.merchantId, sku: `NEW-${T}` }).first()).toBeUndefined();

    const done = await request(app)
      .post("/merchant/parts/products/import")
      .set(bearer(s.token))
      .send({ csv: [header, good, update].join("\n"), commit: true });
    expect(done.status).toBe(200);
    expect(done.body.committed).toBe(true);
    const created = await db("parts_products").where({ merchant_id: s.merchantId, sku: `NEW-${T}` }).first();
    expect(created).toMatchObject({ status: "draft", price_amount: 90_000, stock_on_hand: 4, condition: "new_aftermarket", oem_numbers: ["8522212345"] });
    expect(await db("parts_product_fitments").where({ product_id: created.id })).toHaveLength(1);
    const updated = await db("parts_products").where({ id: existing }).first();
    expect(updated).toMatchObject({ price_amount: 95_000, stock_on_hand: 12 });
    const move = await db("parts_stock_movements").where({ product_id: existing, reason: "CSV import" }).first();
    expect(move.on_hand_change).toBe(7);
  });
});
