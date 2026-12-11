import { z } from "zod";
import { ApiError } from "@cral/types";
import { db } from "../../db/client.js";
import { generateId } from "../../lib/ids.js";
import { writeAuditEntry } from "../../lib/audit.js";
import { LAUNCH_SERVICE_KEYS, readLaunchServicesUncached, type LaunchService } from "../../lib/launch.js";
import { enqueueLaunchRun } from "../../jobs/launch-interest-send.js";
import { serializeRun, type AdminCtx } from "../admin-comms/service.js";
import type { CommsRunRow } from "../admin-comms/db-types.js";

/**
 * Ops side of "Notify me" (Phase 7 R3, openapi/admin-launch-interest.yaml):
 * a staff-only count per service, and the one launch-day send through
 * Comms.
 *
 * "Once" is enforced in the transaction: the waiting contacts are locked
 * and claimed (`notified_at`, `notified_run_id`) in the same transaction
 * that creates the run, so a second send, even a concurrent one, finds
 * nobody left. Phones and emails get a run each, so Comms' SMS spend
 * counts only SMS.
 */

/** 230 characters keeps "CRAL: <body> Stop: <link>" within 2 SMS. */
export const SendSchema = z
  .object({
    subject: z.string().trim().min(1).max(200).optional(),
    body: z.string().trim().min(1).max(230),
  })
  .strict();

export async function countInterest(): Promise<{ data: Array<{ service: LaunchService; waiting: number }> }> {
  const rows = (await db("launch_interest")
    .whereNull("opted_out_at")
    .whereNull("notified_at")
    .select("service")
    .count<Array<{ service: LaunchService; count: string }>>("* as count")
    .groupBy("service")) as Array<{ service: LaunchService; count: string }>;
  const by = new Map(rows.map((r) => [r.service, Number(r.count)]));
  return { data: LAUNCH_SERVICE_KEYS.map((service) => ({ service, waiting: by.get(service) ?? 0 })) };
}

export async function sendLaunchMessage(service: LaunchService, input: z.infer<typeof SendSchema>, ctx: AdminCtx) {
  // Uncached: this must match what Ops just saved, in any API process.
  if (!(await readLaunchServicesUncached())[service]) {
    throw new ApiError({
      status: 409,
      type: "conflict",
      code: "service_not_live",
      message: "Take the service live first, then tell people.",
    });
  }

  const runIds = await db.transaction(async (trx) => {
    const rows = (await trx("launch_interest")
      .where({ service })
      .whereNull("notified_at")
      .whereNull("opted_out_at")
      .forUpdate()
      .skipLocked()
      .select("id", "contact_kind")) as Array<{ id: string; contact_kind: "phone" | "email" }>;
    if (rows.length === 0) {
      throw new ApiError({
        status: 422,
        type: "validation_error",
        code: "nobody_to_message",
        message: "Nobody is waiting to hear about this service.",
      });
    }

    const ids: string[] = [];
    for (const kind of ["phone", "email"] as const) {
      const mine = rows.filter((r) => r.contact_kind === kind);
      if (mine.length === 0) continue;
      const runId = generateId("commsRun");
      await trx<CommsRunRow>("comms_runs").insert({
        id: runId,
        audience_key: `launch_${service}`,
        channel: kind === "phone" ? "sms" : "email",
        subject: kind === "email" ? (input.subject ?? null) : null,
        body: input.body,
        template_id: null,
        recipient_count: mine.length,
        sent_by: ctx.adminId,
      });
      await trx("launch_interest")
        .whereIn(
          "id",
          mine.map((r) => r.id),
        )
        .update({ notified_at: trx.fn.now(), notified_run_id: runId, updated_at: trx.fn.now() });
      await writeAuditEntry(trx, {
        actorId: ctx.adminId,
        actorType: "admin",
        action: "launch_interest.sent",
        entityType: "comms_run",
        entityId: runId,
        after: { service, channel: kind === "phone" ? "sms" : "email", recipient_count: mine.length },
        requestId: ctx.requestId,
        ip: ctx.ip,
      });
      ids.push(runId);
    }
    return ids;
  });

  const runs = await db<CommsRunRow>("comms_runs").whereIn("id", runIds).orderBy("channel", "desc");
  try {
    for (const r of runs) await enqueueLaunchRun({ runId: r.id, subject: r.subject, body: r.body });
  } catch (error) {
    console.error("launch-interest enqueue failed", { runIds, reason: error instanceof Error ? error.message : "unknown" });
    throw new ApiError({
      status: 503,
      type: "server_error",
      code: "send_not_started",
      message: "Saved, but the messages didn't start. The run stays 'sending'; ask a developer to start it.",
    });
  }

  const admin = (await db("admin_users").where({ id: ctx.adminId }).first("full_name")) as { full_name: string } | undefined;
  return { data: runs.map((r) => serializeRun(r, admin?.full_name ?? "-")) };
}
