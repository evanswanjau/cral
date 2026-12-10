import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { ulid } from "ulid";
import { INBOX_QUEUE_KEYS } from "@cral/types";
import { createApp } from "../../../app.js";
import { db } from "../../../db/client.js";
import { generateId } from "../../../lib/ids.js";
import { createTestAdmin, createVerifiedTestUser } from "../../../test/helpers.js";
import { countPending, listRenters } from "../../admin-renters/service.js";
import { countMerchantsWaiting, listMerchants } from "../../admin-merchants/service.js";
import { countStillOnboarding, listAgentMerchants } from "../../admin-agents/service.js";
import { countOpenSaleReports, listSaleReports } from "../../admin-sale-listings/service.js";
import { countOpenPartsReports, listPartsReports } from "../../admin-parts/service.js";
import { adminListRecords, countDisputedSaleRecords } from "../../sale-records/service.js";

/**
 * Phase 7 O1, redesign Review focus 5: the Ops Inbox. Each role gets only
 * the queues its own pages open (scoped before anything is counted), every
 * count is a real query on the queue's own "open" rule, and the answer is
 * counts and times only. The test DB is shared with parallel suites, so
 * global counts are checked as bounds and parity, never as exact numbers;
 * a sales agent's own count is exact (a fresh agent owns every row).
 */

const app = createApp();
const userIds: string[] = [];
const merchantIds: string[] = [];
const adminIds: string[] = [];
const saleListingIds: string[] = [];
const partsProductIds: string[] = [];
const outletIds: string[] = [];
const categoryIds: string[] = [];

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

async function newAdmin(role: Parameters<typeof createTestAdmin>[0], queues: string[] = []) {
  const a = await createTestAdmin(role, queues);
  adminIds.push(a.adminId);
  return a;
}

async function inbox(token: string) {
  return request(app).get("/admin/inbox").set(bearer(token));
}

const keysOf = (body: { data: Array<{ key: string }> }) => body.data.map((r) => r.key);

/** Runs `read` until two reads agree, so a parallel suite's insert between two queries can't fail a parity check. */
async function settled<T>(read: () => Promise<T>): Promise<T> {
  let prev = JSON.stringify(await read());
  for (let i = 0; i < 5; i++) {
    const next = await read();
    if (JSON.stringify(next) === prev) return next;
    prev = JSON.stringify(next);
  }
  return read();
}

async function newMerchant(fields: Record<string, unknown> = {}): Promise<string> {
  const owner = await createVerifiedTestUser();
  userIds.push(owner.userId);
  const id = generateId("merchant");
  await db("merchants").insert({
    id,
    user_id: owner.userId,
    owner_type: "company",
    company_name: `Inbox Motors ${ulid().slice(-6)}`,
    first_name: "Inbox",
    surname: "Test",
    payout_method: "mpesa",
    payout_same: true,
    onboarding_step: 1,
    onboarding_max_step: 1,
    onboarding_screen: "details",
    onboarding_submitted: false,
    ...fields,
  });
  merchantIds.push(id);
  return id;
}

async function newVehicle(merchantId: string, status: string, submittedAt: Date): Promise<void> {
  await db("vehicles").insert({
    id: generateId("vehicle"),
    merchant_id: merchantId,
    type: "sedan",
    make: "Toyota",
    model: "Axio",
    year: "2016",
    registration: `KI${ulid().slice(-5).toUpperCase()}`,
    transmission: "Automatic",
    fuel: "Petrol",
    seats: 5,
    county: "Nairobi",
    daily_rate_amount: 400_000,
    daily_rate_currency: "KES",
    minimum_hire_days: 1,
    chauffeured: false,
    status,
    submitted_at: submittedAt,
  });
}

async function newRenter(docs: Array<{ kind: "national_id" | "driving_licence"; state: string }>): Promise<void> {
  const u = await createVerifiedTestUser();
  userIds.push(u.userId);
  for (const d of docs) {
    await db("documents").insert({
      id: generateId("document"),
      merchant_id: null,
      user_id: u.userId,
      vehicle_id: null,
      kind: d.kind,
      storage_key: `test/inbox/${u.userId}/${d.kind}`,
      original_name: `${d.kind}.pdf`,
      size_bytes: 100,
      content_type: "application/pdf",
      review_state: d.state,
    });
  }
}

