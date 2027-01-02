import { Queue, Worker } from "bullmq";
import { redis } from "../lib/redis.js";
import { sharedWorkerOptions } from "./queue.js";
import { expireStaleBookingRequests, releaseEndedDepositHolds } from "../modules/bookings/service.js";
import { notifyOverdueHandovers } from "../modules/admin-notifications/service.js";

const QUEUE_NAME = "booking-request-expiry";
const JOB_NAME = "expire-stale-requests";

/**
 * Sweeps `requested` bookings past their 12h response window (spec §14)
 * to `expired`. Same plumbing shape as jobs/merchant-reminders.ts — every
 * 15 minutes is frequent enough that a hirer's refund-on-expiry never
 * lags more than a few minutes behind the actual deadline.
 */
export const bookingExpiryQueue = new Queue(QUEUE_NAME, { connection: redis });

export async function scheduleBookingExpirySweep(): Promise<void> {
  await bookingExpiryQueue.add(
    JOB_NAME,
    {},
    {
      repeat: { every: 15 * 60 * 1000 },
      jobId: JOB_NAME,
    },
  );
}

export function startBookingExpiryWorker(): Worker {
  return new Worker(
    QUEUE_NAME,
    async () => {
      await expireStaleBookingRequests();
      // Returned hires whose deposit hold has ended, so paid ones can join
      // their owner's next payout run (hire safety HS2).
      await releaseEndedDepositHolds();
      // The same quarter-hourly pass tells Ops of overdue pickups and
      // returns (the Portal bell, 2026-12-17); each is said once.
      await notifyOverdueHandovers();
    },
    { connection: redis, ...sharedWorkerOptions },
  );
}
