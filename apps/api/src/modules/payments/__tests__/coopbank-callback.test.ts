import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { ulid } from "ulid";
import { createApp } from "../../../app.js";
import { db } from "../../../db/client.js";
import { generateId } from "../../../lib/ids.js";
import { resetCoopTokenCacheForTests } from "../../../adapters/coopbank/client.js";
import type { DisbursementAdapter } from "../../../adapters/disbursement/types.js";
import { createTestBooking, createVerifiedTestUser } from "../../../test/helpers.js";
import { handleCoopCallback } from "../coopbank-callback.js";

/**
 * `POST /payments/coopbank/callback` - a trigger, not evidence. Co-op
 * calls it without credentials, so the body's claims are ignored and the
 * result comes from Co-op's own STK Status Enquiry (fetch is stubbed with
 * the answer production gave for the live KES 1 test on 2026-11-09).
 */

const app = createApp();
const userIds: string[] = [];
const merchantIds: string[] = [];
const bookingIds: string[] = [];
const runIds: string[] = [];

beforeEach(() => {
  process.env.COOPBANK_CONSUMER_KEY = "key";
  process.env.COOPBANK_CONSUMER_SECRET = "secret";
  process.env.COOPBANK_USER_ID = "CRUZRIDEAUTO";
  delete process.env.COOPBANK_TOKEN_URL;
  delete process.env.COOPBANK_API_BASE_URL;
  resetCoopTokenCacheForTests();
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.COOPBANK_CONSUMER_KEY;
  delete process.env.COOPBANK_CONSUMER_SECRET;
  delete process.env.COOPBANK_USER_ID;
});

afterAll(async () => {
  await db("disbursements").whereIn("payout_run_id", runIds).delete();
  await db("payout_runs").whereIn("id", runIds).delete();
  await db("payment_requests").whereIn("booking_id", bookingIds).delete();
  await db("bookings").whereIn("id", bookingIds).delete();
  await db("vehicles").whereIn("merchant_id", merchantIds).delete();
  await db("merchants").whereIn("id", merchantIds).delete();
  await db("sessions").whereIn("user_id", userIds).delete();
  await db("users").whereIn("id", userIds).delete();
  await db.destroy();
});

async function testBooking() {
  const hirer = await createVerifiedTestUser();
  const booking = await createTestBooking(hirer.userId);
  userIds.push(hirer.userId, booking.ownerUserId);
  merchantIds.push(booking.merchantId);
  bookingIds.push(booking.bookingId);
  return booking;
}

/** A pending Co-op STK request for KES 750 on a fresh booking. */
async function pendingCoopPayment(): Promise<{ reference: string; bookingId: string }> {
  const booking = await testBooking();
  const reference = ulid();
  await db("payment_requests").insert({
    id: generateId("payment"),
    booking_id: booking.bookingId,
    purpose: "deposit",
    phone: "+254712345678",
    amount_amount: 75_000,
    amount_currency: "KES",
    provider: "coopbank",
    provider_request_id: reference,
    status: "pending",
    expires_at: new Date(Date.now() + 10 * 60_000),
  });
  return { reference, bookingId: booking.bookingId };
}

/** The STK Status Enquiry answer production returned on 2026-11-09, for `amount` shillings. */
function stkSuccess(reference: string, amount = "750.0") {
  return {
    MessageReference: reference,
    MessageDateTime: "2026-11-09T10:11:31",
    MessageCode: "0",
    MessageDescription: "FULL SUCCESS",
    MessageDetails: "Transaction processed successfully",
    TransactionMetadata: {
      Items: [
        { Name: "Amount", Value: amount },
        { Name: "PhoneNumber", Value: "254712345678" },
        { Name: "Narration", Value: "CRAL CB-261109-001~UK94J2GG2D~2026-11-09" },
      ],
    },
    OtherInfo: [{ Name: "", Value: "" }],
  };
}

/** Stubs the token grant and one STK Status answer; returns the mock. */
function stubEnquiry(body: unknown, status = 200) {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: "tok" }), { status: 200 }))
    .mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

/** Whatever Co-op's callback says - none of it is believed. */
function coopCallback(reference: string, overrides: Record<string, unknown> = {}) {
  return { MessageReference: reference, MessageCode: "0", TransactionID: "FORGED0001", TransactionAmount: "750", ...overrides };
}

async function rowFor(reference: string) {
  return db("payment_requests").where({ provider_request_id: reference }).first();
}

