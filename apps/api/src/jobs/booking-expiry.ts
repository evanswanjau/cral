import { Queue, Worker } from "bullmq";
import { redis } from "../lib/redis.js";
import { sharedWorkerOptions } from "./queue.js";
import { expireStaleBookingRequests, releaseEndedDepositHolds } from "../modules/bookings/service.js";
import { sweepHolds } from "../modules/bookings/hold-sweep.js";
import { notifyOverdueHandovers } from "../modules/admin-notifications/service.js";

const QUEUE_NAME = "booking-request-expiry";
const JOB_NAME = "expire-stale-requests";

/**
 * Sweeps `requested` bookings past their 12h response window (spec §14)
 * to `expired`, and accepted, unpaid hires past their hold (hire safety
 * HS3). Every 5 minutes: a pay window can be as short as an hour, so dates
 * mustn't stay blocked for long after it ends.
 */
const EVERY_MS = 5 * 60 * 1000;

export const bookingExpiryQueue = new Queue(QUEUE_NAME, { connection: redis });

export async function scheduleBookingExpirySweep(): Promise<void> {
  // BullMQ keys a repeat by its interval, so changing the interval leaves
  // the old one (15 minutes before HS3) running beside the new one.
  for (const job of await bookingExpiryQueue.getRepeatableJobs()) {
    if (Number(job.every) !== EVERY_MS) await bookingExpiryQueue.removeRepeatableByKey(job.key);
  }
  await bookingExpiryQueue.add(
    JOB_NAME,
    {},
    {
      repeat: { every: EVERY_MS },
      jobId: JOB_NAME,
    },
  );
}

export function startBookingExpiryWorker(): Worker {
  return new Worker(
    QUEUE_NAME,
    async () => {
      // Holds first: a released one gives waiting requests fresh time before
      // the next line looks at their clocks.
      await sweepHolds();
      await expireStaleBookingRequests();
      // Returned hires whose deposit hold has ended, so paid ones can join
      // their owner's next payout run (hire safety HS2).
      await releaseEndedDepositHolds();
      // The same pass tells Ops of overdue pickups and
      // returns (the Portal bell, 2026-12-17); each is said once.
      await notifyOverdueHandovers();
    },
    { connection: redis, ...sharedWorkerOptions },
  );
}
