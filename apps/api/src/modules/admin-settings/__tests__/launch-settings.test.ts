import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { ulid } from "ulid";
import type { AdminRole } from "../../../lib/jwt.js";
import { createApp } from "../../../app.js";
import { db } from "../../../db/client.js";
import { clearLaunchCache, setLaunchSettingsKeyForTests } from "../../../lib/launch.js";
import { createTestAdmin, createVerifiedTestUser } from "../../../test/helpers.js";

/**
 * Ops Settings -> Services (R2). Only the owner (`admin_super`) flips the
 * launch switch, the flip lands in audit_log in the same transaction, and
 * `GET /launch` sees it at once (cache cleared on write). Own
 * `platform_settings` key, so parallel test files never see a service off.
 */

const app = createApp();
const KEY = `launch.services.a-${ulid().slice(-12).toLowerCase()}`;
const adminIds: string[] = [];
const userIds: string[] = [];
const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

beforeAll(() => setLaunchSettingsKeyForTests(KEY));
afterEach(async () => {
  await db("platform_settings").where({ key: KEY }).delete();
  clearLaunchCache();
});
afterAll(async () => {
  if (adminIds.length) {
    await db("admin_sessions").whereIn("admin_user_id", adminIds).delete();
    await db("admin_users").whereIn("id", adminIds).delete();
  }
  if (userIds.length) {
    await db("sessions").whereIn("user_id", userIds).delete();
    await db("users").whereIn("id", userIds).delete();
  }
  await db.destroy();
});

async function admin(role: AdminRole) {
  const a = await createTestAdmin(role);
  adminIds.push(a.adminId);
  return a;
}
// Audit rows are append-only and outlive each test, so count one admin's.
const auditRows = (actorId: string) =>
  db("audit_log").where({ entity_id: KEY, action: "settings.launch_services_updated", actor_id: actorId });

describe("PUT /admin/settings/launch", () => {
  it("lets the owner flip a service, audits it, and GET /launch sees it at once", async () => {
    const owner = await admin("admin_super");
    expect((await request(app).get("/launch")).body.services.garage).toBe(true); // warm the cache

    const res = await request(app)
      .put("/admin/settings/launch")
      .set(bearer(owner.token))
      .send({ services: { garage: false, parts: true, towing: true } });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ services: { garage: false, parts: true, towing: true } });

    expect((await request(app).get("/launch")).body.services.garage).toBe(false);

    const rows = await auditRows(owner.adminId);
    expect(rows).toHaveLength(1);
    expect(rows[0].before).toEqual({ garage: true, parts: true, towing: true });
    expect(rows[0].after).toEqual({ garage: false, parts: true, towing: true });
  });

  it.each(["admin_reviewer", "admin_support", "admin_finance", "admin_sales"] as const)(
    "refuses %s and writes nothing",
    async (role) => {
      const a = await admin(role);
      const res = await request(app)
        .put("/admin/settings/launch")
        .set(bearer(a.token))
        .send({ services: { garage: false, parts: false, towing: false } });
      expect(res.status).toBe(403);
      expect(await auditRows(a.adminId)).toHaveLength(0);
      expect((await request(app).get("/launch")).body.services).toEqual({ garage: true, parts: true, towing: true });
    },
  );

  it("refuses a customer token", async () => {
    const u = await createVerifiedTestUser();
    userIds.push(u.userId);
    const res = await request(app)
      .put("/admin/settings/launch")
      .set(bearer(u.accessToken))
      .send({ services: { garage: false, parts: false, towing: false } });
    expect(res.status).toBe(401);
  });

  it("rejects a body that isn't three booleans", async () => {
    const owner = await admin("admin_super");
    for (const services of [
      { garage: "yes", parts: true, towing: true },
      { garage: true, parts: true },
      { garage: true, parts: true, towing: true, drivers: false },
    ]) {
      const res = await request(app).put("/admin/settings/launch").set(bearer(owner.token)).send({ services });
      expect(res.status, JSON.stringify(services)).toBe(422);
    }
    expect(await auditRows(owner.adminId)).toHaveLength(0);
  });
});

describe("GET /admin/settings/launch", () => {
  it("shows any Ops role the current state", async () => {
    const a = await admin("admin_reviewer");
    const res = await request(app).get("/admin/settings/launch").set(bearer(a.token));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ services: { garage: true, parts: true, towing: true } });
  });
});