// Recent times (an ancient one would skew every other suite's oldest).
// The decided vehicle is older than the open one: if decided rows were
// counted, the oldest could never be later than it.
const OPEN_AT = new Date(Date.now() - 60 * 60 * 1000);
const DECIDED_AT = new Date(OPEN_AT.getTime() - 60 * 60 * 1000);

// O2e: a disputed record's own creation, older again, so an oldest read
// from `created_at` instead of `disputed_at` would show.
const RECORD_CREATED_AT = new Date(DECIDED_AT.getTime() - 30 * 60 * 1000);
// Words that must never reach the Inbox payload.
const REPORT_DETAILS = `Inbox private details ${ulid().slice(-6)}`;
let saleRef = "";
let closedSaleReportId = "";
let closedPartsReportId = "";

async function newSaleListing(merchantId: string, status: string): Promise<{ id: string; ref: string }> {
  const id = generateId("saleListing");
  const ref = `S-IBX-${ulid().slice(-8)}`;
  await db("sale_listings").insert({
    id,
    merchant_id: merchantId,
    ref,
    body_type: "sedan",
    make: "Toyota",
    model: "Axio",
    year: 2016,
    registration: `KIB ${ulid().slice(-6)}`,
    mileage_km: 90000,
    transmission: "automatic",
    fuel: "petrol",
    import_status: "locally_used",
    accident_history: "none",
    known_faults: "None known",
    encumbered: false,
    asking_price_amount: 1_200_000_00,
    asking_price_currency: "KES",
    county: "Nairobi",
    viewing_area: "Kilimani",
    status,
    live_at: new Date(),
  });
  saleListingIds.push(id);
  return { id, ref };
}

async function newSaleRecord(listingId: string, merchantId: string, fields: Record<string, unknown>): Promise<void> {
  await db("sale_records").insert({
    id: generateId("saleRecord"),
    sale_listing_id: listingId,
    merchant_id: merchantId,
    source: "seller_marked",
    asking_price_amount: 1_200_000_00,
    asking_price_currency: "KES",
    listing_status_before: "live",
    ...fields,
  });
}

async function newPartsProduct(merchantId: string): Promise<string> {
  const outletId = generateId("outlet");
  outletIds.push(outletId);
  await db("outlets").insert({
    id: outletId,
    merchant_id: merchantId,
    kind: "parts",
    name: `Inbox Spares ${ulid().slice(-6)}`,
    address: "Kirinyaga Road",
    county: "Nairobi",
    opening_hours: "Mon to Sat",
    service_types: [],
    // Paused, so no public list picks it up; the counts don't read outlet status.
    status: "paused",
  });
  const categoryId = generateId("partCategory");
  categoryIds.push(categoryId);
  const t = ulid().slice(-8).toLowerCase();
  // Hidden, so it never shows in the public category tree.
  await db("part_categories").insert({ id: categoryId, name: `Inbox ${t}`, slug: `inbox-${t}`, status: "hidden" });
  const id = generateId("partsProduct");
  await db("parts_products").insert({
    id,
    merchant_id: merchantId,
    outlet_id: outletId,
    category_id: categoryId,
    title: "H4 headlight bulb",
    description: "Twin pack, boxed.",
    condition: "new_aftermarket",
    price_amount: 80_000,
    price_currency: "KES",
    status: "paused",
  });
  partsProductIds.push(id);
  return id;
}

let agentA: { adminId: string; token: string };
let agentB: { adminId: string; token: string };

