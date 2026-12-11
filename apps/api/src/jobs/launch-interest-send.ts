import { Queue, Worker } from "bullmq";
import { redis } from "../lib/redis.js";
import { sharedWorkerOptions } from "./queue.js";
import { db } from "../db/client.js";
import { smsAdapter, emailAdapter } from "../lib/adapters.js";
import { emailLayout, emailMuted, emailParagraph, escapeHtml } from "../lib/email-templates.js";
import type { CommsRunRow } from "../modules/admin-comms/db-types.js";
import { optOutUrl } from "../modules/launch-interest/service.js";

/**
 * Sends one "Notify me" launch-day run (Phase 7 R3,
 * `modules/launch-interest/admin.ts`). Same shape as
 * `jobs/comms-bulk-send.ts`, kept apart because each message carries its
 * own recipient's opt-out link.
 *
 * The payload is only the run id and the text: contacts and opt-out
 * tokens never sit in Redis. The job reads the contacts the run claimed
 * (`notified_run_id`), skips any that opted out since, and claims each
 * one (`sent_at`, set only if still empty) before sending it, so a rerun
 * or a second worker never messages anyone twice. A failed send clears
 * the claim.
 */

const QUEUE_NAME = "launch-interest-send";
const JOB_NAME = "send-launch-run";

export const launchInterestSendQueue = new Queue(QUEUE_NAME, { connection: redis });

export interface LaunchSendJobData {
  runId: string;
  subject: string | null;
  body: string;
}

const ENQUEUE_TIMEOUT_MS = 5000;

/**
 * Throws when the queue can't take it, the caller says so instead of
 * pretending it went. Bounded: with Redis down the client would otherwise
 * wait forever (`maxRetriesPerRequest: null`).
 */
export async function enqueueLaunchRun(data: LaunchSendJobData): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("enqueue timed out")), ENQUEUE_TIMEOUT_MS);
  });
  try {
    await Promise.race([
      launchInterestSendQueue.add(JOB_NAME, data, {
        jobId: `launch-${data.runId}`,
        attempts: 1,
        removeOnComplete: 200,
        removeOnFail: 100,
      }),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** The SMS text: the message, then the opt-out link. Body is capped at 230 so this stays within 2 SMS. */
export function launchSms(body: string, url: string): string {
  return `CRAL: ${body} Stop: ${url}`;
}

/** Exported for the tests. */
export async function sendLaunchRun({ runId, subject, body }: LaunchSendJobData): Promise<void> {
  const rows = (await db("launch_interest")
    .where({ notified_run_id: runId })
    .whereNull("sent_at")
    .whereNull("opted_out_at")
    .select("id", "contact_kind", "contact", "opt_out_token")) as Array<{
    id: string;
    contact_kind: "phone" | "email";
    contact: string;
    opt_out_token: string;
  }>;
  const title = subject || "It's live on CRAL";
  let sent = 0;
  let failed = 0;

  for (const r of rows) {
    const claimed = await db("launch_interest")
      .where({ id: r.id })
      .whereNull("sent_at")
      .whereNull("opted_out_at")
      .update({ sent_at: db.fn.now(), updated_at: db.fn.now() })
      .returning("id");
    if (claimed.length === 0) continue;
    const url = optOutUrl(r.opt_out_token);
    try {
      if (r.contact_kind === "phone") {
        await smsAdapter.send({ to: r.contact, body: launchSms(body, url) });
      } else {
        await emailAdapter.send({
          to: r.contact,
          subject: title,
          html: emailLayout({
            preheader: body,
            bodyHtml: [
              emailParagraph(escapeHtml(body)),
              emailMuted(`You asked us to tell you once. <a href="${escapeHtml(url)}">Stop these messages</a>.`),
            ].join(""),
          }),
          text: `${body}\n\nYou asked us to tell you once. Stop these messages: ${url}`,
        });
      }
      sent++;
    } catch (error) {
      failed++;
      await db("launch_interest").where({ id: r.id }).update({ sent_at: null, updated_at: db.fn.now() });
      // The message only: an adapter error can carry the recipient.
      const reason = error instanceof Error ? error.message : "unknown";
      console.error("launch-interest send failed", { runId, interestId: r.id, kind: r.contact_kind, reason });
    }
  }

  await db<CommsRunRow>("comms_runs")
    .where({ id: runId })
    .update({
      sent_count: db.raw("sent_count + ?", [sent]),
      failed_count: db.raw("failed_count + ?", [failed]),
      status: "done",
      completed_at: new Date(),
      updated_at: new Date(),
    });
}

export function startLaunchInterestSendWorker(): Worker {
  return new Worker<LaunchSendJobData>(
    QUEUE_NAME,
    async (job) => {
      await sendLaunchRun(job.data);
    },
    { connection: redis, ...sharedWorkerOptions },
  );
}
