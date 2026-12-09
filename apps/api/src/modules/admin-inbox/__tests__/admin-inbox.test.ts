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

let agentA: { adminId: string; token: string };
let agentB: { adminId: string; token: string };

beforeAll(async () => {
  const fleet = await newMerchant({ onboarding_submitted: true, approved_at: new Date() });
  await newVehicle(fleet, "pending", OPEN_AT);
  await newVehicle(fleet, "live", DECIDED_AT);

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
});

afterAll(async () => {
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
});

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
      "parts",
      "renters",
      "services",
      "merchants",
    ]);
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
    for (const queues of [[], ["services"]]) {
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

  it("my merchants: countStillOnboarding equals the agent's invited, onboarding and sent-back rows", async () => {
    const ctx = { adminId: agentA.adminId, adminName: "Agent", role: "admin_sales" as const, ip: null, requestId: null };
    const list = await listAgentMerchants(ctx, { limit: 100 });
    const still = list.data.filter((m) => ["invited", "onboarding", "changes_requested"].includes(m.status)).length;
    expect((await countStillOnboarding(ctx)).count).toBe(still);
    expect(still).toBe(3);
  });
});
