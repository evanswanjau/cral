import { ulid } from "ulid";
import { compactRef } from "../../lib/booking-ref.js";
import { ApiError, kes, type Money } from "@cral/types";
import { db } from "../../db/client.js";
import { generateId } from "../../lib/ids.js";
import { normalizePhone } from "../../lib/identifier.js";
import { writeAuditEntry } from "../../lib/audit.js";
import { paymentAdapter } from "../../lib/adapters.js";
import type { ParsedCallback } from "../../adapters/payment/index.js";
import type { BookingRow } from "../bookings/db-types.js";
import { executeRefund, recordBookingPaymentRefund } from "../../lib/refunds.js";
import { declineDatesTaken } from "../../lib/booking-closed.js";
import { endHold, payDeadlinePassed } from "../../lib/booking-hold.js";
import { noticePaid } from "../../lib/booking-notices.js";
import { bookingPapers } from "../../lib/renter-papers.js";
import {
  enqueueDriverJobSms,
  enqueueNotificationDelivery,
  enqueueRenterNotificationDelivery,
} from "../../jobs/notification-delivery.js";
import { applyOrderPayment, orderRefFor } from "../garage/order-settlement.js";
import { applyInvoicePayment } from "../sale-fees/service.js";
import { applyCheckoutPayment } from "../parts-orders/settlement.js";

export interface RequestContext {
  ip: string | null;
  requestId: string | null;
}

export interface PaymentRequestRow {
  id: string;
  /** Exactly one of `booking_id` / `order_id` / `checkout_id` is set (DB CHECK). */
  booking_id: string | null;
  /** A garage order's payment (Phase 4 GS3), with the quote it pays. */
  order_id: string | null;
  quote_id: string | null;
  /** A parts store checkout's one payment for every shop in it (Phase 5 PT7). */
  checkout_id: string | null;
  /** A merchant paying CRAL an invoice - a boost or a listing fee on a car for sale (Phase 6 CS4). */
  invoice_id: string | null;
  purpose: "deposit" | "full" | "order" | "checkout" | "invoice";
  amount_amount: number;
  amount_currency: string;
  phone: string;
  status: "pending" | "success" | "failed" | "cancelled";
  provider: string;
  provider_request_id: string | null;
  provider_receipt: string | null;
  raw_callback: unknown;
  failure_reason: string | null;
  expires_at: Date;
  created_at: Date;
  updated_at: Date;
}

const STK_EXPIRY_MINUTES = 5;

function amountFor(booking: BookingRow, purpose: "deposit" | "full"): number {
  return purpose === "deposit" ? booking.deposit_amount : booking.gross_amount;
}

