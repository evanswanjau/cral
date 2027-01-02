import type { Knex } from "knex";
import { db } from "../db/client.js";
import { writeAuditEntry } from "./audit.js";
import { clearHolds } from "./booking-hold.js";

/**
 * "Require payment to hold and start a hire" (hire safety HS3), one Ops
 * switch in `platform_settings`, key `hire.payment_required`.
 *
 * On: an accepted hire has deadlines, an unpaid one is released, and a
 * pickup needs a payment. Off: accepted hires hold their dates with no
 * deadline and a pickup doesn't look at payment. The overlap check, the
 * pickup code, refunds of stray payments and the payout rules don't read it.
 *
 * No cache, unlike `lib/launch.ts`: money rules read the current value.
 * A missing row falls back to `HIRE_PAYMENT_REQUIRED_DEFAULT=on|off`, else
 * off in production and on everywhere else.
 */

let settingsKey = "hire.payment_required";
let clearOnly: string[] | undefined;

export function hirePaymentRequiredDefault(): boolean {
  const raw = process.env.HIRE_PAYMENT_REQUIRED_DEFAULT?.trim().toLowerCase();
  if (raw === "on") return true;
  if (raw === "off") return false;
  return process.env.NODE_ENV !== "production";
}

/**
 * Tests only: point this process at its own row, and say which bookings a
 * change may clear, so it never touches another test file's.
 */
export function setHireSettingsKeyForTests(key: string, onlyBookingIds: string[] = []): void {
  settingsKey = key;
  clearOnly = onlyBookingIds;
}

export async function isHirePaymentRequired(conn: Knex | Knex.Transaction = db): Promise<boolean> {
  const row = await conn<{ key: string; value: unknown }>("platform_settings").where({ key: settingsKey }).first();
  return typeof row?.value === "boolean" ? row.value : hirePaymentRequiredDefault();
}

export async function putHirePaymentRequired(
  required: boolean,
  admin: { adminId: string; requestId: string | null; ip: string | null },
): Promise<boolean> {
  await db.transaction(async (trx) => {
    const before = await isHirePaymentRequired(trx);
    await trx("platform_settings")
      .insert({ key: settingsKey, value: JSON.stringify(required) })
      .onConflict("key")
      .merge({ value: JSON.stringify(required), updated_at: trx.fn.now() });
    // Both ways: a deadline written while it was being turned off must not
    // release a booking when it is turned on again weeks later. The sweep
    // gives every waiting booking a fresh one.
    const cleared = before === required ? 0 : await clearHolds(trx, clearOnly);
    await writeAuditEntry(trx, {
      actorId: admin.adminId,
      actorType: "admin",
      action: "settings.hire_payment_required_updated",
      entityType: "platform_setting",
      entityId: settingsKey,
      before: { payment_required: before },
      after: { payment_required: required, holds_cleared: cleared },
      requestId: admin.requestId,
      ip: admin.ip,
    });
  });
  return required;
}