beforeAll(async () => {
  const fleet = await newMerchant({ onboarding_submitted: true, approved_at: new Date() });
  await newVehicle(fleet, "pending", OPEN_AT);
  await newVehicle(fleet, "live", DECIDED_AT);

  // O2e. Each queue has a waiting row at OPEN_AT and a closed row at
  // DECIDED_AT (older), so a closed row counted would be the oldest.
  const seller = await newMerchant({ onboarding_submitted: true, approved_at: new Date() });
  // Paused, not live, so no public list in a parallel suite picks them up.
  const reported = await newSaleListing(seller, "paused");
  saleRef = reported.ref;
  await db("sale_listing_reports").insert([
    { id: generateId("saleListingReport"), sale_listing_id: reported.id, reason: "scam", details: REPORT_DETAILS, status: "open", created_at: OPEN_AT },
    {
      id: (closedSaleReportId = generateId("saleListingReport")),
      sale_listing_id: reported.id,
      reason: "other",
      status: "dismissed",
      handled_at: OPEN_AT,
      handled_note: "Checked, fine.",
      created_at: DECIDED_AT,
    },
  ]);
  // One record per listing that isn't dismissed, so two listings.
  const held = await newSaleListing(seller, "held");
  await newSaleRecord(held.id, seller, { status: "disputed", disputed_by: "seller", disputed_at: OPEN_AT, created_at: RECORD_CREATED_AT });
  const sold = await newSaleListing(seller, "sold");
  await newSaleRecord(sold.id, seller, { status: "recorded", created_at: DECIDED_AT });

  const product = await newPartsProduct(seller);
  await db("parts_product_reports").insert([
    { id: generateId("partsProductReport"), product_id: product, reason: "counterfeit", details: REPORT_DETAILS, status: "open", created_at: OPEN_AT },
    {
      id: (closedPartsReportId = generateId("partsProductReport")),
      product_id: product,
      reason: "other",
      status: "dismissed",
      handled_at: OPEN_AT,
      handled_note: "Checked, fine.",
      created_at: DECIDED_AT,
    },
  ]);

  // Renters: waiting paper (pending), cleared ID (verified), ID missing
  // with a cleared licence (pending), rejected ID (rejected).
  await newRenter([{ kind: "national_id", state: "pending" }]);
  await newRenter([{ kind: "national_id", state: "ok" }]);
  await newRenter([{ kind: "driving_licence", state: "ok" }]);
  await newRenter([{ kind: "national_id", state: "rejected" }]);

  agentA = await newAdmin("admin_sales");
  agentB = await newAdmin("admin_sales");
  const by = (agent: string) => ({ onboarded_by: agent, onboarding_source: "agent_invite" });
  // Agent A: invited, onboarding, sent back (3 still onboarding); submitted and verified (not).
  await newMerchant(by(agentA.adminId));
  await newMerchant({ ...by(agentA.adminId), onboarding_step: 3, onboarding_max_step: 3 });
  await newMerchant({ ...by(agentA.adminId), onboarding_submitted: true, review_changes_requested_at: new Date() });
  await newMerchant({ ...by(agentA.adminId), onboarding_submitted: true });
  await newMerchant({ ...by(agentA.adminId), onboarding_submitted: true, approved_at: new Date() });
  // Agent B: one still onboarding, never in A's count.
  await newMerchant(by(agentB.adminId));
}, 60_000); // seeds many rows; a slow machine needs more than 10 s

afterAll(async () => {
  // Listings and products first (their reports and records cascade); a
  // product's merchant, outlet and category are RESTRICT.
  if (saleListingIds.length) await db("sale_listings").whereIn("id", saleListingIds).delete();
  if (partsProductIds.length) await db("parts_products").whereIn("id", partsProductIds).delete();
  if (outletIds.length) await db("outlets").whereIn("id", outletIds).delete();
  if (categoryIds.length) await db("part_categories").whereIn("id", categoryIds).delete();
  if (merchantIds.length) {
    await db("vehicles").whereIn("merchant_id", merchantIds).delete();
    await db("merchants").whereIn("id", merchantIds).delete();
  }
  if (userIds.length) {
    await db("documents").whereIn("user_id", userIds).delete();
    await db("users").whereIn("id", userIds).delete();
  }
  if (adminIds.length) await db("admin_users").whereIn("id", adminIds).delete();
  await db.destroy();
}, 60_000); // seeds many rows; a slow machine needs more than 10 s

describe("GET /admin/inbox: who may ask", () => {
  it("answers 401 without a token, with a public token, and for a disabled admin", async () => {
    expect((await request(app).get("/admin/inbox")).status).toBe(401);

    const user = await createVerifiedTestUser();
    userIds.push(user.userId);
    expect((await inbox(user.accessToken)).status).toBe(401);

    const gone = await newAdmin("admin_reviewer", ["vehicles"]);
    await db("admin_users").where({ id: gone.adminId }).update({ status: "disabled" });
    const res = await inbox(gone.token);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("admin_account_disabled");
  });
});

