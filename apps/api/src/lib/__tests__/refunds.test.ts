import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Knex } from "knex";
import { ulid } from "ulid";
import { db } from "../../db/client.js";
import { generateId } from "../ids.js";
import { createTestBooking, createVerifiedTestUser } from "../../test/helpers.js";
import { executeRefund, recordRefund } from "../refunds.js";

/**
 * The one limit on money going back: the refunds on a payment never total
 * more than it took, whatever their reasons (owner, 2026-12-10).
 *
 * The console rail settles a send inside its own ack, so "sent, no answer
 * yet" and "failed" are written onto the rows here rather than driven
 * through it.
 */

type RefundReason = Parameters<typeof recordRefund>[1]["reason"];

const PAID = 500_000;
let hirerId = "";
let ownerId = "";
let merchantId = "";
let bookingId = "";
let paymentId = "";
const bookingIds: string[] = [];

beforeAll(async () => {
  hirerId = (await createVerifiedTestUser()).userId;
  const b = await createTestBooking(hirerId);
  bookingId = b.bookingId;
  ownerId = b.ownerUserId;
  merchantId = b.merchantId;
  bookingIds.push(bookingId);
});

async function clear() {
  const ids = (await db("refunds").whereIn("booking_id", bookingIds).pluck("id")) as string[];
  await db("disbursements").whereIn("refund_id", ids).delete();
  await db("refunds").whereIn("id", ids).delete();
  await db("payment_requests").whereIn("booking_id", bookingIds).delete();
}

beforeEach(async () => {
  await clear();
  paymentId = generateId("payment");
  await db("payment_requests").insert({
    id: paymentId,
    booking_id: bookingId,
    purpose: "full",
    amount_amount: PAID,
    amount_currency: "KES",
    phone: "+254712345678",
    status: "success",
    provider: "console",
    provider_request_id: ulid(),
    expires_at: new Date(),
  });
  // A cancellation refunds the payment that paid for the booking (HS1).
  await db("bookings").where({ id: bookingId }).update({ payment_request_id: paymentId });
});

afterAll(async () => {
  await clear();
  await db("bookings").whereIn("id", bookingIds).delete();
  await db("vehicles").where({ merchant_id: merchantId }).delete();
  await db("merchants").where({ id: merchantId }).delete();
  await db("sessions").whereIn("user_id", [hirerId, ownerId]).delete();
  await db("users").whereIn("id", [hirerId, ownerId]).delete();
  await db.destroy();
});

const record = (trx: Knex.Transaction, reason: RefundReason, amountCents?: number, requestId: string | null = null) =>
  recordRefund(trx, { bookingId, reason, actorId: null, requestId, ip: null, ...(amountCents === undefined ? {} : { amountCents }) });
const recordNow = (reason: RefundReason, amountCents?: number, requestId: string | null = null) =>
  db.transaction((trx) => record(trx, reason, amountCents, requestId));
const refunds = () => db("refunds").where({ payment_request_id: paymentId }).orderBy("id");
const refund = (id: string) => db("refunds").where({ id }).first();
const sends = (id: string) => db("disbursements").where({ refund_id: id });
const limited = (requestId: string) => db("audit_log").where({ request_id: requestId, action: "refund.limited" });

/** An attempt row for a refund, in a state the console rail never shows. */
async function attempt(refundId: string, state: { status: string; sent: boolean }) {
  await db("disbursements").insert({
    id: generateId("disbursement"),
    kind: "refund",
    refund_id: refundId,
    channel: "mpesa",
    destination: "+254712345678",
    amount_amount: PAID,
    amount_currency: "KES",
    sent_shillings: PAID / 100,
    message_reference: ulid(),
    status: state.status,
    provider: "console",
    sent_at: state.sent ? new Date() : null,
  });
}

