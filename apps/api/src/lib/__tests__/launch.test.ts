import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { ulid } from "ulid";
import { db } from "../../db/client.js";
import { createTestAdmin } from "../../test/helpers.js";
import {
  clearLaunchCache,
  getLaunchServices,
  launchDefault,
  launchSettingsKey,
  putLaunchServices,
  setLaunchSettingsKeyForTests,
} from "../launch.js";

/**
 * The launch switch's reader and writer (R2). This file uses its own
 * `platform_settings` key so nothing it turns off leaks into test files
 * running in parallel. audit_log rows are append-only and stay.
 */

const KEY = `launch.services.t-${ulid().slice(-12).toLowerCase()}`;
const adminIds: string[] = [];

beforeAll(() => setLaunchSettingsKeyForTests(KEY));
afterAll(async () => {
  await db("platform_settings").where({ key: KEY }).delete();
  if (adminIds.length) {
    await db("admin_sessions").whereIn("admin_user_id", adminIds).delete();
    await db("admin_users").whereIn("id", adminIds).delete();
  }
  await db.destroy();
});
afterEach(async () => {
  await db("platform_settings").where({ key: KEY }).delete();
  clearLaunchCache();
});

describe("launchDefault", () => {
  const saved = { node: process.env.NODE_ENV, flag: process.env.LAUNCH_SERVICES_DEFAULT };
  afterEach(() => {
    process.env.NODE_ENV = saved.node;
    if (saved.flag === undefined) delete process.env.LAUNCH_SERVICES_DEFAULT;
    else process.env.LAUNCH_SERVICES_DEFAULT = saved.flag;
  });

  it("is on outside production and off in production", () => {
    delete process.env.LAUNCH_SERVICES_DEFAULT;
    process.env.NODE_ENV = "test";
    expect(launchDefault()).toBe(true);
    process.env.NODE_ENV = "production";
    expect(launchDefault()).toBe(false);
  });

  it("follows LAUNCH_SERVICES_DEFAULT when set", () => {
    process.env.NODE_ENV = "production";
    process.env.LAUNCH_SERVICES_DEFAULT = "on";
    expect(launchDefault()).toBe(true);
    process.env.NODE_ENV = "test";
    process.env.LAUNCH_SERVICES_DEFAULT = "off";
    expect(launchDefault()).toBe(false);
  });
});

describe("getLaunchServices", () => {
  it("is all on with no row in the test env", async () => {
    expect(launchSettingsKey()).toBe(KEY);
    expect(await getLaunchServices()).toEqual({ garage: true, parts: true, towing: true });
  });

  it("takes stored keys and defaults the missing ones", async () => {
    await db("platform_settings").insert({ key: KEY, value: JSON.stringify({ garage: false }) });
    expect(await getLaunchServices()).toEqual({ garage: false, parts: true, towing: true });
  });

  it("serves the cached value until the cache is cleared", async () => {
    expect((await getLaunchServices()).towing).toBe(true);
    await db("platform_settings").insert({ key: KEY, value: JSON.stringify({ towing: false }) });
    expect((await getLaunchServices()).towing).toBe(true);
    clearLaunchCache();
    expect((await getLaunchServices()).towing).toBe(false);
  });
});

describe("putLaunchServices", () => {
  it("writes the row and an audit entry in one go, and clears the cache", async () => {
    const admin = await createTestAdmin("admin_super");
    adminIds.push(admin.adminId);
    expect((await getLaunchServices()).parts).toBe(true); // warm the cache

    const out = await putLaunchServices(
      { garage: true, parts: false, towing: true },
      { adminId: admin.adminId, requestId: null, ip: null },
    );
    expect(out).toEqual({ garage: true, parts: false, towing: true });
    expect((await getLaunchServices()).parts).toBe(false);

    const audit = await db("audit_log").where({ entity_id: KEY, actor_id: admin.adminId });
    expect(audit).toHaveLength(1);
    expect(audit[0].action).toBe("settings.launch_services_updated");
    expect(audit[0].entity_type).toBe("platform_setting");
    expect(audit[0].before).toEqual({ garage: true, parts: true, towing: true });
    expect(audit[0].after).toEqual({ garage: true, parts: false, towing: true });
  });
});
