import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { ulid } from "ulid";
import { createApp } from "../../../app.js";
import { db } from "../../../db/client.js";
import { generateId } from "../../../lib/ids.js";
import { createTestAdmin, createVerifiedTestUser } from "../../../test/helpers.js";
import { handleCallback } from "../../payments/service.js";
import { assertListingFeePaid, lapseUnpaidPurchases, type BoostPackages } from "../boosts.js";

/**
 * Listing fees and paid boosts (Phase 6 CS4). A boost is bought by M-Pesa
 * for a live car; only the settled payment creates the boost, which puts
 * the car in the buy pages' "Boosted" strip with `boosted: true`; a second
 * boost starts when the first ends. Unpaid purchases lapse and never lock
 * the seller. With a listing fee set, a listing goes to CRAL only once its
 * fee is paid. Nothing is offered while the prices aren't agreed.
 */

const app = createApp();
const userIds: string[] = [];
const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
const idem = () => ({ "Idempotency-Key": `bst-${ulid()}` });
const saved: Record<string, unknown> = {};

const PACKAGES: BoostPackages = { agreed: true, packages: [{ days: 7, price_amount: 1_000_00 }, { days: 14, price_amount: 1_800_00 }] };
const setSetting = (key: string, value: unknown) =>
  db("platform_settings").insert({ key, value: JSON.stringify(value) }).onConflict("key").merge();

beforeAll(async () => {
  for (const key of ["sales.boost_packages"]) saved[key] = (await db("platform_settings").where({ key }).first())?.value;
  await setSetting("sales.boost_packages", PACKAGES);
});

afterAll(async () => {
  for (const [key, value] of Object.entries(saved)) if (value !== undefined) await setSetting(key, value);
  if (userIds.length) {
    const merchants = db("merchants").whereIn("user_id", userIds).select("id");
    const invoiceIds = db("invoices").whereIn("merchant_id", merchants).select("id");
    await db("payment_requests").whereIn("invoice_id", invoiceIds).delete();
    await db("users").whereIn("id", userIds).delete();
  }
  await db.destroy();
});

async function seller() {
  const u = await createVerifiedTestUser();
  userIds.push(u.userId);
  const phone = `+25471${String(Date.now() % 10_000_000).padStart(7, "0")}`;
  await db("users").where({ id: u.userId }).update({ full_name: "Jane Wairimu", phone, phone_verified: true });
  const merchantId = generateId("merchant");
  await db("merchants").insert({
    id: merchantId, user_id: u.userId, owner_type: "individual", first_name: "Jane", surname: "Wairimu",
    payout_method: "mpesa", payout_same: true, onboarding_step: 5, onboarding_max_step: 5, onboarding_screen: "done",
    onboarding_submitted: true, approved_at: new Date(),
  });
  return { ...u, phone, merchantId };
}

async function listing(merchantId: string, status = "live", make = "Toyota") {
  const id = generateId("saleListing");
  await db("sale_listings").insert({
    id, merchant_id: merchantId, ref: `S-BST-${ulid().slice(-6)}`, body_type: "sedan", make, model: "Axio",
    year: 2016, registration: `KZB ${ulid().slice(-4)}`, mileage_km: 90000, transmission: "automatic", fuel: "petrol",
    import_status: "locally_used", accident_history: "none", known_faults: "None known", encumbered: false,
    asking_price_amount: 1_200_000_00, asking_price_currency: "KES", county: "Nairobi", viewing_area: "Kilimani",
    status, ...(status === "live" ? { live_at: new Date() } : {}),
  });
  return id;
}

const buy = (token: string, listingId: string, days: number, phone: string) =>
  request(app).post(`/merchant/sale-listings/${listingId}/boost`).set(bearer(token)).set(idem()).send({ days, phone });

async function settle(invoiceId: string) {
  const pr = await db("payment_requests").where({ invoice_id: invoiceId }).orderBy("created_at", "desc").first();
  await handleCallback(
    { reference: pr.provider_request_id, succeeded: true, receipt: `R${ulid().slice(-8)}`, amountShillings: Math.round(pr.amount_amount / 100) },
    { ip: null, requestId: null },
  );
}