/** A renter initiating M-Pesa payment on their own booking. */
export async function initiatePayment(
  userId: string,
  bookingId: string,
  input: { purpose: "deposit" | "full"; phone: string },
  ctx: RequestContext,
): Promise<{ payment_request_id: string; status: string }> {
  const booking = await db<BookingRow>("bookings").where({ id: bookingId, hirer_id: userId }).first();
  if (!booking) {
    throw new ApiError({
      status: 404,
      type: "not_found",
      code: "booking_not_found",
      message: "That booking doesn't exist on your account.",
    });
  }

  /**
   * **The owner accepts first, then the renter pays** (owner's call,
   * 2026-09-21 - reverses the 2026-09-20 call that had moved payment
   * ahead of the owner's answer, restoring the original 2026-09-19
   * gate). A `requested` booking is not payable: nobody holds those
   * dates yet, and taking money for a hire an owner may decline is what
   * created the refund obligation in the first place.
   *
   * Every other status is refused for the same reason - paying a
   * `declined`, `expired` or `cancelled` booking is money for dates
   * nobody holds. `active` is payable so a hire that started on a failed
   * prompt can still settle.
   *
   * The "only once" half of the guard is unchanged - see the
   * `already_paid` check below.
   */
  if (booking.status !== "confirmed" && booking.status !== "active") {
    throw new ApiError({
      status: 409,
      type: "conflict",
      code: "booking_not_payable",
      message:
        booking.status === "requested" || booking.status === "quote_requested"
          ? "Wait for the owner to accept this request before paying."
          : booking.status === "quoted"
            ? "Accept the quote first, then pay."
          : `A ${booking.status} booking can't be paid.`,
    });
  }
  const settled = await db<PaymentRequestRow>("payment_requests")
    .where({ booking_id: booking.id })
    .whereIn("status", ["pending", "success"])
    .orderBy("created_at", "desc")
    .first();
  if (settled?.status === "success") {
    throw new ApiError({
      status: 409,
      type: "conflict",
      code: "already_paid",
      message: "This booking is already paid.",
    });
  }
  // An in-flight prompt that hasn't expired yet is returned as-is rather
  // than pushing a second prompt at the same phone.
  if (settled?.status === "pending" && settled.expires_at.getTime() > Date.now()) {
    return { payment_request_id: settled.id, status: settled.status };
  }

  // The dates are as good as released, even if the sweep hasn't run yet
  // (hire safety HS3): money taken now would only have to go back.
  if (await payDeadlinePassed(booking)) {
    throw new ApiError({
      status: 409,
      type: "conflict",
      code: "hold_ended",
      message: "The time to pay for these dates has passed. Send a new request if you still need them.",
    });
  }

  // No money until Ops has cleared the papers this hire needs (owner's
  // decision 3, 2026-11-26, H5). Before this, a renter could pay and only
  // learn at the car that the keys were waiting on a review
  // (`hirer_documents_not_accepted` on pickup). The renter sees "Papers
  // being checked" in place of Pay; this is the same rule, server-side.
  const papers = await bookingPapers(booking);
  if (!papers.cleared) {
    throw new ApiError({
      status: 422,
      type: "validation_error",
      code: "papers_not_cleared",
      message: "CRAL is still checking your papers for this hire. You can pay once they're cleared.",
      field: "documents",
    });
  }

  const phone = normalizePhone(input.phone);
  if (!phone) {
    throw new ApiError({
      status: 422,
      type: "validation_error",
      code: "invalid_phone",
      message: "That doesn't look like a valid phone number.",
      field: "phone",
    });
  }

  return startStkPush({
    subject: { bookingId: booking.id },
    purpose: input.purpose,
    amountCents: amountFor(booking, input.purpose),
    phone,
    ref: booking.ref,
    userId,
    ctx,
  });
}

/**
 * Writes the `payment_requests` row, pushes the prompt and stamps the
 * provider's correlator. Shared by a booking's pay and a garage order's
 * pay (Phase 4 GS3) so there is one copy of the push order; the settle
 * rules are `applySettlement`'s.
 */