describe("POST /payments/coopbank/callback", () => {
  it("settles from the STK Status Enquiry, with the receipt read from its narration", async () => {
    const { reference, bookingId } = await pendingCoopPayment();
    const fetchMock = stubEnquiry(stkSuccess(reference));

    const res = await request(app).post("/payments/coopbank/callback").send(coopCallback(reference));
    expect(res.status).toBe(200);
    expect(res.body.MessageCode).toBe("0");

    expect(fetchMock.mock.calls[1]![0]).toContain("/Enquiry/STK/1.0.0/");
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body)).toEqual({ MessageReference: reference, UserId: "CRUZRIDEAUTO" });
    const row = await rowFor(reference);
    expect(row.status).toBe("success");
    // Co-op's answer, not the callback's "FORGED0001".
    expect(row.provider_receipt).toBe("UK94J2GG2D");
    expect((await db("bookings").where({ id: bookingId }).first()).payment_request_id).toBe(row.id);
  });

  it("needs no credentials, and a forged success changes nothing when Co-op doesn't know the reference", async () => {
    const { reference } = await pendingCoopPayment();
    stubEnquiry({ MessageReference: reference, MessageCode: "-13", MessageDescription: "Message Reference does not exist" });

    const res = await request(app).post("/payments/coopbank/callback").send(coopCallback(reference));
    expect(res.status).toBe(200);
    expect((await rowFor(reference)).status).toBe("pending");
  });

  it("fails a success for the wrong amount, by Co-op's own figure", async () => {
    const { reference } = await pendingCoopPayment();
    stubEnquiry(stkSuccess(reference, "1.0"));
    await request(app).post("/payments/coopbank/callback").send(coopCallback(reference));
    expect((await rowFor(reference)).status).toBe("failed");
  });

  it("ignores an answer about a different reference", async () => {
    const { reference } = await pendingCoopPayment();
    stubEnquiry(stkSuccess(ulid()));
    await request(app).post("/payments/coopbank/callback").send(coopCallback(reference));
    expect((await rowFor(reference)).status).toBe("pending");
  });

  it("asks Co-op nothing about a reference that isn't an open request of ours", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    for (const body of [coopCallback(ulid()), { Body: { stkCallback: {} } }, { MessageReference: 42 }]) {
      const res = await request(app).post("/payments/coopbank/callback").send(body);
      expect(res.status).toBe(200);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("answers 200 and leaves the request pending when the lookup fails", async () => {
    const { reference } = await pendingCoopPayment();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("ETIMEDOUT")));
    const res = await request(app).post("/payments/coopbank/callback").send(coopCallback(reference));
    expect(res.status).toBe(200);
    expect((await rowFor(reference)).status).toBe("pending");
  });
});

describe("handleCoopCallback for a transfer", () => {
  it("settles a payout from Transaction Status, not from the callback", async () => {
    const booking = await testBooking();
    const runId = generateId("payoutRun");
    await db("payout_runs").insert({
      id: runId,
      ref: `PO-T${runId.slice(-8)}`,
      merchant_id: booking.merchantId,
      status: "processing",
      run_date: "2026-11-09",
      gross_amount: 500_000,
      gross_currency: "KES",
      commission_amount: 50_000,
      commission_currency: "KES",
      net_amount: 450_000,
      net_currency: "KES",
      destination_method: "mpesa",
      destination_detail: "0712345678",
      destination_account_name: "Test Merchant",
    });
    runIds.push(runId);
    const reference = ulid();
    await db("disbursements").insert({
      id: generateId("disbursement"),
      kind: "payout",
      payout_run_id: runId,
      channel: "mpesa",
      destination: "+254712345678",
      amount_amount: 450_000,
      amount_currency: "KES",
      sent_shillings: 4500,
      message_reference: reference,
      status: "processing",
      provider: "coopbank",
      sent_at: new Date(),
    });

    const queryStatus = vi.fn(async (r: string) => ({ reference: r, succeeded: true, transactionId: "T9", failureReason: null }));
    const disbursements: DisbursementAdapter = { provider: "coopbank", send: vi.fn(), queryStatus };
    const queryStk = vi.fn();

    const outcome = await handleCoopCallback(
      { MessageReference: reference, Destinations: [{ ResponseCode: "1" }] },
      { ip: null, requestId: null },
      { queryStk, disbursements },
    );
    expect(outcome).toBe("settled");
    expect(queryStatus).toHaveBeenCalledWith(reference);
    expect(queryStk).not.toHaveBeenCalled();
    expect((await db("payout_runs").where({ id: runId }).first()).status).toBe("paid");
  });
});
