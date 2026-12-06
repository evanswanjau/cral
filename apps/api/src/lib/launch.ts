import type { Knex } from "knex";
import { z } from "zod";
import { db } from "../db/client.js";
import { writeAuditEntry } from "./audit.js";

/**
 * The launch switch (Phase 7 R2, docs/plans/redesign.md;
 * docs/decisions/services.md). One flag per not-yet-launched service,
 * stored in `platform_settings` as `launch.services`:
 * `{ garage: bool, parts: bool, towing: bool }`.
 *
 * Off closes only the public browse and create routes for that service
 * (`middleware/require-launched.ts`). Existing orders and requests, payment
 * callbacks, merchant and admin routes never read this.
 *
 * Read on public requests, so it sits behind a short in-memory cache
 * (`platform-settings.ts` has none). Every write goes through
 * `putLaunchServices`, which replaces it with the value written. Another API process sees a flip
 * within `CACHE_MS`.
 *
 * A missing row (or a missing key in it) falls back to the env default:
 * `LAUNCH_SERVICES_DEFAULT=on|off`, else off in production and on
 * everywhere else.
 */

export const LAUNCH_SERVICE_KEYS = ["garage", "parts", "towing"] as const;
export type LaunchService = (typeof LAUNCH_SERVICE_KEYS)[number];
export type LaunchServices = Record<LaunchService, boolean>;

export const LaunchServicesSchema = z
  .object({ garage: z.boolean(), parts: z.boolean(), towing: z.boolean() })
  .strict();

const CACHE_MS = 30_000;
let settingsKey = "launch.services";
let cache: { value: LaunchServices; at: number } | null = null;

export function launchDefault(): boolean {
  const raw = process.env.LAUNCH_SERVICES_DEFAULT?.trim().toLowerCase();
  if (raw === "on") return true;
  if (raw === "off") return false;
  return process.env.NODE_ENV !== "production";
}

export function clearLaunchCache(): void {
  cache = null;
}

/**
 * Tests only: point this process at its own row, so a test that turns a
 * service off never closes it for test files running in parallel against
 * the same database.
 */
export function setLaunchSettingsKeyForTests(key: string): void {
  settingsKey = key;
  cache = null;
}

export function launchSettingsKey(): string {
  return settingsKey;
}

function parse(value: unknown): LaunchServices {
  const fallback = launchDefault();
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const out = {} as LaunchServices;
  for (const k of LAUNCH_SERVICE_KEYS) out[k] = typeof v[k] === "boolean" ? (v[k] as boolean) : fallback;
  return out;
}

async function readRow(trx: Knex | Knex.Transaction = db): Promise<LaunchServices> {
  const row = await trx<{ key: string; value: unknown }>("platform_settings").where({ key: settingsKey }).first();
  return parse(row?.value);
}

export async function getLaunchServices(): Promise<LaunchServices> {
  const now = Date.now();
  if (cache && now - cache.at < CACHE_MS) return { ...cache.value };
  const value = await readRow();
  cache = { value, at: now };
  return { ...value };
}

/**
 * Straight from the database, no cache: for a decision that must match
 * what Ops just saved (the R3 launch-day send), not a public page read.
 */
export async function readLaunchServicesUncached(): Promise<LaunchServices> {
  return readRow();
}

export async function isLaunched(service: LaunchService): Promise<boolean> {
  return (await getLaunchServices())[service];
}

export async function putLaunchServices(
  input: LaunchServices,
  admin: { adminId: string; requestId: string | null; ip: string | null },
): Promise<LaunchServices> {
  const after = LaunchServicesSchema.parse(input);
  await db.transaction(async (trx) => {
    const before = await readRow(trx);
    await trx("platform_settings")
      .insert({ key: settingsKey, value: JSON.stringify(after) })
      .onConflict("key")
      .merge({ value: JSON.stringify(after), updated_at: trx.fn.now() });
    await writeAuditEntry(trx, {
      actorId: admin.adminId,
      actorType: "admin",
      action: "settings.launch_services_updated",
      entityType: "platform_setting",
      entityId: settingsKey,
      before,
      after,
      requestId: admin.requestId,
      ip: admin.ip,
    });
  });
  // Cache what was just written rather than re-reading: a read that began
  // before this commit could otherwise land after it and re-cache the old
  // value for CACHE_MS.
  cache = { value: after, at: Date.now() };
  return { ...after };
}