describe("boosts", () => {
  it("is bought by M-Pesa; only the settled payment boosts the car, and a second one queues after the first", async () => {
    const s = await seller();
    const make = `Boostmake${ulid().slice(-5)}`;
    const id = await listing(s.merchantId, "live", make);

    const first = await buy(s.accessToken, id, 7, s.phone);
    expect(first.status).toBe(202);
    expect(first.body.invoice_id).toMatch(/^inv_/);
    const inv = await db("invoices").where({ id: first.body.invoice_id }).first();
    expect(inv).toMatchObject({ kind: "boost", status: "open", boost_days: 7 });
    expect(Number(inv.amount_amount)).toBe(1_000_00);

    // Not boosted before the money lands.
    expect((await request(app).get(`/sale-listings/${id}`)).body.boosted).toBe(false);
    expect(await db("sale_boosts").where({ sale_listing_id: id })).toHaveLength(0);

    await settle(inv.id);
    expect((await db("invoices").where({ id: inv.id }).first()).status).toBe("paid");
    const [b1] = await db("sale_boosts").where({ sale_listing_id: id });
    expect(b1.id).toMatch(/^sbo_/);
    expect(new Date(b1.ends_at).getTime() - new Date(b1.starts_at).getTime()).toBe(7 * 86_400_000);
    expect(await db("audit_log").where({ entity_id: id, action: "sale_listing.boosted" })).toHaveLength(1);

    expect((await request(app).get(`/sale-listings/${id}`)).body.boosted).toBe(true);
    const page = await request(app).get(`/sale-listings?make=${make}`);
    expect(page.body.boosted.map((r: { id: string }) => r.id)).toEqual([id]);
    expect(page.body.data[0]).toMatchObject({ id, boosted: true });
    const mine = await request(app).get(`/merchant/sale-listings/${id}`).set(bearer(s.accessToken));
    expect(mine.body.boosted_until).toBe(new Date(b1.ends_at).toISOString());

    // A second boost starts when the first ends.
    const second = await buy(s.accessToken, id, 14, s.phone);
    await settle(second.body.invoice_id);
    const b2 = await db("sale_boosts").where({ invoice_id: second.body.invoice_id }).first();
    expect(new Date(b2.starts_at).toISOString()).toBe(new Date(b1.ends_at).toISOString());
  });

  it("refuses a car that isn't live, an unknown package, and anything while prices aren't agreed", async () => {
    const s = await seller();
    const draft = await listing(s.merchantId, "draft");
    expect((await buy(s.accessToken, draft, 7, s.phone)).body.error.code).toBe("sale_listing_not_live");
    const live = await listing(s.merchantId);
    expect((await buy(s.accessToken, live, 9, s.phone)).body.error.code).toBe("boost_package_unknown");
    const other = await seller();
    expect((await buy(other.accessToken, live, 7, other.phone)).status).toBe(404);
    await setSetting("sales.boost_packages", { ...PACKAGES, agreed: false });
    try {
      expect((await buy(s.accessToken, live, 7, s.phone)).body.error.code).toBe("boosts_unavailable");
      expect((await request(app).get("/merchant/sale-fees").set(bearer(s.accessToken))).body.boost_packages).toBeNull();
    } finally {
      await setSetting("sales.boost_packages", PACKAGES);
    }
    expect((await request(app).get("/merchant/sale-fees").set(bearer(s.accessToken))).body.boost_packages).toEqual([
      { days: 7, price: { amount: 1_000_00, currency: "KES" } },
      { days: 14, price: { amount: 1_800_00, currency: "KES" } },
    ]);
  });

  it("lets an unpaid boost lapse without locking the seller", async () => {
    const s = await seller();
    const live = await listing(s.merchantId);
    const res = await buy(s.accessToken, live, 7, s.phone);
    await db("invoices").where({ id: res.body.invoice_id }).update({ due_at: new Date(Date.now() - 60_000) });
    // Not an overdue sale fee: the seller's cars stay up.
    expect((await request(app).get(`/sale-listings/${live}`)).status).toBe(200);
    await lapseUnpaidPurchases();
    expect((await db("invoices").where({ id: res.body.invoice_id }).first()).status).toBe("void");
    // Money that still lands buys it.
    await settle(res.body.invoice_id);
    expect((await db("invoices").where({ id: res.body.invoice_id }).first()).status).toBe("paid");
    expect(await db("sale_boosts").where({ invoice_id: res.body.invoice_id })).toHaveLength(1);
  });

  it("lets only the owner role set the prices and the listing fee", async () => {
    const reviewer = await createTestAdmin("admin_reviewer", ["sales"]);
    const owner = await createTestAdmin("admin_super");
    expect((await request(app).get("/admin/settings/sale-boost-packages").set(bearer(reviewer.token))).body.agreed).toBe(true);
    expect((await request(app).put("/admin/settings/sale-boost-packages").set(bearer(reviewer.token)).send(PACKAGES)).status).toBe(403);
    expect((await request(app).put("/admin/settings/sale-boost-packages").set(bearer(owner.token)).send(PACKAGES)).status).toBe(200);
    expect(
      (await request(app).put("/admin/settings/sale-boost-packages").set(bearer(owner.token)).send({ agreed: true, packages: [{ days: 7, price_amount: 1_000_00 }, { days: 7, price_amount: 2_000_00 }] })).status,
    ).toBe(422);
    const before = (await request(app).get("/admin/settings/sale-listing-fee").set(bearer(reviewer.token))).body.amount.amount as number;
    expect((await request(app).put("/admin/settings/sale-listing-fee").set(bearer(owner.token)).send({ amount: 50 })).status).toBe(422);
    const put = await request(app).put("/admin/settings/sale-listing-fee").set(bearer(owner.token)).send({ amount: before });
    expect(put.status).toBe(200);
    expect(await db("audit_log").where({ actor_id: owner.adminId, action: "settings.sale_listing_fee_updated" })).toHaveLength(1);
  });
});

describe("the listing fee", () => {
  it("when set, a listing goes to CRAL only once its fee is paid, and only once", async () => {
    // The gate is called with a fee here: flipping the shared setting would
    // race other suites' submits. With the setting at 0 (off) the submit
    // route sends a listing straight through, as the sale-listing tests show.
    const s = await seller();
    const id = await listing(s.merchantId, "draft");
    const row = await db("sale_listings").where({ id }).first();
    const gate = () => assertListingFeePaid(row, 500_00);

    await expect(gate()).rejects.toMatchObject({ code: "listing_fee_due" });
    await expect(gate()).rejects.toThrow(/KES 500/);
    expect(await db("invoices").where({ sale_listing_id: id, kind: "listing_fee" })).toHaveLength(1);

    const fees = await request(app).get("/merchant/sale-fees").set(bearer(s.accessToken));
    const inv = fees.body.data.find((r: { kind: string }) => r.kind === "listing_fee");
    expect(inv).toMatchObject({ status: "open", amount: { amount: 500_00 }, sale_listing_id: id });

    expect((await request(app).post(`/merchant/sale-fees/${inv.id}/pay`).set(bearer(s.accessToken)).set(idem()).send({ phone: s.phone })).status).toBe(202);
    await settle(inv.id);
    await expect(gate()).resolves.toBeUndefined();
  });
});