export async function startStkPush(input: {
  subject: { bookingId: string } | { orderId: string; quoteId: string } | { checkoutId: string } | { invoiceId: string };
  purpose: PaymentRequestRow["purpose"];
  amountCents: number;
  /** Already normalised. */
  phone: string;
  /** The plated ref the payer sees in the prompt. */
  ref: string;
  userId: string;
  ctx: RequestContext;
}): Promise<{ payment_request_id: string; status: string }> {
  const { purpose, amountCents, phone, userId, ctx } = input;
  const subject =
    "bookingId" in input.subject
      ? { booking_id: input.subject.bookingId, order_id: null, quote_id: null, checkout_id: null, invoice_id: null }
      : "checkoutId" in input.subject
        ? { booking_id: null, order_id: null, quote_id: null, checkout_id: input.subject.checkoutId, invoice_id: null }
        : "invoiceId" in input.subject
          ? { booking_id: null, order_id: null, quote_id: null, checkout_id: null, invoice_id: input.subject.invoiceId }
          : { booking_id: null, order_id: input.subject.orderId, quote_id: input.subject.quoteId, checkout_id: null, invoice_id: null };
  // Ours, generated before the call. A raw ulid() is 26 chars, inside
  // Co-op's 27-char `MessageReference` limit; a prefixed id (e.g.
  // "pay_...") would not fit.
  const messageReference = ulid();

  /**
   * **The row is written before the prompt goes out** (2026-09-22, with
   * the Daraja adapter). It used to be the other way round - push first,
   * insert after - which had two problems:
   *
   * 1. If the push succeeded and the insert then failed, the renter was
   *    charged and no row existed at all. Nothing could settle that
   *    payment, or even show it had happened. That is the worst failure
   *    available here, and ordering it this way removes it.
   * 2. Daraja issues its own correlator (`CheckoutRequestID`) rather than
   *    echoing ours, so the row has to exist to be stamped with it.
   *
   * The cost is an orphan `pending` row when the push itself throws,
   * which the catch below marks `failed` - and `expires_at` would retire
   * anyway. A `failed` row doesn't block a retry; only `pending` and
   * `success` do.
   */
  const row = await db.transaction(async (trx) => {
    const [inserted] = await trx<PaymentRequestRow>("payment_requests")
      .insert({
        id: generateId("payment"),
        ...subject,
        purpose,
        amount_amount: amountCents,
        amount_currency: "KES",
        phone,
        status: "pending",
        provider: process.env.PAYMENT_ADAPTER ?? "console",
        provider_request_id: messageReference,
        expires_at: new Date(Date.now() + STK_EXPIRY_MINUTES * 60 * 1000),
      })
      .returning("*");
    if (!inserted) throw new Error("Failed to record payment request");

    await writeAuditEntry(trx, {
      actorType: "user",
      actorId: userId,
      action: "payment.initiated",
      entityType: subject.order_id ? "order" : subject.checkout_id ? "checkout" : subject.invoice_id ? "invoice" : "booking",
      entityId: (subject.order_id ?? subject.checkout_id ?? subject.invoice_id ?? subject.booking_id)!,
      after: {
        payment_request_id: inserted.id,
        ...(subject.quote_id ? { quote_id: subject.quote_id } : {}),
        purpose,
        amount_amount: amountCents,
      },
      ip: ctx.ip,
      requestId: ctx.requestId,
    });

    return inserted;
  });

  let result;
  try {
    result = await paymentAdapter.initiateStkPush({
      messageReference,
      phone,
      amountCents,
      narration: `CRAL ${input.ref}`,
      accountReference: compactRef(input.ref),
    });
  } catch (err) {
    await db<PaymentRequestRow>("payment_requests")
      .where({ id: row.id })
      .update({
        status: "failed",
        failure_reason: err instanceof Error ? err.message : "The prompt could not be sent.",
      });
    throw err;
  }

  /**
   * Re-stamp the correlator for a provider that issues its own. See
   * `PaymentAdapter.correlatesOn` - for Daraja this is the only value the
   * callback carries back, so a row still holding our ulid could never be
   * matched. For Co-op this is a no-op: it echoes what we sent.
   *
   * There is a window here where a callback could land before the stamp.
   * It isn't reachable in practice - the ack returns before Safaricom has
   * even drawn the PIN prompt, let alone had it answered - and the
   * alternative (inventing a correlator the provider doesn't accept) is
   * not available.
   */
  if (paymentAdapter.correlatesOn === "provider" && result.providerRef) {
    await db<PaymentRequestRow>("payment_requests")
      .where({ id: row.id })
      .update({ provider_request_id: result.providerRef });
  }

  return { payment_request_id: row.id, status: row.status };
}

/**
 * Applies a provider's async result to the booking it belongs to.
 *
 * **The wire format is the adapter's business, the settle rules are
 * this function's** (2026-09-22, when Daraja landed beside Co-op).
 * `paymentAdapter.parseCallback` reduces whatever arrived to a
 * `ParsedCallback`; everything below is one copy of the rules, applied
 * the same way whichever rail is live. A second copy per provider is how
 * two rails drift apart.
 *
 * Idempotent by construction: `provider_request_id` is unique, and a
 * second callback for an already-decided row is a no-op rather than a
 * double-credit.
 *
 * Returns quietly for a payload this adapter doesn't recognise. Each
 * provider has its own callback URL, and a body arriving at the wrong one
 * - or from the rail that is no longer configured - must be ignored, not
 * made to 500 and invite a retry loop.
 */
export async function handleCallback(
  rawBody: unknown,
  ctx: RequestContext,
  parse: (body: unknown) => ParsedCallback | null = (body) => paymentAdapter.parseCallback(body),
): Promise<void> {
  const parsed = parse(rawBody);
  if (!parsed) {
    throw new ApiError({
      status: 422,
      type: "validation_error",
      code: "unrecognised_callback_shape",
      message: "Callback payload didn't match the configured provider's shape.",
    });
  }

  await applySettlement(parsed, rawBody, ctx);
}

/** A booking that can still take its payment. A `completed` hire was used, so its money is owed. */
const PAYMENT_APPLIES: ReadonlyArray<BookingRow["status"]> = ["confirmed", "active", "completed"];

