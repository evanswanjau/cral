import { afterAll, describe, expect, it } from "vitest";
import request from "supertest";
import { randomInt } from "node:crypto";
import { ulid } from "ulid";
import { createApp } from "../../../app.js";
import { db } from "../../../db/client.js";
import {
  accessTokenFor,
  copyTestBooking,
  createTestBooking,
  createVerifiedTestUser,
  deleteTestHires,
  markBookingPaid,
} from "../../../test/helpers.js";
import { releaseEndedDepositHolds } from "../../bookings/service.js";
import { cutDuePayoutRuns } from "../schedule.js";
import { payableBookings, payoutPosition } from "../service.js";

/**
 * Owners are paid for paid hires (hire safety HS2). The sweep covers the
 * whole table and the suite shares one database, so these hires were
 * returned 100 days ago and the sweep is told it is then: no other test's
 * booking is old enough to be released by it.
 */

const app = createApp();
const userIds: string[] = [];
const merchantIds: string[] = [];
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const RETURNED = new Date(Date.now() - 100 * DAY);
const afterReturn = (hours: number) => new Date(RETURNED.getTime() + hours * HOUR);
const MONDAY = new Date("2026-10-12T04:00:00Z"); // 07:00 Nairobi

afterAll(async () => {
  const runIds = (await db("payout_runs").whereIn("merchant_id", merchantIds).pluck("id")) as string[];
  await db("payout_run_lines").whereIn("payout_run_id", runIds).delete();
  await db("payout_runs").whereIn("id", runIds).delete();
  await db("notifications").whereIn("merchant_id", merchantIds).delete();
  await deleteTestHires(userIds);
  await db.destroy();
});

/** A returned hire, unpaid, still inside its 24-hour hold; the owner has a verified M-Pesa line. */
async function returnedHire(overrides: Record<string, unknown> = {}) {
  const hirer = await createVerifiedTestUser();
  const b = await createTestBooking(hirer.userId, {
    status: "completed",
    pickup_at: new Date(RETURNED.getTime() - 2 * DAY),
    dropoff_at: RETURNED,
    returned_at: RETURNED,
    deposit_release_at: afterReturn(24),
    ...overrides,
  });
  userIds.push(hirer.userId, b.ownerUserId);
  merchantIds.push(b.merchantId);
  await db("users")
    .where({ id: b.ownerUserId })
    .update({ phone: `+2541${randomInt(10_000_000, 99_999_999)}`, phone_verified: true });
  return b;
}

const payableIds = async (merchantId: string) => (await payableBookings(db, merchantId)).map((b) => b.id);
const bookingOf = (id: string) => db("bookings").where({ id }).first();
const releasesOf = (id: string) => db("audit_log").where({ entity_id: id, action: "booking.deposit_hold_released" });