describe("GET /admin/inbox: each role sees only its own queues", () => {
  it("gives the owner every queue, in menu order", async () => {
    const { token } = await newAdmin("admin_super");
    const res = await inbox(token);
    expect(res.status).toBe(200);
    expect(keysOf(res.body)).toEqual([...INBOX_QUEUE_KEYS]);
  });

  it("gives a reviewer only the queues assigned", async () => {
    const one = await newAdmin("admin_reviewer", ["vehicles"]);
    expect(keysOf((await inbox(one.token)).body)).toEqual(["vehicles"]);

    const wide = await newAdmin("admin_reviewer", ["vehicles", "drivers", "outlets", "sales", "parts", "renters", "services", "merchants"]);
    expect(keysOf((await inbox(wide.token)).body)).toEqual([
      "vehicles",
      "drivers",
      "outlets",
      "sales",
      "sale_reports",
      "sale_disputes",
      "parts",
      "parts_reports",
      "renters",
      "services",
      "merchants",
    ]);
  });

  it("gives sale reports and disputes with the sales queue, parts reports with parts, and nothing else (O2e)", async () => {
    const cases: Array<[string[], string[]]> = [
      [["sales"], ["sales", "sale_reports", "sale_disputes"]],
      [["parts"], ["parts", "parts_reports"]],
      [["vehicles"], ["vehicles"]],
      [["renters"], ["renters"]],
    ];
    for (const [queues, keys] of cases) {
      const { token } = await newAdmin("admin_reviewer", queues);
      const res: request.Response = await inbox(token);
      expect(res.status).toBe(200);
      expect(keysOf(res.body), queues.join(",")).toEqual(keys);
    }
  });

  it("never gives the new queues to support, finance or a sales agent, even holding sales or parts (O2e)", async () => {
    const cases: Array<[Parameters<typeof createTestAdmin>[0], string[]]> = [
      ["admin_support", ["garage_orders", "parts_orders"]],
      ["admin_finance", ["garage_orders", "parts_orders", "payouts"]],
      ["admin_sales", ["my_merchants"]],
    ];
    for (const [role, keys] of cases) {
      const { token } = await newAdmin(role, ["sales", "parts"]);
      const res: request.Response = await inbox(token);
      expect(keysOf(res.body), role).toEqual(keys);
    }
  });

  it("gives a reviewer with no queues, or an unknown one, nothing", async () => {
    for (const queues of [[], ["not_a_queue"]]) {
      const { token } = await newAdmin("admin_reviewer", queues);
      const res = await inbox(token);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ data: [], total: 0 });
    }
  });

  it("gives finance garage jobs, parts orders and payouts, never services", async () => {
    for (const queues of [[], ["services"], ["sales", "parts"]]) {
      const { token } = await newAdmin("admin_finance", queues);
      expect(keysOf((await inbox(token)).body)).toEqual(["garage_orders", "parts_orders", "payouts"]);
    }
  });

  it("gives support the order problems, and services only with that queue", async () => {
    const none = await newAdmin("admin_support");
    expect(keysOf((await inbox(none.token)).body)).toEqual(["garage_orders", "parts_orders"]);

    const bookings = await newAdmin("admin_support", ["bookings"]);
    expect(keysOf((await inbox(bookings.token)).body)).toEqual(["garage_orders", "parts_orders"]);

    const services = await newAdmin("admin_support", ["services"]);
    expect(keysOf((await inbox(services.token)).body)).toEqual(["services", "garage_orders", "parts_orders"]);
  });

  it("gives a sales agent only their own merchants still onboarding", async () => {
    const a = await inbox(agentA.token);
    expect(a.body).toEqual({ data: [{ key: "my_merchants", count: 3, oldest_at: null }], total: 3 });

    const b = await inbox(agentB.token);
    expect(b.body).toEqual({ data: [{ key: "my_merchants", count: 1, oldest_at: null }], total: 1 });
  });
});