/**
 * The settle rules themselves - one copy, independent of any provider's
 * wire format. `handleCallback` reaches here once the adapter has
 * reduced its own callback body to a `ParsedCallback`.
 *
 * Kept separate from `handleCallback` rather than inlined into it: the
 * split is what lets a second rail be added by writing a `parseCallback`
 * and nothing else. A copy of these rules per provider is how two rails
 * come to disagree about what "paid" means.
 *
 * It had a second caller, `devSettlePayment`, until that was removed on
 * 2026-09-22 with the rest of the dev settler - see CLAUDE.md.
 */
export async function applySettlement(
  parsed: ParsedCallback,
  rawBody: unknown,
  ctx: RequestContext,
  /** Who decided, for the audit row: the provider's callback, or our own status lookup. */
  via: "callback" | "status-query" = "callback",
): Promise<void> {
  // Money that arrived for something that can no longer take it (paid twice,
  // or cancelled while the prompt was open) goes back after commit. `ref` is
  // the refund's narration; an order's is looked up once we're out of here.
  const refundsToSend: Array<{ refundId: string; ref: string } | { refundId: string; orderId: string }> = [];
  const merchantNotices: Array<{ merchantId: string; id: string }> = [];
  // Bookings with a driver whose payment just landed: the driver is texted
  // after commit (DR4, `jobs/driver-job-sms.ts`).
  const driverJobs: string[] = [];
  const renterNotices: string[] = [];
  await db.transaction(async (trx) => {
    const existing = await trx<PaymentRequestRow>("payment_requests")
      .where({ provider_request_id: parsed.reference })
      .forUpdate()
      .first();
    if (!existing) {
      // Not one of ours, or already purged - nothing to update, and
      // returning 200 keeps the provider from retrying indefinitely.
      return;
    }
    if (existing.status !== "pending") return; // already decided - idempotent no-op

    /**
     * **A success has to be for the right amount.** The callback endpoint
     * is unauthenticated at the network level for at least one provider
     * (see routes.ts), so `provider_request_id` alone is a weak claim: it
     * is guessable in principle, and anything that learned one could
     * otherwise mark a booking paid. Checking the figure the provider
     * says it took against the figure we asked for closes the gap that
     * actually matters - being credited for money nobody sent.
     *
     * Recorded as `failed` rather than ignored: a real mismatch means
     * something is wrong that a human needs to see, and leaving the row
     * `pending` would just let it expire silently.
     */
    const expectedShillings = Math.round(existing.amount_amount / 100);
    const amountMismatch =
      parsed.succeeded &&
      parsed.amountShillings !== null &&
      parsed.amountShillings !== expectedShillings;

    const succeeded = parsed.succeeded && !amountMismatch;

    await trx<PaymentRequestRow>("payment_requests")
      .where({ id: existing.id })
      .update({
        status: succeeded ? "success" : "failed",
        provider_receipt: succeeded ? parsed.receipt : null,
        failure_reason: amountMismatch
          ? `Provider reported KES ${parsed.amountShillings} against an expected KES ${expectedShillings}.`
          : succeeded
            ? null
            : parsed.failureReason,
        raw_callback: JSON.stringify(rawBody),
      });

    if (succeeded && existing.booking_id) {
      // Locked, so a cancel at the same moment either commits first (and this
      // money goes back below) or waits and finds the payment to refund (HS1).
      // The payment row is locked above: payment first, then booking.
      const booking = await trx<BookingRow>("bookings")
        .where({ id: existing.booking_id })
        .forUpdate()
        .first();
      if (!booking) throw new Error(`Payment ${existing.id} has no booking`);
      const unusable = booking.payment_request_id
        ? ("booking_duplicate" as const)
        : PAYMENT_APPLIES.includes(booking.status)
          ? null
          : ("booking_closed" as const);
      if (unusable) {
        const refundId = await recordBookingPaymentRefund(trx, {
          bookingId: booking.id,
          paymentRequestId: existing.id,
          reason: unusable,
          requestId: ctx.requestId,
          ip: ctx.ip,
        });
        if (refundId) refundsToSend.push({ refundId, ref: booking.ref });
      } else {
        await trx<BookingRow>("bookings").where({ id: booking.id }).update({ payment_request_id: existing.id });
        // The 15% deposit alone is not payment in full (`lib/booking-paid.ts`):
        // it is kept on the booking, but the hold's clock goes on.
        if (existing.purpose === "full") {
          await endHold(trx, booking.id);
          if (booking.driver_id) driverJobs.push(booking.id);
          const told = await noticePaid(trx, booking);
          renterNotices.push(told.renter);
          merchantNotices.push({ merchantId: booking.merchant_id, id: told.owner });
          if (booking.status !== "completed") renterNotices.push(...(await declineDatesTaken(trx, booking)));
        }
      }
    }
    // A garage order's money (Phase 4 GS3): the order's own state moves in
    // this same transaction. The rules above (match, amount, idempotency)
    // are not repeated there.
    if (succeeded && existing.order_id) {
      const outcome = await applyOrderPayment(trx, existing, ctx);
      if (outcome.refundId) refundsToSend.push({ refundId: outcome.refundId, orderId: existing.order_id });
      if (outcome.merchantNotice) merchantNotices.push(outcome.merchantNotice);
    }
    // A parts checkout's money (Phase 5 PT7): it splits into one part order
    // per shop in this same transaction, or what can't be applied is
    // recorded as a refund. The rules above are not repeated there.
    // A merchant's invoice (Phase 6 CS3e): marked paid in this same
    // transaction. The rules above are not repeated there.
    if (succeeded && existing.invoice_id) {
      const notice = await applyInvoicePayment(trx, existing);
      if (notice) merchantNotices.push(notice);
    }
    if (succeeded && existing.checkout_id) {
      const outcome = await applyCheckoutPayment(trx, existing, ctx);
      for (const r of outcome.refundIds) refundsToSend.push({ refundId: r, ref: "Parts order" });
      merchantNotices.push(...outcome.merchantNotices);
    }

    await writeAuditEntry(trx, {
      actorType: "system",
      actorId: `${existing.provider}-${via}`,
      action: amountMismatch
        ? "payment.amount_mismatch"
        : succeeded
          ? "payment.succeeded"
          : "payment.failed",
      entityType: existing.order_id ? "order" : existing.checkout_id ? "checkout" : existing.invoice_id ? "invoice" : "booking",
      entityId: (existing.order_id ?? existing.checkout_id ?? existing.invoice_id ?? existing.booking_id)!,
      after: {
        payment_request_id: existing.id,
        succeeded,
        receipt: succeeded ? parsed.receipt : null,
        failure_reason: parsed.failureReason,
        ...(amountMismatch
          ? { expected_shillings: expectedShillings, reported_shillings: parsed.amountShillings }
          : {}),
      },
      ip: ctx.ip,
      requestId: ctx.requestId,
    });
  });
  for (const n of merchantNotices) await enqueueNotificationDelivery(n.merchantId, [n.id]);
  await enqueueRenterNotificationDelivery(renterNotices);
  await enqueueDriverJobSms(driverJobs);
  for (const r of refundsToSend) {
    await executeRefund(r.refundId, "orderId" in r ? await orderRefFor(r.orderId) : r.ref);
  }
}