describe("payable hires", () => {
  it("a paid, returned hire is payable once its 24 h hold has passed, not before", async () => {
    const h = await returnedHire();
    await markBookingPaid(h.bookingId);

    await releaseEndedDepositHolds(afterReturn(23));
    expect((await bookingOf(h.bookingId)).deposit_released).toBe(false);
    expect(await payableIds(h.merchantId)).toEqual([]);

    await releaseEndedDepositHolds(afterReturn(24));
    expect((await bookingOf(h.bookingId)).deposit_released).toBe(true);
    expect(await payableIds(h.merchantId)).toEqual([h.bookingId]);
  });

  it("a claim moves that to 48 h after return", async () => {
    const returnedAt = new Date(Date.now() - 2 * HOUR);
    const h = await returnedHire({ returned_at: returnedAt, deposit_release_at: new Date(returnedAt.getTime() + 24 * HOUR) });
    await markBookingPaid(h.bookingId);
    const res = await request(app)
      .post(`/merchant/bookings/${h.bookingId}/reports`)
      .set({ Authorization: `Bearer ${await accessTokenFor(h.ownerUserId)}`, "Idempotency-Key": ulid() })
      .send({ kind: "claim", category: "cleaning", description: "Returned with mud through the cabin.", amount: 10_000 });
    expect(res.status).toBe(201);

    const claimed = await bookingOf(h.bookingId);
    const held = claimed.deposit_release_at.getTime() - claimed.returned_at.getTime();
    expect(held).toBe(48 * HOUR);

    // A claim can only be filed on a fresh return, so the hire moves back to
    // the old dates with the hold the claim gave it.
    await db("bookings")
      .where({ id: h.bookingId })
      .update({ returned_at: RETURNED, deposit_release_at: new Date(RETURNED.getTime() + held) });
    await releaseEndedDepositHolds(afterReturn(47));
    expect(await payableIds(h.merchantId)).toEqual([]);
    await releaseEndedDepositHolds(afterReturn(48));
    expect(await payableIds(h.merchantId)).toEqual([h.bookingId]);
  });

  it("an unpaid completed hire is released but never payable, and is in no run", async () => {
    const h = await returnedHire();
    await releaseEndedDepositHolds(afterReturn(25));

    expect((await bookingOf(h.bookingId)).deposit_released).toBe(true);
    expect(await payableIds(h.merchantId)).toEqual([]);
    expect(await cutDuePayoutRuns(MONDAY, [h.merchantId])).toMatchObject({ cut: 0, skipped: [] });
    expect(await db("payout_run_lines").where({ booking_id: h.bookingId })).toHaveLength(0);
  });

  it("a hire with only the deposit paid is never payable, and is not clearing", async () => {
    const h = await returnedHire();
    const paymentId = await markBookingPaid(h.bookingId);
    await db("payment_requests").where({ id: paymentId }).update({ purpose: "deposit", amount_amount: 75_000 });
    expect((await payoutPosition(h.merchantId)).clearing).toEqual([]);

    await releaseEndedDepositHolds(afterReturn(25));
    expect((await bookingOf(h.bookingId)).deposit_released).toBe(true);
    expect(await payableIds(h.merchantId)).toEqual([]);
    expect(await cutDuePayoutRuns(MONDAY, [h.merchantId])).toMatchObject({ cut: 0, skipped: [] });
  });

  it("a second sweep changes nothing and writes no second audit row", async () => {
    const h = await returnedHire();
    // No release date (the seeds' hires): never released.
    const undated = await copyTestBooking(h.bookingId, { deposit_release_at: null });

    expect(await releaseEndedDepositHolds(afterReturn(25))).toBeGreaterThanOrEqual(1);
    const first = await bookingOf(h.bookingId);
    const audit = await releasesOf(h.bookingId);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ actor_type: "system", entity_type: "booking" });

    await releaseEndedDepositHolds(afterReturn(26));
    expect(await bookingOf(h.bookingId)).toEqual(first);
    expect(await releasesOf(h.bookingId)).toHaveLength(1);
    expect((await bookingOf(undated)).deposit_released).toBe(false);
    expect(await releasesOf(undated)).toHaveLength(0);
  });

  it("clearing counts paid confirmed/active/completed hires only", async () => {
    const h = await returnedHire();
    const paid = [h.bookingId];
    for (const status of ["confirmed", "active"]) {
      const fields = { status, returned_at: null, deposit_release_at: null };
      paid.push(await copyTestBooking(h.bookingId, fields));
      await copyTestBooking(h.bookingId, fields); // the same step, unpaid
    }
    await copyTestBooking(h.bookingId); // returned, unpaid
    const cancelled = await copyTestBooking(h.bookingId, { status: "cancelled" });
    for (const id of [...paid, cancelled]) await markBookingPaid(id);

    const position = await payoutPosition(h.merchantId);
    expect(position.clearing.map((b) => b.id).sort()).toEqual([...paid].sort());
    expect(position.clearingAmount).toBe(3 * 450_000);
    // A car that is out is out, paid for or not.
    expect(position.onHireCount).toBe(2);
  });

  it("the daily cut puts the paid hire on one run line with its merchant_net_amount", async () => {
    const h = await returnedHire();
    const unpaid = await copyTestBooking(h.bookingId);
    await markBookingPaid(h.bookingId);
    await releaseEndedDepositHolds(afterReturn(25));

    expect((await cutDuePayoutRuns(MONDAY, [h.merchantId])).cut).toBe(1);
    expect((await cutDuePayoutRuns(MONDAY, [h.merchantId])).cut).toBe(0);

    const runs = await db("payout_runs").where({ merchant_id: h.merchantId });
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ status: "scheduled", net_amount: 450_000 });
    const lines = await db("payout_run_lines").where({ payout_run_id: runs[0].id });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ booking_id: h.bookingId, net_amount: 450_000 });
    expect(await db("payout_run_lines").where({ booking_id: unpaid })).toHaveLength(0);
  });
});