describe("GET /admin/inbox: the figures", () => {
  it("sends counts and times only, no names, phones, refs or amounts", async () => {
    const { token } = await newAdmin("admin_super");
    const res = await inbox(token);
    expect(Object.keys(res.body).sort()).toEqual(["data", "total"]);
    for (const row of res.body.data) {
      expect(Object.keys(row).sort()).toEqual(["count", "key", "oldest_at"]);
      expect(Number.isInteger(row.count)).toBe(true);
      expect(row.count).toBeGreaterThanOrEqual(0);
      if (row.oldest_at !== null) expect(new Date(row.oldest_at).toISOString()).toBe(row.oldest_at);
    }
    // O2e: a report's words and the listing's ref stay on the queue pages.
    const text = JSON.stringify(res.body);
    expect(text).not.toContain(REPORT_DETAILS);
    expect(text).not.toContain(saleRef);
    expect(text).not.toMatch(/scam|counterfeit|\+254/);
  });

  it("totals the owner's rows, leaving out merchants and agent sign-ups", async () => {
    const { token } = await newAdmin("admin_super");
    const { body } = await inbox(token);
    const sum = body.data
      .filter((r: { key: string }) => r.key !== "merchants" && r.key !== "my_merchants")
      .reduce((s: number, r: { count: number }) => s + r.count, 0);
    expect(body.total).toBe(sum);
  });

  it("leaves merchants out of a reviewer's total", async () => {
    const { token } = await newAdmin("admin_reviewer", ["vehicles", "merchants"]);
    const { body } = await inbox(token);
    const vehicles = body.data.find((r: { key: string }) => r.key === "vehicles");
    expect(body.total).toBe(vehicles.count);
  });

  it("adds sale reports, disputes and parts reports to a reviewer's total (O2e)", async () => {
    const { token } = await newAdmin("admin_reviewer", ["sales", "parts"]);
    const { body } = await inbox(token);
    expect(keysOf(body)).toEqual(["sales", "sale_reports", "sale_disputes", "parts", "parts_reports"]);
    const sum = body.data.reduce((s: number, r: { count: number }) => s + r.count, 0);
    expect(body.total).toBe(sum);
  });

  it("counts only waiting reports and disputes: a closed one is never the oldest (O2e)", async () => {
    const { token } = await newAdmin("admin_reviewer", ["sales", "parts"]);
    const { body } = await inbox(token);
    for (const key of ["sale_reports", "sale_disputes", "parts_reports"]) {
      const row = body.data.find((r: { key: string }) => r.key === key);
      expect(row.count, key).toBeGreaterThanOrEqual(1);
      expect(new Date(row.oldest_at).getTime(), key).toBeLessThanOrEqual(OPEN_AT.getTime());
      expect(row.oldest_at, key).not.toBe(DECIDED_AT.toISOString());
    }
    // A dispute waits from when it was disputed, not when the record was made.
    const disputes = body.data.find((r: { key: string }) => r.key === "sale_disputes");
    expect(disputes.oldest_at).not.toBe(RECORD_CREATED_AT.toISOString());

    // The dismissed reports never reach the open lists.
    const saleIds = (await listSaleReports({ filter: "open", limit: 100 })).data.map((r) => r.id);
    const partsIds = (await listPartsReports({ filter: "open", limit: 100 })).data.map((r) => r.id);
    expect(saleIds).not.toContain(closedSaleReportId);
    expect(partsIds).not.toContain(closedPartsReportId);
  });

  it("counts open vehicles only: a decided one is never the oldest", async () => {
    const { token } = await newAdmin("admin_reviewer", ["vehicles"]);
    const [row] = (await inbox(token)).body.data;
    expect(row.count).toBeGreaterThanOrEqual(1);
    // At or before the open fixture (other suites' open vehicles may be older),
    // and never the decided fixture's time.
    expect(new Date(row.oldest_at).getTime()).toBeLessThanOrEqual(OPEN_AT.getTime());
    expect(row.oldest_at).not.toBe(DECIDED_AT.toISOString());
  });

  it("writes no audit row", async () => {
    const admin = await newAdmin("admin_super");
    await inbox(admin.token);
    const rows = await db("audit_log").where({ actor_id: admin.adminId }).count<{ count: string }[]>("* as count");
    expect(Number(rows[0]?.count ?? 0)).toBe(0);
  });
});