describe("recording a refund", () => {
  it("skips a second reason once the payment is fully refunded, and the caller still commits", async () => {
    const rid = ulid();
    const first = await recordNow("declined");
    expect(first).toMatch(/^rfd_/);
    await executeRefund(first!, "CB-TEST");
    const second = await db.transaction(async (trx) => {
      const id = await record(trx, "hirer_cancelled", undefined, rid);
      // The transaction is still usable, and what the caller writes sticks.
      await trx("payment_requests").where({ id: paymentId }).update({ failure_reason: "still committed" });
      return id;
    });
    expect(second).toBeNull();
    expect(await refunds()).toHaveLength(1);
    expect((await db("payment_requests").where({ id: paymentId }).first()).failure_reason).toBe("still committed");
    const audit = await limited(rid);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ entity_type: "booking", entity_id: bookingId });
    expect(audit[0].after).toMatchObject({ payment_request_id: paymentId, reason: "hirer_cancelled", asked: PAID, room: 0, given: 0, why: "already_refunded" });
  });

  it("says when the refund in the way was recorded but never sent", async () => {
    const rid = ulid();
    await recordNow("declined");
    expect(await recordNow("expired", undefined, rid)).toBeNull();
    expect((await limited(rid))[0].after).toMatchObject({ room: 0, why: "refund_not_sent" });
  });

  it("caps a later reason at what is left of the payment", async () => {
    const rid = ulid();
    await recordNow("merchant_cancelled", 375_000);
    const id = await recordNow("declined", undefined, rid);
    expect((await refund(id!)).amount_amount).toBe(125_000);
    expect((await limited(rid))[0].after).toMatchObject({ asked: PAID, room: 125_000, given: 125_000 });
  });

  it("replays the same reason silently: one row, nothing to send, nothing logged", async () => {
    const rid = ulid();
    const id = await recordNow("declined");
    expect(await recordNow("declined", undefined, rid)).toBeNull();
    expect((await refunds()).map((r) => r.id)).toEqual([id]);
    expect(await limited(rid)).toHaveLength(0);
  });

  it("holds under two reasons recorded at once on two connections", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let recorded!: () => void;
    const firstIn = new Promise<void>((resolve) => (recorded = resolve));
    // The first transaction stays open, uncommitted, while the second asks.
    const one = db.transaction(async (trx) => {
      const id = await record(trx, "declined");
      recorded();
      await gate;
      return id;
    });
    await firstIn;
    const two = recordNow("hirer_cancelled");
    setTimeout(release, 300);
    await Promise.all([one, two]);
    const total = (await refunds()).reduce((n, r) => n + r.amount_amount, 0);
    expect(total).toBe(PAID);
  });

  it("counts a failed refund only if its money may have left", async () => {
    const cases = [
      { attempts: [], counts: false },
      { attempts: [{ status: "failed", sent: false }], counts: false },
      { attempts: [{ status: "failed", sent: true }], counts: true },
      { attempts: [{ status: "processing", sent: true }], counts: true },
      { attempts: [{ status: "pending", sent: false }], counts: true },
      { attempts: [{ status: "success", sent: true }], counts: true },
    ];
    for (const c of cases) {
      const ids = (await db("refunds").where({ booking_id: bookingId }).pluck("id")) as string[];
      await db("disbursements").whereIn("refund_id", ids).delete();
      await db("refunds").whereIn("id", ids).delete();
      const first = await recordNow("declined");
      await db("refunds").where({ id: first! }).update({ status: "failed" });
      for (const a of c.attempts) await attempt(first!, a);
      const rid = ulid();
      const second = await recordNow("expired", undefined, rid);
      if (c.counts) {
        expect(second, JSON.stringify(c)).toBeNull();
        expect((await limited(rid))[0].after).toMatchObject({ why: "earlier_refund_failed_after_send" });
      } else {
        expect(second, JSON.stringify(c)).toMatch(/^rfd_/);
      }
    }
  });
});

describe("sending a refund", () => {
  it("sends a fresh refund", async () => {
    const id = (await recordNow("declined"))!;
    await executeRefund(id, "CB-TEST");
    expect(await refund(id)).toMatchObject({ status: "success", failure_reason: null });
    expect((await sends(id)).map((d) => d.status)).toEqual(["success"]);
  });

  it("sends a failed refund that never left, once", async () => {
    const id = (await recordNow("declined"))!;
    await attempt(id, { status: "failed", sent: false });
    await executeRefund(id, "CB-TEST");
    expect((await refund(id)).status).toBe("success");
    expect((await sends(id)).map((d) => d.status).sort()).toEqual(["failed", "success"]);
  });

  it("never re-sends a refund whose attempt reached the rail, even one it refused", async () => {
    const id = (await recordNow("declined"))!;
    await attempt(id, { status: "failed", sent: true });
    await executeRefund(id, "CB-TEST");
    const after = await refund(id);
    expect(after.status).toBe("failed");
    expect(after.failure_reason).toBe("An earlier attempt may have gone out. Check with the bank before paying by hand.");
    expect((await sends(id)).map((d) => d.status)).toEqual(["failed"]);
  });

  it("blocks a re-send when another reason has since refunded the payment", async () => {
    const first = (await recordNow("declined"))!;
    await db("refunds").where({ id: first }).update({ status: "failed" });
    const second = (await recordNow("expired"))!;
    await executeRefund(second, "CB-TEST");
    expect((await refund(second)).status).toBe("success");

    await db("refunds").where({ id: first }).update({ status: "pending" });
    await executeRefund(first, "CB-TEST");
    const blocked = await refund(first);
    expect(blocked.status).toBe("failed");
    expect(blocked.failure_reason).toMatch(/^Not sent: it would pass what the payment took/);
    expect(await sends(first)).toHaveLength(0);
  });

  it("sends only the first of two unsent refunds that together pass the payment", async () => {
    const first = (await recordNow("declined"))!;
    const second = generateId("refund");
    await db("refunds").insert({ ...(await refund(first)), id: second, reason: "expired" });
    await executeRefund(first, "CB-TEST");
    await executeRefund(second, "CB-TEST");
    expect((await refunds()).map((r) => r.status).sort()).toEqual(["failed", "success"]);
    expect(await sends(second)).toHaveLength(0);
  });

  it("does not mark a refund failed while its send is still out", async () => {
    const id = (await recordNow("declined"))!;
    await attempt(id, { status: "processing", sent: true });
    await executeRefund(id, "CB-TEST");
    expect((await refund(id)).status).toBe("pending");
    expect(await sends(id)).toHaveLength(1);
  });

  it("still marks a refund with no usable phone failed", async () => {
    await db("payment_requests").where({ id: paymentId }).update({ phone: "nope" });
    const id = (await recordNow("declined"))!;
    await executeRefund(id, "CB-TEST");
    expect(await refund(id)).toMatchObject({ status: "failed" });
    expect((await refund(id)).failure_reason).toMatch(/no usable phone/);
  });
});
