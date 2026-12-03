import { afterAll, describe, expect, it } from "vitest";
import request from "supertest";
import { ulid } from "ulid";
import { createApp } from "../../../app.js";
import { db } from "../../../db/client.js";
import { generateId } from "../../../lib/ids.js";
import { createVerifiedTestUser, testJpeg, testPdf } from "../../../test/helpers.js";

/**
 * The buyer's public reads (Phase 6 CS3b). Only `live` listings of an
 * approved merchant show; the plate, logbook, surname and reviewer note
 * never do; filters, price sort and cursor paging hold; the sitemap lists
 * the same set.
 */

const app = createApp();
const userIds: string[] = [];
// Every listing here carries this make, so the shared test database's
// other rows (and seed data) never leak into the counts.
const MAKE = `Zx${ulid().slice(-6)}`;

afterAll(async () => {
  if (userIds.length) await db("users").whereIn("id", userIds).delete();
  await db.destroy();
});

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

async function newMerchant(opts: { approved?: boolean; company?: boolean } = {}) {
  const owner = await createVerifiedTestUser();
  userIds.push(owner.userId);
  const merchantId = generateId("merchant");
  await db("merchants").insert({
    id: merchantId,
    user_id: owner.userId,
    owner_type: opts.company ? "company" : "individual",
    first_name: "Wanjiru",
    surname: "Secretsurname",
    ...(opts.company ? { company_name: "Kilele Motors Ltd", trading_name: "Kilele Motors" } : {}),
    payout_method: "mpesa",
    payout_same: true,
    onboarding_step: 5,
    onboarding_max_step: 5,
    onboarding_screen: "done",
    onboarding_submitted: true,
    ...(opts.approved === false ? {} : { approved_at: new Date() }),
  });
  return { token: owner.accessToken, merchantId };
}

let plateSeq = 0;
const plate = () => `KZP ${String(100 + (plateSeq++ % 900))}${String.fromCharCode(65 + (Date.now() % 26))}`;

async function listing(
  m: { token: string },
  over: Record<string, unknown> = {},
  status = "live",
): Promise<string> {
  const res = await request(app)
    .post("/merchant/sale-listings")
    .set(bearer(m.token))
    .send({
      body_type: "suv",
      make: MAKE,
      model: "Prado TX",
      year: 2016,
      registration: plate(),
      mileage_km: 98000,
      transmission: "automatic",
      fuel: "diesel",
      import_status: "foreign_used",
      accident_history: "none",
      known_faults: "None known",
      encumbered: false,
      asking_price: { amount: 2_000_000_00, currency: "KES" },
      county: "Nairobi",
      viewing_area: "Westlands",
      ...over,
    });
  expect(res.status).toBe(201);
  const id = res.body.id as string;
  for (const kind of ["photo", "photo", "logbook"] as const) {
    const up = await request(app)
      .post(`/merchant/sale-listings/${id}/files`)
      .set(bearer(m.token))
      .field("kind", kind)
      .attach("file", kind === "photo" ? testJpeg(kind) : testPdf(kind), {
        filename: kind === "photo" ? "car.jpg" : "logbook.pdf",
        contentType: kind === "photo" ? "image/jpeg" : "application/pdf",
      });
    expect(up.status).toBe(200);
  }
  await db("sale_listings")
    .where({ id })
    .update({ status, reviewer_note: "Ops only", live_at: status === "live" ? new Date() : null });
  return id;
}

const list = (q: Record<string, string | number> = {}, make = MAKE) =>
  request(app).get("/sale-listings").query({ make, ...q });

