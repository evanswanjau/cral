import { Queue, Worker } from "bullmq";
import { redis } from "../lib/redis.js";
import { sharedWorkerOptions } from "./queue.js";
import { lapseUnpaidPurchases } from "../modules/sale-fees/boosts.js";

// The names this hourly job had when it also swept viewing requests, kept
// so the repeat already in Redis carries on instead of being orphaned.
const QUEUE_NAME = "sale-viewing-sweep";
const JOB_NAME = "sweep-sale-viewings";

/**
 * Phase 6 CS4: lapses boost and listing-fee purchases left unpaid for a
 * day. Hourly is plenty: the deadline isn't to the minute. Same plumbing
 * as jobs/booking-expiry.ts.
 */
export const salePurchaseSweepQueue = new Queue(QUEUE_NAME, { connection: redis });

export async function scheduleSalePurchaseSweep(): Promise<void> {
  await salePurchaseSweepQueue.add(JOB_NAME, {}, { repeat: { every: 60 * 60 * 1000 }, jobId: JOB_NAME });
}

export function startSalePurchaseSweepWorker(): Worker {
  return new Worker(
    QUEUE_NAME,
    async () => {
      await lapseUnpaidPurchases();
    },
    { connection: redis, ...sharedWorkerOptions },
  );
}
