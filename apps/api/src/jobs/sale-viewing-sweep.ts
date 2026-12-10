import { Queue, Worker } from "bullmq";
import { redis } from "../lib/redis.js";
import { sharedWorkerOptions } from "./queue.js";
import { sweepSaleViewings } from "../modules/sale-viewings/service.js";
import { lapseUnpaidPurchases } from "../modules/sale-fees/boosts.js";

const QUEUE_NAME = "sale-viewing-sweep";
const JOB_NAME = "sweep-sale-viewings";

/**
 * Phase 6 CS3c: lapses viewing requests a seller left unanswered for 7
 * days, and marks confirmed viewings `done` once their day has passed.
 * Hourly is plenty: neither deadline is to the minute. Same plumbing as
 * jobs/booking-expiry.ts.
 */
export const saleViewingSweepQueue = new Queue(QUEUE_NAME, { connection: redis });

export async function scheduleSaleViewingSweep(): Promise<void> {
  await saleViewingSweepQueue.add(JOB_NAME, {}, { repeat: { every: 60 * 60 * 1000 }, jobId: JOB_NAME });
}

export function startSaleViewingSweepWorker(): Worker {
  return new Worker(
    QUEUE_NAME,
    async () => {
      await sweepSaleViewings();
      // The "who bought it" question and the sale-fee reminders stopped with
      // the owner's call of 2026-12-10 (car-sales.md): CRAL doesn't come
      // between the buyer and the seller.
      // CS4: boost and listing fee purchases left unpaid lapse after a day.
      await lapseUnpaidPurchases();
    },
    { connection: redis, ...sharedWorkerOptions },
  );
}