describe("public sale listings", () => {
  it("lists only live listings of approved merchants, with no plate, surname or logbook", async () => {
    const m = await newMerchant();
    const unapproved = await newMerchant({ approved: false });
    const live = await listing(m);
    const paused = await listing(m, {}, "paused");
    const pending = await listing(m, {}, "pending");
    const hidden = await listing(unapproved);

    const res = await list();
    expect(res.status).toBe(200);
    const ids = res.body.data.map((r: { id: string }) => r.id);
    expect(ids).toContain(live);
    for (const id of [paused, pending, hidden]) expect(ids).not.toContain(id);

    const body = JSON.stringify(res.body);
    expect(body).not.toMatch(/KZP/);
    expect(body).not.toMatch(/Secretsurname/);
    expect(body).not.toMatch(/Ops only/);
    expect(body).not.toMatch(/logbook/i);
    const row = res.body.data.find((r: { id: string }) => r.id === live);
    expect(row.seller).toEqual({ name: "Wanjiru", kind: "individual" });
    expect(row.asking_price).toEqual({ amount: 2_000_000_00, currency: "KES" });
    expect(row.photo_url).toMatch(new RegExp(`^/sale-listings/${live}/photos/slf_`));

    for (const id of [paused, pending, hidden]) {
      expect((await request(app).get(`/sale-listings/${id}`)).status).toBe(404);
    }
  });

  it("shows a dealer by trading name and the detail with declared facts but not the plate", async () => {
    const m = await newMerchant({ company: true });
    const id = await listing(m, { encumbered: true, known_faults: "AC weak" });
    const res = await request(app).get(`/sale-listings/${id}`);
    expect(res.status).toBe(200);
    expect(res.body.seller).toEqual({ name: "Kilele Motors", kind: "dealer" });
    expect(res.body.encumbered).toBe(true);
    expect(res.body.known_faults).toBe("AC weak");
    expect(res.body.photo_urls).toHaveLength(2);
    expect(res.body).not.toHaveProperty("registration");
    expect(res.body).not.toHaveProperty("logbook");
    expect(res.body).not.toHaveProperty("reviewer_note");
  });

  it("serves a photo but never the logbook through the public route", async () => {
    const m = await newMerchant();
    const id = await listing(m);
    const files = await db("sale_listing_files").where({ sale_listing_id: id });
    const photo = files.find((f) => f.kind === "photo");
    const logbook = files.find((f) => f.kind === "logbook");
    expect((await request(app).get(`/sale-listings/${id}/photos/${photo.id}`)).status).toBe(200);
    expect((await request(app).get(`/sale-listings/${id}/photos/${logbook.id}`)).status).toBe(404);

    await db("sale_listings").where({ id }).update({ status: "paused" });
    expect((await request(app).get(`/sale-listings/${id}/photos/${photo.id}`)).status).toBe(404);
  });

  it("filters by price, county and gearbox, sorts by price and pages by cursor", async () => {
    // Its own make: the other tests' Nairobi listings would join the pages.
    const make = `${MAKE}p`;
    const m = await newMerchant();
    const prices = [900_000, 1_500_000, 3_000_000, 4_500_000, 8_000_000];
    for (const p of prices) await listing(m, { make, asking_price: { amount: p * 100, currency: "KES" } });
    await listing(m, { make, county: "Kisumu", transmission: "manual", asking_price: { amount: 700_000_00, currency: "KES" } });

    const band = await list({ price_min: 1_000_000_00, price_max: 5_000_000_00 }, make);
    const bandPrices = band.body.data.map((r: { asking_price: { amount: number } }) => r.asking_price.amount / 100);
    expect(bandPrices.every((p: number) => p >= 1_000_000 && p <= 5_000_000)).toBe(true);

    const kisumu = await list({ county: "kisumu", transmission: "manual" }, make);
    expect(kisumu.body.data).toHaveLength(1);

    const seen: number[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < 10; i++) {
      const page = await list({ sort: "price_asc", limit: 2, county: "Nairobi", ...(cursor ? { cursor } : {}) }, make);
      expect(page.status).toBe(200);
      seen.push(...page.body.data.map((r: { asking_price: { amount: number } }) => r.asking_price.amount / 100));
      if (!page.body.has_more) break;
      cursor = page.body.next_cursor;
    }
    expect(seen).toEqual(prices);

    const desc = await list({ sort: "price_desc", county: "Nairobi" }, make);
    expect(desc.body.data[0].asking_price.amount).toBe(8_000_000_00);
  });

  it("counts live listings by make and county for the filters", async () => {
    const m = await newMerchant();
    await listing(m, { county: "Nakuru" });
    await listing(m, { county: "Nakuru" }, "sold");
    const res = await request(app).get("/sale-listings/facets");
    expect(res.status).toBe(200);
    expect(res.body.total).toBeGreaterThan(0);
    expect(res.body.from_price.currency).toBe("KES");
    const make = res.body.makes.find((r: { make: string }) => r.make === MAKE);
    expect(make.count).toBeGreaterThanOrEqual(1);
  });

  it("lists live sale listings in the sitemap under /buy, and not paused ones", async () => {
    const m = await newMerchant();
    const live = await listing(m);
    const paused = await listing(m, {}, "paused");
    const res = await request(app).get("/sitemap.xml");
    expect(res.status).toBe(200);
    expect(res.text).toContain(`/buy</loc>`);
    expect(res.text).toContain(`/buy/${live}</loc>`);
    expect(res.text).not.toContain(`/buy/${paused}</loc>`);
  });
});