/**
 * The renter polling their own booking's payment while the Co-op callback
 * lands - and, just as importantly, what a *reloaded* page reads to find
 * out where it actually got to. Before this existed the client had no way
 * to recover payment state across a refresh, so a reload mid-prompt
 * looked like "never paid" (2026-09-19).
 *
 * `null` means no prompt has ever been sent for this booking. A `pending`
 * row past its `expires_at` is reported as `expired` rather than left
 * looking live for ever.
 */
export async function getPaymentState(
  userId: string,
  bookingId: string,
): Promise<{
  status: "none" | "pending" | "success" | "failed" | "cancelled" | "expired";
  amount: Money | null;
  phone: string | null;
  receipt: string | null;
  failure_reason: string | null;
  expires_at: string | null;
}> {
  const booking = await db<BookingRow>("bookings").where({ id: bookingId, hirer_id: userId }).first();
  if (!booking) {
    throw new ApiError({
      status: 404,
      type: "not_found",
      code: "booking_not_found",
      message: "That booking doesn't exist on your account.",
    });
  }
  const row = await db<PaymentRequestRow>("payment_requests")
    .where({ booking_id: booking.id })
    .orderBy("created_at", "desc")
    .first();
  if (!row) {
    return { status: "none", amount: null, phone: null, receipt: null, failure_reason: null, expires_at: null };
  }
  const expired = row.status === "pending" && row.expires_at.getTime() <= Date.now();
  return {
    status: expired ? "expired" : row.status,
    amount: kes(row.amount_amount),
    phone: row.phone,
    receipt: row.provider_receipt,
    failure_reason: row.failure_reason,
    expires_at: row.expires_at.toISOString(),
  };
}
