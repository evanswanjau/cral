import { Queue, Worker } from "bullmq";
import { redis } from "../lib/redis.js";
import { sharedWorkerOptions } from "./queue.js";
import { expireCheckouts } from "../modules/parts-orders/checkout.js";

const QUEUE_NAME = "parts-checkout-expiry";
const JOB_NAME = "expire-parts-checkouts";

/**
 * Gives back the stock held by parts checkouts nobody paid for (Phase 5
 * PT7). The hold is 15 minutes; this runs every 5 (the payment-status
 * cadence), so a held part is back on sale at most 5 minutes late. Money
 * that lands after the hold is handled by the settlement (held again if it
 * can be, else refunded).
 */
export const partsCheckoutExpiryQueue = new Queue(QUEUE_NAME, { connection: redis });

export async function schedulePartsCheckoutExpiry(): Promise<void> {
  await partsCheckoutExpiryQueue.add(JOB_NAME, {}, { repeat: { every: 5 * 60 * 1000 }, jobId: JOB_NAME });
}

export function startPartsCheckoutExpiryWorker(): Worker {
  return new Worker(
    QUEUE_NAME,
    async () => {
      await expireCheckouts();
    },
    { connection: redis, ...sharedWorkerOptions },
  );
}
