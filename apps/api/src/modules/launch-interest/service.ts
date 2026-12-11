import { randomBytes } from "node:crypto";
import { z } from "zod";
import { ApiError, LAUNCH_CONSENT } from "@cral/types";
import { db } from "../../db/client.js";
import { generateId } from "../../lib/ids.js";
import { writeAuditEntry } from "../../lib/audit.js";
import { normalizePhone } from "../../lib/identifier.js";
import { LAUNCH_SERVICE_KEYS, readLaunchServicesUncached, type LaunchService } from "../../lib/launch.js";

/**
 * "Notify me" (Phase 7 R3, docs/decisions/services.md, openapi/launch.yaml).
 * A visitor on a switched-off service's Coming soon page leaves a phone
 * number or an email. Public answers never say whether a contact was
 * already listed, and nothing public returns a count.
 */

export const InterestSchema = z
  .object({
    service: z.enum(LAUNCH_SERVICE_KEYS),
    contact: z.string().trim().min(3).max(254),
  })
  .strict();

export const OptOutSchema = z.object({ token: z.string().trim().min(1).max(64) }).strict();

export interface LaunchInterestRow {
  id: string;
  service: LaunchService;
  contact_kind: "phone" | "email";
  contact: string;
  consent_version: string;
  opt_out_token: string;
  opted_out_at: Date | null;
  notified_at: Date | null;
  notified_run_id: string | null;
  sent_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

const EmailSchema = z.string().email().max(254);

function invalidContact(): ApiError {
  return new ApiError({
    status: 422,
    type: "validation_error",
    code: "invalid_contact",
    message: "Enter a Kenyan mobile number or an email address.",
    field: "contact",
  });
}

/** E.164 for a phone, lowercased for an email: the form two sign-ups are compared in. */
export function normalizeContact(raw: string): { kind: "phone" | "email"; contact: string } {
  const value = raw.trim();
  if (value.includes("@")) {
    const email = value.toLowerCase();
    if (!EmailSchema.safeParse(email).success) throw invalidContact();
    return { kind: "email", contact: email };
  }
  const phone = normalizePhone(value);
  if (!phone) throw invalidContact();
  return { kind: "phone", contact: phone };
}

const BASE32 = "abcdefghijklmnopqrstuvwxyz234567";

/** 16 base32 characters (80 random bits), short enough for an SMS link. Never logged. */
export function newOptOutToken(): string {
  const bytes = randomBytes(10);
  let bits = 0;
  let value = 0;
  let out = "";
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  return out;
}

/**
 * Adds the contact unless it is already on that service's list. The
 * caller can't tell which happened. Once the service is live there is
 * nothing to wait for, so nothing is stored (it would only invite a
 * second launch message).
 */
export async function addInterest(
  input: z.infer<typeof InterestSchema>,
  ctx: { requestId: string | null; ip: string | null },
): Promise<void> {
  const { kind, contact } = normalizeContact(input.contact);
  // Uncached: a sign-up in the 30 s after the switch goes on must not slip onto a list already sent.
  if ((await readLaunchServicesUncached())[input.service]) return;
  await db.transaction(async (trx) => {
    const inserted = (await trx("launch_interest")
      .insert({
        id: generateId("launchInterest"),
        service: input.service,
        contact_kind: kind,
        contact,
        consent_version: LAUNCH_CONSENT.version,
        opt_out_token: newOptOutToken(),
      })
      .onConflict(["service", "contact"])
      .ignore()
      .returning("id")) as Array<{ id: string }>;
    const row = inserted[0];
    if (!row) return;
    // No contact in the audit row: the id is enough to find it.
    await writeAuditEntry(trx, {
      actorId: null,
      actorType: "system",
      action: "launch_interest.added",
      entityType: "launch_interest",
      entityId: row.id,
      after: { service: input.service, contact_kind: kind, consent_version: LAUNCH_CONSENT.version },
      requestId: ctx.requestId,
      ip: ctx.ip,
    });
  });
}

/**
 * Stops launch messages to the contact the token belongs to, for every
 * service they signed up for (one "Stop" means stop). Silent when the
 * token matches nothing.
 */
export async function optOut(token: string, ctx: { requestId: string | null; ip: string | null }): Promise<void> {
  await db.transaction(async (trx) => {
    const owner = (await trx("launch_interest").where({ opt_out_token: token }).first("contact")) as { contact: string } | undefined;
    if (!owner) return;
    const rows = (await trx("launch_interest")
      .where({ contact: owner.contact })
      .whereNull("opted_out_at")
      .update({ opted_out_at: trx.fn.now(), updated_at: trx.fn.now() })
      .returning("id")) as Array<{ id: string }>;
    for (const r of rows) {
      await writeAuditEntry(trx, {
        actorId: null,
        actorType: "system",
        action: "launch_interest.opted_out",
        entityType: "launch_interest",
        entityId: r.id,
        requestId: ctx.requestId,
        ip: ctx.ip,
      });
    }
  });
}

export function optOutUrl(token: string): string {
  const base = (process.env.CUSTOMER_APP_URL ?? "http://localhost:5173").replace(/\/+$/, "");
  return `${base}/stop/${token}`;
}