describe("Inbox counts match each queue's own list", () => {
  it("renters: countPending equals the Renters queue's pending total", async () => {
    const both = await settled(async () => {
      const c = await countPending();
      const list = await listRenters({ filter: "pending", limit: 1 });
      return { count: c.count, total: list.total };
    });
    expect(both.count).toBe(both.total);
    expect(both.count).toBeGreaterThanOrEqual(2);
  });

  it("merchants: countMerchantsWaiting equals the lens rows with something waiting", async () => {
    const both = await settled(async () => {
      const c = await countMerchantsWaiting();
      const list = await listMerchants({ limit: 100_000 });
      return { count: c.count, rows: list.data.filter((m) => m.waiting > 0).length };
    });
    expect(both.count).toBe(both.rows);
    expect(both.count).toBeGreaterThanOrEqual(1);
  });

  it("sale reports: countOpenSaleReports equals the reports list's open total and its first row (O2e)", async () => {
    const both = await settled(async () => {
      const c = await countOpenSaleReports();
      const list = await listSaleReports({ filter: "open", limit: 1 });
      return { count: c.count, total: list.total, oldest: c.oldest_at?.getTime() ?? null, first: list.data[0] ? new Date(list.data[0].created_at).getTime() : null };
    });
    expect(both.count).toBe(both.total);
    expect(both.count).toBeGreaterThanOrEqual(1);
    expect(both.oldest).toBe(both.first);
  });

  it("parts reports: countOpenPartsReports equals the reports list's open total and its first row (O2e)", async () => {
    const both = await settled(async () => {
      const c = await countOpenPartsReports();
      const list = await listPartsReports({ filter: "open", limit: 1 });
      return { count: c.count, total: list.total, oldest: c.oldest_at?.getTime() ?? null, first: list.data[0] ? new Date(list.data[0].created_at).getTime() : null };
    });
    expect(both.count).toBe(both.total);
    expect(both.count).toBeGreaterThanOrEqual(1);
    expect(both.oldest).toBe(both.first);
  });

  it("sale disputes: countDisputedSaleRecords equals the disputes list's counts.disputed (O2e)", async () => {
    const both = await settled(async () => {
      const c = await countDisputedSaleRecords();
      const list = await adminListRecords({ status: "disputed", limit: 1 });
      const row = (await db("sale_records")
        .where("status", "disputed")
        .select(db.raw("min(coalesce(disputed_at, created_at)) as oldest"))
        .first()) as { oldest: Date | null } | undefined;
      return {
        count: c.count,
        disputed: list.counts.disputed as number,
        oldest: c.oldest_at ? c.oldest_at.toISOString() : null,
        expected: row?.oldest ? new Date(row.oldest).toISOString() : null,
      };
    });
    expect(both.count).toBe(both.disputed);
    expect(both.oldest).toBe(both.expected);
    expect(both.count).toBeGreaterThanOrEqual(1);
  });

  it("each new queue's page opens on its waiting view by default (O2e)", async () => {
    const ops = await newAdmin("admin_reviewer", ["sales", "parts"]);
    const pages: Array<[string, string]> = [
      ["/admin/sale-reports", "open"],
      ["/admin/parts/reports", "open"],
      ["/admin/sale-records", "disputed"],
    ];
    for (const [path, waiting] of pages) {
      const res: request.Response = await request(app).get(path).set(bearer(ops.token));
      expect(res.status, path).toBe(200);
      expect(res.body.data.length, path).toBeGreaterThanOrEqual(1);
      for (const row of res.body.data as Array<{ status: string }>) expect(row.status, path).toBe(waiting);
    }
  });

  it("my merchants: countStillOnboarding equals the agent's invited, onboarding and sent-back rows", async () => {
    const ctx = { adminId: agentA.adminId, adminName: "Agent", role: "admin_sales" as const, ip: null, requestId: null };
    const list = await listAgentMerchants(ctx, { limit: 100 });
    const still = list.data.filter((m) => ["invited", "onboarding", "changes_requested"].includes(m.status)).length;
    expect((await countStillOnboarding(ctx)).count).toBe(still);
    expect(still).toBe(3);
  });
});
