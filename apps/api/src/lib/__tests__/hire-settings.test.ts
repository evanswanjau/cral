import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { ulid } from "ulid";
import { createApp } from "../../app.js";
import { db } from "../../db/client.js";
import { createTestAdmin, createTestHire, deleteTestHires } from "../../test/helpers.js";
import { hirePaymentRequiredDefault, isHirePaymentRequired, setHireSettingsKeyForTests } from "../hire-settings.js";

/**
 * "Require payment to hold and start a hire" (hire safety HS3). Own
 * `platform_settings` key, so parallel test files never see it off.
 */

const app = createApp();
const KEY = `hire.payment_required.t-${ulid().slice(-12).toLowerCase()}`;
const adminIds: string[] = [];
const userIds: string[] = [];

beforeAll(() => setHireSettingsKeyForTests(KEY));
afterEach(async () => {
  await db("platform_settings").where({ key: KEY }).delete();
  setHireSettingsKeyForTests(KEY);
});
afterAll(async () => {
  await deleteTestHires(userIds);
  if (adminIds.length) {
    await db("admin_sessions").whereIn("admin_user_id", adminIds).delete();
    await db("admin_users").whereIn("id", adminIds).delete();
  }
  await db.destroy();
});

async function admin(role: Parameters<typeof createTestAdmin>[0]) {
  const a = await createTestAdmin(role);
  adminIds.push(a.adminId);
  return { ...a, auth: { Authorization: `Bearer ${a.token}` } };
}
const put = (auth: Record<string, string>, body: object) => request(app).put("/admin/settings/hire").set(auth).send(body);

describe("the default", () => {
  const saved = { node: process.env.NODE_ENV, flag: process.env.HIRE_PAYMENT_REQUIRED_DEFAULT };
  afterEach(() => {
    process.env.NODE_ENV = saved.node;
    if (saved.flag === undefined) delete process.env.HIRE_PAYMENT_REQUIRED_DEFAULT;
    else process.env.HIRE_PAYMENT_REQUIRED_DEFAULT = saved.flag;
  });

  it("defaults off in production, on elsewhere; HIRE_PAYMENT_REQUIRED_DEFAULT wins", async () => {
    delete process.env.HIRE_PAYMENT_REQUIRED_DEFAULT;
    process.env.NODE_ENV = "test";
    expect(hirePaymentRequiredDefault()).toBe(true);
    process.env.NODE_ENV = "production";
    expect(hirePaymentRequiredDefault()).toBe(false);

    process.env.HIRE_PAYMENT_REQUIRED_DEFAULT = "on";
    expect(hirePaymentRequiredDefault()).toBe(true);
    process.env.NODE_ENV = "test";
    process.env.HIRE_PAYMENT_REQUIRED_DEFAULT = "off";
    expect(await isHirePaymentRequired()).toBe(false);
    // A saved value beats both.
    await db("platform_settings").insert({ key: KEY, value: JSON.stringify(true) });
    expect(await isHirePaymentRequired()).toBe(true);
  });
});

describe("/admin/settings/hire", () => {
  it("only admin_super can change it; the change is audited as settings.hire_payment_required_updated", async () => {
    const support = await admin("admin_support");
    expect((await request(app).get("/admin/settings/hire").set(support.auth)).body).toEqual({ payment_required: true });
    expect((await put(support.auth, { payment_required: false })).status).toBe(403);
    expect(await isHirePaymentRequired()).toBe(true);

    const owner = await admin("admin_super");
    const saved = await put(owner.auth, { payment_required: false });
    expect(saved.status).toBe(200);
    expect(saved.body).toEqual({ payment_required: false });
    expect(await isHirePaymentRequired()).toBe(false);

    const audit = await db("audit_log").where({ entity_id: KEY, actor_id: owner.adminId });
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: "settings.hire_payment_required_updated", before: { payment_required: true } });
    expect(audit[0].after).toMatchObject({ payment_required: false });

    expect((await put(owner.auth, { payment_required: "no" })).status).toBe(422);
  });

  it("turning it off clears hold_step, hold_due_at and hold_reminded_at on confirmed bookings", async () => {
    const due = new Date(Date.now() + 3_600_000);
    const held = { hold_step: "pay", hold_due_at: due, hold_reminded_at: new Date() };
    const a = await createTestHire(userIds, held);
    const other = await createTestHire(userIds, held);
    setHireSettingsKeyForTests(KEY, [a.bookingId]);

    const owner = await admin("admin_super");
    expect((await put(owner.auth, { payment_required: false })).status).toBe(200);
    const row = await db("bookings").where({ id: a.bookingId }).first();
    expect(row).toMatchObject({ status: "confirmed", hold_step: null, hold_due_at: null, hold_reminded_at: null });
    // Outside the list this file may touch.
    expect((await db("bookings").where({ id: other.bookingId }).first()).hold_step).toBe("pay");

    const audit = await db("audit_log").where({ entity_id: KEY, actor_id: owner.adminId }).first();
    expect(audit.after.holds_cleared).toBe(1);
  });
});
