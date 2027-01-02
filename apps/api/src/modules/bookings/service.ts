import type { Knex } from "knex";
import { ApiError, kes, type Money, type PaginatedResult } from "@cral/types";
import { db } from "../../db/client.js";
import { generateId } from "../../lib/ids.js";
import { writeAuditEntry } from "../../lib/audit.js";
import { applyCursor, toPaginatedResult } from "../../lib/pagination.js";
import { generateOtpCode, hashCode } from "../../lib/otp.js";
import { maskIdentifier } from "../../lib/mask.js";
import { emailAdapter } from "../../lib/adapters.js";
import { emailCode, emailHeading, emailLayout, emailMuted, emailParagraph } from "../../lib/email-templates.js";
import { createStorageAdapter } from "../../adapters/storage/index.js";
import { computeBookingPricing, computeLateCancellationFee } from "../../lib/booking-pricing.js";
import { getOrCreateMerchant, type RequestContext } from "../merchant/service.js";
import { notify } from "../../lib/notifications.js";
import { notifyAdmins } from "../../lib/admin-notifications.js";
import { executeRefund, recordRefund } from "../../lib/refunds.js";
import {
  enqueueClosedNotices,
  enqueueNotificationDelivery,
  enqueueRenterNotificationDelivery,
} from "../../jobs/notification-delivery.js";
import { ratingSummaries, ratingSummary, type RatingSummary } from "../../lib/ratings.js";
import { subjectOf, subjectsFor, type BookingSubject } from "../../lib/booking-subject.js";
import type {
  BookingEventRow,
  BookingReportRow,
  BookingRow,
  BookingStatus,
  HandoverRow,
} from "./db-types.js";
import type {
  BookingFilter,
  CancelBookingInput,
  CreateBookingReportInput,
  CreateHandoverInput,
  DeclineBookingInput,
  SendQuoteInput,
  HandoverConditionInput,
  ListBookingsQuery,
  RateHirerInput,
  VerifyHandoverOtpInput,
} from "./schemas.js";
import { routeAndLoadOf } from "../../lib/booking-route.js";
import { OPEN_REQUEST_STATUSES, QUOTE_VALID_HOURS, quoteOf } from "../../lib/booking-quote.js";
import { bookingPapers } from "../../lib/renter-papers.js";
import { OTP_MAX_ATTEMPTS, PICKUP_CODE_DIGITS } from "../../lib/handover-codes.js";
import { findDateClash, lockAndAssertDatesFree } from "../../lib/hire-dates.js";
import { onBookingClosed } from "../../lib/booking-closed.js";
import { holdOf, startHold } from "../../lib/booking-hold.js";
import { holdStepLine, noticeAccepted } from "../../lib/booking-notices.js";
import { isPaidInFull } from "../../lib/booking-paid.js";
import { isStuckHire } from "../../lib/booking-cancel.js";
import { isHirePaymentRequired } from "../../lib/hire-settings.js";

const RESPONSE_WINDOW_HOURS = 12;
const HANDOVER_SESSION_MINUTES = 20;
const OTP_TTL_MINUTES = 10;
const DEPOSIT_HOLD_HOURS = 24;
// Filing a claim extends the hold while CRAL reviews it — the design's
// return-modal copy ("CRAL holds the deposit for 48 hours while a claim
// is reviewed") is a second clock, not a conflict with the 24h normal
// release; see returned_at's migration comment.
const CLAIM_DEPOSIT_HOLD_HOURS = 48;
const RATING_WINDOW_DAYS = 14;
const REPORT_WINDOW_DAYS = 14;

// Built lazily — see merchant/service.ts's identical note.
let storageAdapter: ReturnType<typeof createStorageAdapter> | null = null;
function getStorageAdapter(): ReturnType<typeof createStorageAdapter> {
  storageAdapter ??= createStorageAdapter();
  return storageAdapter;
}

const HANDOVER_TERMINAL_STATES = ["completed", "expired", "failed", "offline_pending", "reconciled"];

/**
 * Where the condition step is allowed: once the code is verified.
 * `confirmed` is included because the merchant's sheet runs condition,
 * confirm and complete again when the last of them was refused (the
 * hirer's papers, say), and that session's code was verified already.
 */
const CONDITION_STATES: HandoverRow["state"][] = ["otp_verified", "condition_logged", "confirmed"];

/**
 * Enforces the 20-minute session window (`handovers.expires_at`) that was
 * written and documented but never actually checked — a handover could
 * previously sit half-finished indefinitely. Marks the row `expired` on
 * first detection so the state persists past this one request.
 */
async function requireHandoverNotExpired(handover: HandoverRow): Promise<void> {
  if (HANDOVER_TERMINAL_STATES.includes(handover.state)) return;
  if (handover.expires_at.getTime() >= Date.now()) return;
  await db<HandoverRow>("handovers").where({ id: handover.id }).update({ state: "expired" });
  conflict("session_expired", "This handover session timed out. Reopen it to try again.");
}

function conflict(code: string, message: string): never {
  throw new ApiError({ status: 409, type: "conflict", code, message });
}

function unprocessable(code: string, message: string, field?: string): never {
  throw new ApiError({ status: 422, type: "validation_error", code, message, ...(field ? { field } : {}) });
}

// ---------------------------------------------------------------------
// Shared lookups
// ---------------------------------------------------------------------

async function requireOwnBooking(userId: string, bookingId: string): Promise<{ merchant: Awaited<ReturnType<typeof getOrCreateMerchant>>; booking: BookingRow }> {
  const merchant = await getOrCreateMerchant(userId);
  const booking = await db<BookingRow>("bookings").where({ id: bookingId, merchant_id: merchant.id }).first();
  if (!booking) {
    throw new ApiError({ status: 404, type: "not_found", code: "booking_not_found", message: "That booking doesn't exist on your account." });
  }
  return { merchant, booking };
}

async function requireOwnHandover(
  userId: string,
  handoverId: string,
): Promise<{ merchant: Awaited<ReturnType<typeof getOrCreateMerchant>>; booking: BookingRow; handover: HandoverRow }> {
  const merchant = await getOrCreateMerchant(userId);
  const handover = await db<HandoverRow>("handovers").where({ id: handoverId }).first();
  if (!handover) {
    throw new ApiError({ status: 404, type: "not_found", code: "handover_not_found", message: "That handover session doesn't exist." });
  }
  const booking = await db<BookingRow>("bookings").where({ id: handover.booking_id, merchant_id: merchant.id }).first();
  if (!booking) {
    throw new ApiError({ status: 404, type: "not_found", code: "handover_not_found", message: "That handover session doesn't exist." });
  }
  return { merchant, booking, handover };
}

// ---------------------------------------------------------------------
// Serialization
// ---------------------------------------------------------------------

function money(amount: number | null, currency: string | null): Money | null {
  return amount === null || currency === null ? null : { amount, currency };
}

function bucketOf(status: BookingStatus): Exclude<BookingFilter, "all"> {
  // A quote request and a sent quote are both still requests (PR T3).
  if (status === "requested" || status === "quote_requested" || status === "quoted") return "requests";
  if (status === "confirmed") return "upcoming";
  if (status === "active") return "on_hire";
  if (status === "completed") return "completed";
  return "cancelled"; // declined | expired | cancelled
}

interface HirerInfo {
  full_name: string;
  email: string;
}

function serializeSummary(
  booking: BookingRow,
  subject: BookingSubject,
  hirer: HirerInfo,
  hirerRating: RatingSummary | null = null,
) {
  return {
    id: booking.id,
    ref: booking.ref,
    status: booking.status,
    hirer_name: hirer.full_name,
    // The hirer's aggregate score from every merchant who's rated them.
    // `null` (not 0) until someone has - shown next to their name.
    hirer_rating: hirerRating,
    // No corporate-hirer concept modeled yet (users table has no company
    // flag for the customer role) — the design's "CORP" badge on Safiri
    // Tours Ltd has nothing to key off in this phase. Always false.
    hirer_is_corporate: false,
    // Null on a driver-only booking - the renter's own car (docs/plans/drivers.md).
    vehicle_registration: subject.vehicle?.registration ?? null,
    vehicle_make: subject.vehicle?.make ?? null,
    vehicle_model: subject.vehicle?.model ?? null,
    vehicle_type: subject.vehicle?.type ?? null,
    vehicle_year: subject.vehicle?.year ?? null,
    vehicle_chauffeured: subject.vehicle ? subject.vehicle.chauffeured || !!subject.driver : true,
    vehicle_pickup_address: subject.vehicle?.pickup_address ?? null,
    driver: subject.driver ? { id: subject.driver.id, full_name: subject.driver.full_name } : null,
    hire_car_details: booking.hire_car_details,
    // Booked together with a booking at another owner - the car here and
    // the driver there, or the reverse (docs/plans/drivers.md).
    has_linked_booking: booking.linked_booking_id !== null,
    subject_label: subject.long,
    pickup_at: booking.pickup_at.toISOString(),
    dropoff_at: booking.dropoff_at.toISOString(),
    merchant_net: kes(booking.merchant_net_amount),
    requested_at: booking.created_at.toISOString(),
    response_due_at: booking.response_due_at ? booking.response_due_at.toISOString() : null,
  };
}

function serializeEvent(e: BookingEventRow) {
  return {
    kind: e.kind,
    label: e.label,
    body: e.body,
    tone: e.tone,
    actor_type: e.actor_type,
    occurred_at: e.occurred_at.toISOString(),
  };
}

/**
 * Whether the hirer's money has actually arrived, for the merchant's own
 * screen.
 *
 * The accept modal used to assert "The hirer has already paid CRAL in
 * full" as a hardcoded line, which was false every time it was shown:
 * payment was gated behind acceptance, so nothing had been charged at
 * the moment the merchant was deciding. The merchant was being told
 * their money was banked in order to get them to accept - the
 * money-shaped version of the hardcoded `id_verified` badge.
 *
 * Payment is gated behind acceptance again (2026-09-21), so at the
 * moment a merchant decides, a request is normally `unpaid` - and the
 * screen says exactly that. It stays *reported* rather than assumed
 * either way: bookings paid under the brief 2026-09-20 pay-first flow
 * exist, and after acceptance an STK push can fail or sit pending. A
 * merchant must be told which of those it actually is.
 */
async function paymentStateFor(booking: BookingRow): Promise<"paid" | "pending" | "unpaid"> {
  // Not "any success": a late or duplicate payment succeeded too, and went
  // back (HS1), and a deposit alone doesn't start the hire (HS3).
  if (await isPaidInFull(booking)) return "paid";
  const rows = (await db("payment_requests")
    .where({ booking_id: booking.id, status: "pending" })
    .select("expires_at")) as Array<{ expires_at: Date }>;
  if (rows.some((r) => r.expires_at.getTime() > Date.now())) return "pending";
  return "unpaid";
}

/** On an open request: another renter has these dates, and until when if they haven't paid. Never who. */
async function datesHeldFor(booking: BookingRow): Promise<{ until: string | null } | null> {
  if (!(OPEN_REQUEST_STATUSES as readonly string[]).includes(booking.status)) return null;
  const clash = await findDateClash(db, booking);
  return clash ? { until: holdOf(clash.booking)?.due_at ?? null } : null;
}

async function serializeDetail(booking: BookingRow, subject: BookingSubject, hirer: HirerInfo) {
  const [events, hirerRating, paymentState, paymentRequired, datesHeld, stuck] = await Promise.all([
    db<BookingEventRow>("booking_events").where({ booking_id: booking.id }).orderBy("occurred_at", "desc"),
    ratingSummary(booking.hirer_id, "hirer"),
    paymentStateFor(booking),
    isHirePaymentRequired(),
    datesHeldFor(booking),
    isStuckHire(booking),
  ]);

  return {
    ...serializeSummary(booking, subject, hirer, hirerRating),
    payment_state: paymentState,
    // Hire safety HS5: why the hire can or can't start, and how long the dates are held.
    payment_required: paymentRequired,
    hold: holdOf(booking),
    dates_held: datesHeld,
    close_reason: booking.close_reason,
    // The same rule as `ownerCancelTerms`, so the cancel sheet can't threaten a fee nobody charges.
    late_fee_applies: (booking.status === "confirmed" || booking.status === "active") && paymentState === "paid" && !stuck,
    gross: kes(booking.gross_amount),
    // The driver's share of `gross`, when a driver is on the booking.
    driver_amount: money(booking.driver_amount, booking.driver_currency),
    driver_rate_unit: booking.driver_rate_unit,
    driver_rate_quantity: booking.driver_rate_quantity,
    commission: kes(booking.commission_amount),
    merchant_net: kes(booking.merchant_net_amount),
    cancellation_fee: money(booking.cancellation_fee_amount, booking.cancellation_fee_currency),
    refund: money(booking.refund_amount, booking.refund_currency),
    pickup_location: booking.pickup_location,
    dropoff_location: booking.dropoff_location,
    ...routeAndLoadOf(booking),
    quote: quoteOf(booking),
    note_from_hirer: booking.note_from_hirer,
    payout_method: booking.payout_method,
    payout_detail: booking.payout_detail,
    payout_account_name: booking.payout_account_name,
    has_pickup_condition_photos: booking.has_pickup_condition_photos,
    rating_open_until: booking.rating_open_until ? booking.rating_open_until.toISOString() : null,
    events: events.map(serializeEvent),
  };
}

function serializeHandover(handover: HandoverRow) {
  // qr_scan and the hirer-side confirmation are unreachable this phase —
  // see openapi/merchant-bookings.yaml's top-level description.
  //
  // The hirer's code proves the hirer is the person standing there. That
  // matters at pickup (handing a stranger a car). At return the merchant
  // is receiving their own vehicle back and runs the check themselves —
  // there's nobody to authenticate — so the return leg drops `otp`
  // (owner's call, 2026-09-05).
  return {
    id: handover.id,
    booking_id: handover.booking_id,
    kind: handover.kind,
    state: handover.state,
    required: handover.kind === "return" ? ["condition", "confirm"] : ["otp", "condition", "confirm"],
    masked_destination: handover.masked_destination,
    expires_at: handover.expires_at.toISOString(),
    condition: {
      odometer_km: handover.odometer_km,
      fuel_level: handover.fuel_level,
      notes: handover.condition_notes,
    },
  };
}

async function hirerInfoOf(hirerId: string): Promise<HirerInfo> {
  const user = await db("users").where({ id: hirerId }).first();
  return { full_name: user?.full_name ?? "Hirer", email: user?.email ?? "" };
}


// ---------------------------------------------------------------------
// List / detail
// ---------------------------------------------------------------------

export async function listBookings(userId: string, query: ListBookingsQuery) {
  const merchant = await getOrCreateMerchant(userId);

  const allStatuses = await db<BookingRow>("bookings").where({ merchant_id: merchant.id }).select("status");
  const counts = { all: allStatuses.length, requests: 0, upcoming: 0, on_hire: 0, completed: 0, cancelled: 0 };
  for (const row of allStatuses) counts[bucketOf(row.status)]++;

  let base = db<BookingRow>("bookings").where({ merchant_id: merchant.id });
  if (query.filter !== "all") {
    const statusesForFilter: Record<Exclude<BookingFilter, "all">, BookingStatus[]> = {
      requests: ["requested", "quote_requested", "quoted"],
      upcoming: ["confirmed"],
      on_hire: ["active"],
      completed: ["completed"],
      cancelled: ["cancelled", "declined", "expired"],
    };
    base = base.whereIn("status", statusesForFilter[query.filter]);
  }

  const rows = await applyCursor(base.select("*"), {
    sortColumn: "created_at",
    direction: "desc",
    limit: query.limit,
    ...(query.cursor ? { cursor: query.cursor } : {}),
  });
  const paged: PaginatedResult<(typeof rows)[number]> = toPaginatedResult(rows, query.limit, "created_at");

  const hirerIds = [...new Set(paged.data.map((b) => b.hirer_id))];
  const [subjects, hirers] = await Promise.all([
    subjectsFor(paged.data),
    hirerIds.length ? db("users").whereIn("id", hirerIds) : [],
  ]);
  const hirerById = new Map(hirers.map((h) => [h.id, h]));
  const ratingByHirer = await ratingSummaries(hirerIds, "hirer");

  return {
    data: paged.data.map((b) =>
      serializeSummary(
        b,
        subjects.get(b)!,
        {
          full_name: hirerById.get(b.hirer_id)?.full_name ?? "Hirer",
          email: hirerById.get(b.hirer_id)?.email ?? "",
        },
        ratingByHirer.get(b.hirer_id) ?? null,
      ),
    ),
    next_cursor: paged.next_cursor,
    has_more: paged.has_more,
    counts,
  };
}

export async function getBookingDetail(userId: string, bookingId: string) {
  const { booking } = await requireOwnBooking(userId, bookingId);
  const [subject, hirer] = await Promise.all([subjectOf(booking), hirerInfoOf(booking.hirer_id)]);
  return serializeDetail(booking, subject, hirer);
}

// ---------------------------------------------------------------------
// Lifecycle: confirm / decline / cancel
// ---------------------------------------------------------------------

async function appendBookingEvent(
  trx: Knex.Transaction | Knex,
  input: {
    bookingId: string;
    merchantId: string;
    kind: string;
    tone: BookingEventRow["tone"];
    label: string;
    body?: string | null;
    actorType: BookingEventRow["actor_type"];
    actorName?: string | null;
  },
): Promise<void> {
  await trx<BookingEventRow>("booking_events").insert({
    id: generateId("bookingEvent"),
    booking_id: input.bookingId,
    merchant_id: input.merchantId,
    kind: input.kind,
    tone: input.tone,
    label: input.label,
    body: input.body ?? null,
    actor_type: input.actorType,
    actor_name: input.actorName ?? null,
  });
}

export async function confirmBooking(userId: string, bookingId: string, ctx: RequestContext) {
  const { merchant, booking } = await requireOwnBooking(userId, bookingId);
  if (booking.status === "quote_requested") conflict("quote_required", "Send this hirer a price - they accept it to confirm.");
  if (booking.status !== "requested") conflict("already_answered", "This request has already been answered.");
  if (booking.response_due_at && booking.response_due_at.getTime() < Date.now()) {
    conflict("response_window_closed", "The 12-hour response window for this request has closed.");
  }

  const [subject, hirer] = await Promise.all([subjectOf(booking), hirerInfoOf(booking.hirer_id)]);

  const { row: updated, renterNotificationId } = await db.transaction(async (trx) => {
    // First accepted holds the dates: a second accept waits here, then 409s.
    await lockAndAssertDatesFree(trx, booking);
    const [accepted] = await trx<BookingRow>("bookings")
      .where({ id: booking.id, status: booking.status })
      .update({ status: "confirmed", response_due_at: null })
      .returning("*");
    if (!accepted) conflict("already_answered", "This request has just changed. Reload to see where it stands.");
    const row = await startHold(trx, accepted, new Date());

    await appendBookingEvent(trx, {
      bookingId: booking.id,
      merchantId: merchant.id,
      kind: "confirmed",
      tone: "blue",
      label: "You accepted the booking",
      body: `${hirer.full_name} has been told. They get the pick-up address once they've paid.`,
      actorType: "merchant",
    });
    await writeAuditEntry(trx, {
      actorId: userId,
      actorType: "user",
      action: "booking.confirmed",
      entityType: "booking",
      entityId: booking.id,
      before: { status: booking.status },
      after: { status: "confirmed" },
      requestId: ctx.requestId,
      ip: ctx.ip,
    });
    // The renter side of this event - a real in-app row for /bookings, per
    // Migration B (docs/plans/customer-portal.md C8). The email below is
    // sent separately, post-commit; renter notifications don't go through
    // notification-delivery.ts's merchant-scoped preference/quiet-hours
    // pipeline, since there's no renter Settings screen to configure it.
    const renterNotificationId = await noticeAccepted(trx, row);
    return { row, renterNotificationId };
  });

  // Post-commit, same rule as the merchant side: a failed enqueue costs a
  // text, never the notification row itself.
  await enqueueRenterNotificationDelivery([renterNotificationId]);

  if (hirer.email) {
    await emailAdapter.send({
      to: hirer.email,
      subject: `${booking.ref} confirmed · ${subject.forRenter.short}`,
      html: emailLayout({
        preheader: `Your booking with ${subject.forRenter.short} is confirmed`,
        bodyHtml: [
          emailHeading("Your booking is confirmed"),
          emailParagraph(`${booking.ref} · ${subject.forRenter.long}`),
          emailParagraph(holdStepLine(updated)),
          emailMuted("You'll get a pickup code closer to your pickup time."),
        ].join(""),
      }),
      text: `${booking.ref} confirmed · ${subject.forRenter.long}\n\n${holdStepLine(updated)}`,
    });
  }

  return serializeDetail(updated, subject, hirer);
}

/**
 * Price a quote request (PR T3). The merchant has seen the route and the
 * load; this is the figure the hirer pays. Commission and take-home are
 * computed here, once, with `computeBookingPricing(amount, 1)` - the same
 * snapshot rule as every booking, never recomputed. The hirer then has
 * `QUOTE_VALID_HOURS` to accept (straight to `confirmed`) or say no.
 *
 * Conditional on `status = quote_requested`, so a quote racing the
 * hirer's withdrawal or the expiry sweep can't both win.
 */
export async function sendQuote(userId: string, bookingId: string, input: SendQuoteInput, ctx: RequestContext) {
  const { merchant, booking } = await requireOwnBooking(userId, bookingId);
  if (booking.status !== "quote_requested") conflict("already_answered", "This request has already been answered.");
  if (booking.response_due_at && booking.response_due_at.getTime() < Date.now()) {
    conflict("response_window_closed", "The 12-hour response window for this request has closed.");
  }

  const pricing = computeBookingPricing(input.amount.amount, 1);
  const note = input.note?.trim() || null;
  const expiresAt = new Date(Date.now() + QUOTE_VALID_HOURS * 60 * 60 * 1000);
  const shillings = `KES ${Math.round(pricing.gross.amount / 100).toLocaleString("en-KE")}`;
  const [subject, hirer] = await Promise.all([subjectOf(booking), hirerInfoOf(booking.hirer_id)]);

  const { row: updated, renterNotificationId } = await db.transaction(async (trx) => {
    const [row] = await trx<BookingRow>("bookings")
      .where({ id: booking.id, status: "quote_requested" })
      .update({
        status: "quoted",
        response_due_at: null,
        quoted_at: new Date(),
        quote_note: note,
        quote_expires_at: expiresAt,
        gross_amount: pricing.gross.amount,
        gross_currency: pricing.gross.currency,
        commission_amount: pricing.commission.amount,
        commission_currency: pricing.commission.currency,
        merchant_net_amount: pricing.merchantNet.amount,
        merchant_net_currency: pricing.merchantNet.currency,
        rate_quantity: 1,
      })
      .returning("*");
    if (!row) conflict("already_answered", "This request was just answered - reload to see where it stands.");

    await appendBookingEvent(trx, {
      bookingId: booking.id,
      merchantId: merchant.id,
      kind: "quoted",
      tone: "blue",
      label: `You quoted ${shillings}`,
      body: note,
      actorType: "merchant",
    });
    await writeAuditEntry(trx, {
      actorId: userId,
      actorType: "user",
      action: "booking.quoted",
      entityType: "booking",
      entityId: booking.id,
      before: { status: booking.status },
      after: {
        status: "quoted",
        gross_amount: pricing.gross.amount,
        commission_amount: pricing.commission.amount,
        merchant_net_amount: pricing.merchantNet.amount,
        quote_expires_at: expiresAt.toISOString(),
      },
      requestId: ctx.requestId,
      ip: ctx.ip,
    });
    const renterNotificationId = await notify(trx, {
      userId: booking.hirer_id,
      category: "booking",
      title: `${booking.ref}: your price is in`,
      body: `${shillings} for ${subject.forRenter.long}. Accept within ${QUOTE_VALID_HOURS} hours to lock it in.`,
      ref: booking.ref,
      subjectType: "booking",
      subjectId: booking.id,
    });
    return { row, renterNotificationId };
  });

  // Post-commit: a failed send must not undo the quote.
  await enqueueRenterNotificationDelivery([renterNotificationId]);
  if (hirer.email) {
    await emailAdapter.send({
      to: hirer.email,
      subject: `${booking.ref}: your price is in · ${subject.forRenter.short}`,
      html: emailLayout({
        preheader: `${shillings} for ${subject.forRenter.short}`,
        bodyHtml: [
          emailHeading("Your price is in"),
          emailParagraph(`${booking.ref} · ${subject.forRenter.long}`),
          emailParagraph(shillings),
          ...(note ? [emailMuted(escapeHtml(note))] : []),
          emailMuted(`Open the booking to accept it and pay by M-Pesa. The price is held for ${QUOTE_VALID_HOURS} hours.`),
        ].join(""),
      }),
      text: `${booking.ref}: ${shillings} for ${subject.forRenter.long}. Accept within ${QUOTE_VALID_HOURS} hours.`,
    });
  }

  return serializeDetail(updated, subject, hirer);
}

/** The merchant's note goes into an email body - never as raw HTML. */
function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export async function declineBooking(userId: string, bookingId: string, input: DeclineBookingInput, ctx: RequestContext) {
  const { merchant, booking } = await requireOwnBooking(userId, bookingId);
  // A quote request can be turned down the same way as a request (PR T3).
  if (booking.status !== "requested" && booking.status !== "quote_requested") {
    conflict("already_answered", "This request has already been answered.");
  }

  const [subject, hirer] = await Promise.all([subjectOf(booking), hirerInfoOf(booking.hirer_id)]);

  const { row: updated, renterNotificationId, refundId, closed } = await db.transaction(async (trx) => {
    const [row] = await trx<BookingRow>("bookings")
      .where({ id: booking.id, status: booking.status })
      .update({
        status: "declined",
        response_due_at: null,
        decline_reason_code: input.reason_code,
        decline_note: input.note ?? null,
        refund_amount: booking.gross_amount,
        refund_currency: booking.gross_currency,
        commission_amount: 0,
        merchant_net_amount: 0,
      })
      .returning("*");
    if (!row) conflict("already_answered", "This request has just changed. Reload to see where it stands.");
    const closed = await onBookingClosed(trx, booking, new Date());

    await appendBookingEvent(trx, {
      bookingId: booking.id,
      merchantId: merchant.id,
      kind: "declined",
      tone: "red",
      label: "You turned this down",
      body: input.note ?? null,
      actorType: "merchant",
    });
    await writeAuditEntry(trx, {
      actorId: userId,
      actorType: "user",
      action: "booking.declined",
      entityType: "booking",
      entityId: booking.id,
      before: { status: booking.status },
      after: { status: "declined", reason_code: input.reason_code },
      requestId: ctx.requestId,
      ip: ctx.ip,
    });
    // Previously the renter had no notice at all that their request was
    // turned down short of polling /bookings - closed as part of Migration B
    // (docs/plans/customer-portal.md C8), the same gap confirmBooking's
    // email already covered for an acceptance.
    const renterNotificationId = await notify(trx, {
      userId: booking.hirer_id,
      category: "booking",
      title: `${booking.ref} declined`,
      body: input.note ?? "The owner isn't able to take this one. Nothing was charged.",
      ref: booking.ref,
      subjectType: "booking",
      subjectId: booking.id,
    });
    // Normally there is nothing to send back: nobody can pay a request
    // before it is accepted (2026-09-21). `recordRefund` returns null on
    // an unpaid booking and writes no row. It is still called because
    // bookings paid under the brief pay-first flow can still be declined,
    // and that money is owed. Recorded in the decline's own transaction;
    // sent after it commits.
    const refundId = await recordRefund(trx, {
      bookingId: booking.id,
      reason: "declined",
      actorId: userId,
      requestId: ctx.requestId,
      ip: ctx.ip,
    });
    return { row, renterNotificationId, refundId, closed };
  });

  // Post-commit, same rule as the merchant side: a failed enqueue costs a
  // text, never the notification row itself.
  await enqueueRenterNotificationDelivery([renterNotificationId]);
  await enqueueClosedNotices(closed);
  if (refundId) await executeRefund(refundId, booking.ref);

  if (hirer.email) {
    await emailAdapter.send({
      to: hirer.email,
      subject: `${booking.ref} declined · ${subject.forRenter.short}`,
      html: emailLayout({
        preheader: `Your request for ${subject.forRenter.short} was declined`,
        bodyHtml: [
          emailHeading("The owner declined this request"),
          emailParagraph(`${booking.ref} · ${subject.forRenter.long}`),
          input.note ? emailParagraph(input.note) : "",
          emailMuted("Nothing was charged - CRAL never takes a booking fee."),
        ].join(""),
      }),
      text: `${booking.ref} declined · ${subject.forRenter.long}${input.note ? `\n\n${input.note}` : ""}`,
    });
  }

  return serializeDetail(updated, subject, hirer);
}

/**
 * What an owner's cancellation costs. The 25% fee is only for a late one on
 * a hire that is paid in full and could have started (hire safety HS3): an
 * unpaid booking has nothing to take it from, and a stuck one is nobody's
 * late change of mind, so the renter gets everything back.
 */
async function ownerCancelTerms(
  trx: Knex.Transaction,
  booking: BookingRow,
): Promise<{ update: Partial<BookingRow>; late: boolean; eventBody: string }> {
  const late = Date.now() >= booking.pickup_at.getTime();
  const free: Partial<BookingRow> = {
    cancellation_fee_amount: null,
    cancellation_fee_currency: null,
    commission_amount: 0,
    merchant_net_amount: 0,
    refund_amount: booking.gross_amount,
    refund_currency: booking.gross_currency,
  };
  if (!late) {
    return { update: free, late, eventBody: "Cancelled before pick-up — free for the hirer, nothing owed either way." };
  }
  if (!(await isPaidInFull(booking, trx))) {
    return {
      update: { ...free, refund_amount: null, refund_currency: null },
      late: false,
      eventBody: "Cancelled before the hirer paid. No fee, nothing owed either way.",
    };
  }
  if (await isStuckHire(booking, trx)) {
    return {
      update: free,
      late: false,
      eventBody: "The hire couldn't start, so the hirer gets a full refund and there is no fee.",
    };
  }
  const { fee, commission, merchantKeeps, refund } = computeLateCancellationFee(booking.gross_amount);
  return {
    update: {
      cancellation_fee_amount: fee.amount,
      cancellation_fee_currency: fee.currency,
      commission_amount: commission.amount,
      merchant_net_amount: merchantKeeps.amount,
      refund_amount: refund.amount,
      refund_currency: refund.currency,
    },
    late,
    eventBody: "Cancelled late, at or after pick-up — the 25% fee applies.",
  };
}

/** A pickup needs the whole price paid, while "Require payment" is on (hire safety HS3). */
async function assertPaidForPickup(booking: BookingRow): Promise<void> {
  if ((await isPaidInFull(booking)) || !(await isHirePaymentRequired())) return;
  conflict("booking_not_paid", "The renter hasn't paid for this hire yet. You can start it once they have.");
}

export async function cancelBooking(userId: string, bookingId: string, input: CancelBookingInput, ctx: RequestContext) {
  const { merchant, booking } = await requireOwnBooking(userId, bookingId);
  if (booking.status !== "confirmed" && booking.status !== "active") {
    conflict("booking_not_cancellable", "Only a confirmed or active booking can be cancelled.");
  }

  const [subject, hirer] = await Promise.all([subjectOf(booking), hirerInfoOf(booking.hirer_id)]);

  const { row: updated, renterNotificationId, refundId, closed } = await db.transaction(async (trx) => {
    // Locked before the fee is worked out, so a payment or a paper decision
    // landing now is either counted here or waits.
    const current = await trx<BookingRow>("bookings").where({ id: booking.id }).forUpdate().first();
    if (!current || current.status !== booking.status) {
      conflict("booking_not_cancellable", "This booking has just changed. Reload to see where it stands.");
    }
    const { update, late, eventBody } = await ownerCancelTerms(trx, current);
    const [row] = await trx<BookingRow>("bookings")
      .where({ id: booking.id, status: booking.status })
      .update({ ...update, status: "cancelled", cancel_reason: input.reason })
      .returning("*");
    if (!row) conflict("booking_not_cancellable", "This booking has just changed. Reload to see where it stands.");
    const closed = await onBookingClosed(trx, current, new Date());

    await appendBookingEvent(trx, {
      bookingId: booking.id,
      merchantId: merchant.id,
      kind: "cancelled",
      tone: late ? "red" : "grey",
      label: late ? "Cancelled late by you" : "Cancelled by you",
      body: eventBody,
      actorType: "merchant",
    });
    await writeAuditEntry(trx, {
      actorId: userId,
      actorType: "user",
      action: "booking.cancelled",
      entityType: "booking",
      entityId: booking.id,
      before: { status: booking.status },
      after: { status: "cancelled", late, reason: input.reason },
      requestId: ctx.requestId,
      ip: ctx.ip,
    });
    await notifyAdmins(trx, {
      kind: "booking_cancelled",
      title: `${booking.ref} cancelled by the owner${late ? ", late" : ""}`,
      body: input.reason,
      href: `/bookings/${booking.id}`,
    });
    const renterNotificationId = await notify(trx, {
      userId: booking.hirer_id,
      category: "booking",
      title: `${booking.ref} cancelled by the owner`,
      body: input.reason,
      ref: booking.ref,
      subjectType: "booking",
      subjectId: booking.id,
    });
    // A confirmed booking has been paid for since payment moved ahead of
    // acceptance, so the owner cancelling owes money back - the whole
    // payment before pick-up, the balance after the 25% late fee.
    // `update.refund_amount` is the figure the booking itself records, so
    // the refund and the booking cannot disagree about what is owed.
    const refundId = await recordRefund(trx, {
      bookingId: booking.id,
      reason: "merchant_cancelled",
      actorId: userId,
      requestId: ctx.requestId,
      ip: ctx.ip,
      ...(update.refund_amount === null || update.refund_amount === undefined
        ? {}
        : { amountCents: update.refund_amount }),
    });
    return { row, renterNotificationId, refundId, closed };
  });

  // Post-commit, same rule as the merchant side: a failed enqueue costs a
  // text, never the notification row itself.
  await enqueueRenterNotificationDelivery([renterNotificationId]);
  await enqueueClosedNotices(closed);
  if (refundId) await executeRefund(refundId, booking.ref);

  if (hirer.email) {
    await emailAdapter.send({
      to: hirer.email,
      subject: `${booking.ref} cancelled · ${subject.forRenter.short}`,
      html: emailLayout({
        preheader: `Your booking for ${subject.forRenter.short} was cancelled by the owner`,
        bodyHtml: [
          emailHeading("The owner cancelled this booking"),
          emailParagraph(`${booking.ref} · ${subject.forRenter.long}`),
          emailParagraph(input.reason),
        ].join(""),
      }),
      text: `${booking.ref} cancelled · ${subject.forRenter.long}\n\n${input.reason}`,
    });
  }

  return serializeDetail(updated, subject, hirer);
}

// ---------------------------------------------------------------------
// Handover — reduced proof set this phase (see openapi's top description)
// ---------------------------------------------------------------------

export async function createHandover(userId: string, bookingId: string, input: CreateHandoverInput, ctx: RequestContext) {
  const { merchant, booking } = await requireOwnBooking(userId, bookingId);
  if (input.kind === "pickup" && booking.status !== "confirmed") {
    conflict("booking_not_confirmed", "This booking must be confirmed before pickup can start.");
  }
  if (input.kind === "pickup") await assertPaidForPickup(booking);
  if (input.kind === "return" && booking.status !== "active") {
    conflict("booking_not_active", "This booking must be active before a return can be logged.");
  }

  const hirer = await hirerInfoOf(booking.hirer_id);
  const subject = await subjectOf(booking);
  // The return leg has nobody to authenticate — the merchant is taking
  // their own vehicle back — so it opens straight at the condition step
  // with no code generated and no email sent (owner's call, 2026-09-05).
  const isReturn = input.kind === "return";
  const code = isReturn ? null : generateOtpCode(PICKUP_CODE_DIGITS);
  const now = Date.now();

  const handover = await db.transaction(async (trx) => {
    const [row] = await trx<HandoverRow>("handovers")
      .insert({
        id: generateId("handover"),
        booking_id: booking.id,
        kind: input.kind,
        state: isReturn ? "otp_verified" : "otp_sent",
        otp_code_hash: code ? hashCode(code) : null,
        otp_attempts: 0,
        otp_sent_at: isReturn ? null : new Date(now),
        otp_expires_at: isReturn ? null : new Date(now + OTP_TTL_MINUTES * 60 * 1000),
        masked_destination: isReturn || !hirer.email ? null : maskIdentifier(hirer.email),
        expires_at: new Date(now + HANDOVER_SESSION_MINUTES * 60 * 1000),
      })
      .returning("*");
    if (!row) throw new Error("Failed to open handover");

    await appendBookingEvent(trx, {
      bookingId: booking.id,
      merchantId: merchant.id,
      kind: `${input.kind}_started`,
      tone: "blue",
      label: isReturn ? "Return started" : "Pickup started",
      body: isReturn ? "Check the vehicle over, then confirm." : `Code sent to ${hirer.full_name}.`,
      actorType: "merchant",
    });
    await writeAuditEntry(trx, {
      actorId: userId,
      actorType: "user",
      action: `handover.${input.kind}.opened`,
      entityType: "booking",
      entityId: booking.id,
      requestId: ctx.requestId,
      ip: ctx.ip,
    });
    return row;
  });

  // The emailed code is the hirer's only message here - a second "your code
  // was emailed" notification just doubled their inbox (owner's call, 2026-09-23).
  // Only the pickup leg generates a code, so this is only ever the pickup email.
  if (code && hirer.email) {
    await emailAdapter.send({
      to: hirer.email,
      subject: `Your ${booking.ref} pickup code`,
      html: emailLayout({
        preheader: `Your pickup code for ${subject.forRenter.short}`,
        bodyHtml: [
          emailHeading("Your pickup code"),
          emailParagraph(
            subject.vehicle
              ? `Read this code to the owner at ${subject.forRenter.short} to start the hire.`
              : `Read this code to your driver, ${subject.forRenter.short}, to start the job.`,
          ),
          emailCode(code),
          emailMuted("Only share this code in person, with the owner handing you the vehicle."),
        ].join(""),
      }),
      text: `Your ${booking.ref} pickup code: ${code}`,
    });
  }

  return serializeHandover(handover);
}

export async function getHandover(userId: string, handoverId: string) {
  const { handover } = await requireOwnHandover(userId, handoverId);
  return serializeHandover(handover);
}

export interface UploadHandoverPhotoInput {
  file: { buffer: Buffer; originalname: string; mimetype: string; size: number };
}

export async function uploadHandoverPhoto(userId: string, handoverId: string, input: UploadHandoverPhotoInput) {
  const { merchant, booking } = await requireOwnHandover(userId, handoverId);

  const safeName = input.file.originalname.replace(/[^A-Za-z0-9_.-]/g, "_").slice(-100);
  const key = `merchant/${merchant.id}/${booking.vehicle_id ?? booking.driver_id}/handover/${generateId("document")}-${safeName}`;
  await getStorageAdapter().putObject({ key, body: input.file.buffer, contentType: input.file.mimetype });

  const [doc] = await db("documents")
    .insert({
      id: generateId("document"),
      merchant_id: merchant.id,
      vehicle_id: booking.vehicle_id,
      // A driver-only booking has no car of ours; tie the photo to the
      // driver so it is never mistaken for an account document.
      driver_id: booking.vehicle_id ? null : booking.driver_id,
      booking_id: booking.id,
      kind: "handover_photo",
      storage_key: key,
      original_name: input.file.originalname,
      size_bytes: input.file.size,
      content_type: input.file.mimetype,
      review_state: "ok", // never reviewed by an admin — reuses the column, doesn't mean anything here
    })
    .returning("*");
  if (!doc) throw new Error("Failed to store handover photo");

  return { document_id: doc.id, original_name: doc.original_name };
}

export async function verifyHandoverOtp(userId: string, handoverId: string, input: VerifyHandoverOtpInput, ctx: RequestContext) {
  const { merchant, booking, handover } = await requireOwnHandover(userId, handoverId);
  await requireHandoverNotExpired(handover);

  if (handover.kind === "return") {
    conflict("otp_not_required", "The return leg has no code step - check the vehicle over and confirm.");
  }

  // Checked ahead of the generic state check: exhausting attempts also
  // moves state to "failed" (below), which would otherwise make this
  // branch unreachable and hide the real reason behind a generic one.
  if (handover.otp_attempts >= OTP_MAX_ATTEMPTS || handover.state === "failed") {
    conflict("otp_attempts_exhausted", "Too many wrong codes. Reopen the handover to try again.");
  }
  if (handover.state !== "otp_sent") {
    conflict("session_not_awaiting_otp", "This session isn't waiting on a code right now.");
  }
  if (handover.otp_expires_at && handover.otp_expires_at.getTime() < Date.now()) {
    unprocessable("otp_expired", "That code has expired. Reopen the handover to send a new one.");
  }

  const matches = handover.otp_code_hash === hashCode(input.code.trim());
  if (!matches) {
    const attempts = handover.otp_attempts + 1;
    // Only while it still waits on a code: a session closed meanwhile stays closed.
    await db<HandoverRow>("handovers")
      .where({ id: handover.id, state: "otp_sent" })
      .update({ otp_attempts: attempts, state: attempts >= OTP_MAX_ATTEMPTS ? "failed" : "otp_sent" });
    unprocessable("otp_incorrect", "That code doesn't match.");
  }

  const updated = await db.transaction(async (trx) => {
    const [row] = await trx<HandoverRow>("handovers")
      .where({ id: handover.id, state: "otp_sent" })
      .update({ state: "otp_verified" })
      .returning("*");
    if (!row) conflict("session_not_awaiting_otp", "This session isn't waiting on a code right now.");
    await appendBookingEvent(trx, {
      bookingId: booking.id,
      merchantId: merchant.id,
      kind: "otp_verified",
      tone: "grey",
      label: "Hirer's code verified",
      actorType: "merchant",
    });
    await writeAuditEntry(trx, {
      actorId: userId,
      actorType: "user",
      action: "handover.otp_verified",
      entityType: "booking",
      entityId: booking.id,
      requestId: ctx.requestId,
      ip: ctx.ip,
    });
    return row;
  });

  return serializeHandover(updated);
}

export async function logHandoverCondition(userId: string, handoverId: string, input: HandoverConditionInput, ctx: RequestContext) {
  const { booking, handover } = await requireOwnHandover(userId, handoverId);
  await requireHandoverNotExpired(handover);
  if (HANDOVER_TERMINAL_STATES.includes(handover.state)) {
    conflict("session_closed", "This handover session is already closed.");
  }
  // The pickup code can't be stepped over (HS1). A return opens verified.
  if (!CONDITION_STATES.includes(handover.state)) {
    conflict("code_not_verified", "Enter the hirer's code before checking the vehicle over.");
  }

  const update: Partial<HandoverRow> = { state: "condition_logged" };
  if (input.odometer_km !== undefined) update.odometer_km = input.odometer_km;
  if (input.fuel_level !== undefined) update.fuel_level = input.fuel_level;
  if (input.notes !== undefined) update.condition_notes = input.notes;

  const updated = await db.transaction(async (trx) => {
    const [row] = await trx<HandoverRow>("handovers")
      .where({ id: handover.id })
      .whereIn("state", CONDITION_STATES)
      .update(update)
      .returning("*");
    if (!row) conflict("session_closed", "This handover session is already closed.");

    if (handover.kind === "pickup" && input.photo_document_ids?.length) {
      await trx("bookings").where({ id: booking.id }).update({ has_pickup_condition_photos: true });
    }
    await writeAuditEntry(trx, {
      actorId: userId,
      actorType: "user",
      action: "handover.condition_logged",
      entityType: "booking",
      entityId: booking.id,
      after: { odometer_km: input.odometer_km, fuel_level: input.fuel_level, photo_count: input.photo_document_ids?.length ?? 0 },
      requestId: ctx.requestId,
      ip: ctx.ip,
    });
    return row;
  });

  return serializeHandover(updated);
}

export async function confirmHandover(userId: string, handoverId: string, ctx: RequestContext) {
  const { merchant, booking, handover } = await requireOwnHandover(userId, handoverId);
  await requireHandoverNotExpired(handover);
  if (handover.state !== "otp_verified" && handover.state !== "condition_logged") {
    conflict(
      "required_steps_incomplete",
      handover.kind === "return"
        ? "Log the vehicle's condition before confirming."
        : "Verify the hirer's code before confirming.",
    );
  }

  const updated = await db.transaction(async (trx) => {
    const [row] = await trx<HandoverRow>("handovers")
      .where({ id: handover.id })
      .whereIn("state", ["otp_verified", "condition_logged"])
      .update({ state: "confirmed", confirmed_at: new Date() })
      .returning("*");
    if (!row) conflict("session_closed", "This handover session is already closed.");
    await appendBookingEvent(trx, {
      bookingId: booking.id,
      merchantId: merchant.id,
      kind: "handover_confirmed",
      tone: "green",
      label: "Checked over together",
      body: handover.kind === "pickup" ? "Condition photos attached at pick-up." : "Condition checked on return.",
      actorType: "merchant",
    });
    await writeAuditEntry(trx, {
      actorId: userId,
      actorType: "user",
      action: "handover.confirmed",
      entityType: "booking",
      entityId: booking.id,
      requestId: ctx.requestId,
      ip: ctx.ip,
    });
    return row;
  });

  return serializeHandover(updated);
}

/**
 * The keys don't change hands until Ops has cleared the papers this hire
 * needs - the ID always, the licence only when the renter drives (owner's
 * decision 3, 2026-11-26; one rule in `lib/renter-papers.ts`, shared with
 * the request and pay gates). Payment is already refused until they are
 * cleared (H5), so a paid booking only reaches this if Ops later
 * withdraws a clearance - a backstop, not the place a renter finds out.
 */
async function assertHirerDocumentsAccepted(booking: BookingRow): Promise<void> {
  const papers = await bookingPapers(booking);
  const outstanding = papers.items.filter((i) => i.state !== "ok").map((i) => i.kind);
  if (outstanding.length > 0) {
    unprocessable(
      "hirer_documents_not_accepted",
      `The hirer's ${outstanding.map((k) => k.replace("_", " ")).join(" and ")} still need to clear review before the keys change hands.`,
    );
  }
}

export async function completeHandover(userId: string, handoverId: string, ctx: RequestContext) {
  const { merchant, booking, handover } = await requireOwnHandover(userId, handoverId);
  await requireHandoverNotExpired(handover);
  if (handover.state !== "confirmed") conflict("not_confirmed", "Confirm the handover before completing it.");
  if (handover.kind === "pickup") {
    // Checked again here: Ops may have turned the switch on meanwhile.
    await assertPaidForPickup(booking);
    await assertHirerDocumentsAccepted(booking);
  }

  const now = new Date();
  const bookingUpdate: Partial<BookingRow> =
    handover.kind === "pickup"
      ? { status: "active" }
      : {
          status: "completed",
          returned_at: now,
          deposit_release_at: new Date(now.getTime() + DEPOSIT_HOLD_HOURS * 60 * 60 * 1000),
          rating_open_until: new Date(now.getTime() + RATING_WINDOW_DAYS * 24 * 60 * 60 * 1000),
        };

  const notificationIds: string[] = [];
  const [updatedBooking, updatedHandover] = await db.transaction(async (trx) => {
    // Only from the status this step expects, so a booking cancelled
    // meanwhile stays cancelled (HS1). The booking is taken before the
    // handover, the same order as a cancel, so the two queue.
    const [bookingRow] = await trx<BookingRow>("bookings")
      .where({ id: booking.id, status: handover.kind === "pickup" ? "confirmed" : "active" })
      .update(bookingUpdate)
      .returning("*");
    if (!bookingRow) conflict("booking_changed", "This booking has changed since you opened the handover. Reload to see where it stands.");

    const [handoverRow] = await trx<HandoverRow>("handovers")
      .where({ id: handover.id, state: "confirmed" })
      .update({ state: "completed", completed_at: now })
      .returning("*");
    if (!handoverRow) conflict("booking_changed", "This handover has changed since you opened it. Reload to see where it stands.");
    // A driver-only job's code texted to the driver (DR4) is moot once the
    // owner has run the pickup themselves.
    if (handover.kind === "pickup") {
      await trx<HandoverRow>("handovers")
        .where({ booking_id: booking.id, kind: "pickup", code_holder: "driver", state: "otp_sent" })
        .update({ state: "expired" });
    }

    await appendBookingEvent(trx, {
      bookingId: booking.id,
      merchantId: merchant.id,
      kind: handover.kind === "pickup" ? "vehicle_handed_over" : "vehicle_returned",
      tone: "green",
      label: handover.kind === "pickup" ? "Vehicle handed over" : "Vehicle returned",
      body:
        handover.kind === "pickup"
          ? "Checked over together at pick-up."
          : "Checked over on return. Anything wrong? Email support@cral.co.ke.",
      actorType: "merchant",
    });
    await writeAuditEntry(trx, {
      actorId: userId,
      actorType: "user",
      action: handover.kind === "pickup" ? "booking.activated" : "booking.completed",
      entityType: "booking",
      entityId: booking.id,
      after: { status: bookingUpdate.status },
      requestId: ctx.requestId,
      ip: ctx.ip,
    });

    // Only the return leg is worth a notification — a merchant runs the
    // pick-up handover themselves, so it isn't news to them. Same reasoning
    // applies to the renter: they were standing there for both legs, so
    // only the return (which closes the trip) gets an in-app row.
    if (handover.kind !== "pickup") {
      notificationIds.push(
        await notify(trx, {
          merchantId: merchant.id,
          category: "return",
          title: `${bookingRow.ref} · vehicle returned and checked`,
          body: "The return handover is done. If anything is wrong, email support@cral.co.ke.",
          ref: bookingRow.ref,
          subjectType: "booking",
          subjectId: booking.id,
        }),
      );
      // "Rate the owner" is deliberately not offered here - no customer-side
      // rating endpoint exists yet (nothing writes ratee_type = "merchant"),
      // and a CTA pointing at a feature that doesn't exist is exactly the
      // kind of fabrication CLAUDE.md rules out.
      await notify(trx, {
        userId: booking.hirer_id,
        category: "return",
        title: `${bookingRow.ref} · trip complete`,
        body: "Thanks for returning it in good order.",
        ref: bookingRow.ref,
        subjectType: "booking",
        subjectId: booking.id,
      });
    }
    return [bookingRow, handoverRow] as const;
  });

  await enqueueNotificationDelivery(merchant.id, notificationIds);

  const [subject, hirer] = await Promise.all([subjectOf(updatedBooking), hirerInfoOf(updatedBooking.hirer_id)]);
  return { booking: await serializeDetail(updatedBooking, subject, hirer), handover: serializeHandover(updatedHandover) };
}

// ---------------------------------------------------------------------
// Reports (a money claim, capped and settled entirely server-side, or a
// no-money conduct report). The merchant states what an issue cost to put
// right; none of the deposit mechanics below are exposed to them.
// ---------------------------------------------------------------------

function serializeReport(r: BookingReportRow) {
  return {
    id: r.id,
    booking_id: r.booking_id,
    kind: r.kind,
    category: r.category,
    description: r.description,
    amount: money(r.amount_amount, r.amount_currency),
    evidence_document_ids: r.evidence_document_ids,
    status: r.status,
    escalated_dispute_id: r.escalated_dispute_id,
    filed_at: r.created_at.toISOString(),
  };
}

export async function listBookingReports(userId: string, bookingId: string) {
  const { booking } = await requireOwnBooking(userId, bookingId);
  const reports = await db<BookingReportRow>("booking_reports").where({ booking_id: booking.id }).orderBy("created_at", "desc");
  return { data: reports.map(serializeReport) };
}

function reportWindowOk(booking: BookingRow): boolean {
  if (booking.status === "active") return true;
  if (booking.status !== "completed" || !booking.returned_at) return false;
  // 14-day reportable window from the actual return moment — a real
  // column, not back-computed from deposit_release_at (which now moves
  // independently: filing a claim extends it from 24h to 48h below).
  return Date.now() <= booking.returned_at.getTime() + REPORT_WINDOW_DAYS * 24 * 60 * 60 * 1000;
}

function claimableNow(booking: BookingRow): boolean {
  return booking.status === "completed" && !booking.deposit_released && !!booking.deposit_release_at && Date.now() < booking.deposit_release_at.getTime();
}

export async function createBookingReport(userId: string, bookingId: string, input: CreateBookingReportInput, ctx: RequestContext) {
  const { merchant, booking } = await requireOwnBooking(userId, bookingId);

  if (!reportWindowOk(booking)) {
    conflict("report_window_closed", "Reports can only be filed while a booking is on hire or within 14 days of its return.");
  }
  if (input.category === "damage" && !booking.has_pickup_condition_photos) {
    unprocessable("photos_required", "No pickup condition photos are on file for this booking, so a damage claim can't be filed.");
  }

  let amount: Money | null = null;
  let escalatedDisputeId: string | null = null;
  if (input.kind === "claim") {
    if (!claimableNow(booking)) {
      conflict("claim_window_closed", "The window to file a cost claim for this hire has closed. You can still file a conduct report.");
    }
    const requested = input.amount!;
    const cap = booking.deposit_amount;
    amount = kes(Math.min(requested, cap));
    if (requested > cap) escalatedDisputeId = generateId("dispute");
  }

  const report = await db.transaction(async (trx) => {
    const [row] = await trx<BookingReportRow>("booking_reports")
      .insert({
        id: generateId("bookingReport"),
        booking_id: booking.id,
        merchant_id: merchant.id,
        kind: input.kind,
        category: input.category,
        description: input.description,
        amount_amount: amount?.amount ?? null,
        amount_currency: amount?.currency ?? null,
        evidence_document_ids: input.evidence_document_ids ?? [],
        escalated_dispute_id: escalatedDisputeId,
      })
      .returning("*");
    if (!row) throw new Error("Failed to file report");

    if (input.kind === "claim" && booking.returned_at) {
      const extendedRelease = new Date(booking.returned_at.getTime() + CLAIM_DEPOSIT_HOLD_HOURS * 60 * 60 * 1000);
      // Not once the sweep has released it: the owner may already be on a run (HS2).
      const held = await trx<BookingRow>("bookings")
        .where({ id: booking.id, deposit_released: false })
        .update({ deposit_release_at: extendedRelease });
      if (held === 0) {
        conflict("claim_window_closed", "The window to file a cost claim for this hire has closed. You can still file a conduct report.");
      }
      await appendBookingEvent(trx, {
        bookingId: booking.id,
        merchantId: merchant.id,
        kind: "claim_under_review",
        tone: "amber",
        label: "Claim under review",
        body: "CRAL is reviewing your claim. This usually takes up to 48 hours.",
        actorType: "system",
      });
    }

    await appendBookingEvent(trx, {
      bookingId: booking.id,
      merchantId: merchant.id,
      kind: input.kind === "claim" ? "claim_filed" : "conduct_reported",
      tone: "amber",
      label: input.kind === "claim" ? "Claim filed" : "Conduct reported",
      body: input.description,
      actorType: "merchant",
    });
    await writeAuditEntry(trx, {
      actorId: userId,
      actorType: "user",
      action: "booking.report_filed",
      entityType: "booking",
      entityId: booking.id,
      after: { kind: input.kind, category: input.category, amount },
      requestId: ctx.requestId,
      ip: ctx.ip,
    });
    return row;
  });

  return serializeReport(report);
}

// ---------------------------------------------------------------------
// Hirer-history drawer
// ---------------------------------------------------------------------

export async function getHirerHistory(userId: string, bookingId: string) {
  const { booking } = await requireOwnBooking(userId, bookingId);
  const [user, allBookings, rating, papers] = await Promise.all([
    db("users").where({ id: booking.hirer_id }).first(),
    db<BookingRow>("bookings").where({ hirer_id: booking.hirer_id }),
    ratingSummary(booking.hirer_id, "hirer"),
    bookingPapers(booking),
  ]);

  const completed = allBookings.filter((b) => b.status === "completed");
  const cancelled = allBookings.filter((b) => b.status === "cancelled");
  // Real now (admin-renters slice): both rows Ops-accepted, same check
  // completeHandover's pickup gate runs. Until that slice existed there
  // was no admin review and nothing honest to key a ✓ badge off — a
  // hardcoded `true` here was exactly the kind of fabricated trust signal
  // this product's whole premise says never to do.
  // Since H5 that is the papers *this* hire needs: a chauffeured hire's
  // renter is cleared on their ID alone, a self-drive one on both.
  const idVerified = papers.cleared;

  return {
    name: user?.full_name ?? "Hirer",
    member_since: (user?.created_at ?? booking.created_at).toISOString().slice(0, 10),
    trip_count: allBookings.length,
    average_rating: rating?.average ?? null,
    rating_count: rating?.count ?? 0,
    completed_count: completed.length,
    late_return_count: 0, // not tracked yet — no column distinguishes an on-time vs late return
    cancellation_count: cancelled.length,
    licence_valid_to: null, // the expiry date itself isn't collected at renter-document upload
    id_verified: idVerified,
  };
}

// ---------------------------------------------------------------------
// Rating
// ---------------------------------------------------------------------

export async function rateHirer(userId: string, bookingId: string, input: RateHirerInput, ctx: RequestContext) {
  const { merchant, booking } = await requireOwnBooking(userId, bookingId);
  if (booking.status !== "completed") conflict("booking_not_completed", "Only a completed booking can be rated.");
  if (!booking.rating_open_until || booking.rating_open_until.getTime() < Date.now()) {
    conflict("rating_window_closed", "The 14-day rating window for this booking has closed.");
  }

  const existing = await db<BookingEventRow>("booking_events").where({ booking_id: booking.id, kind: "rated" }).first();
  if (existing) conflict("already_rated", "You've already rated this hirer for this booking.");

  const [subject, hirer] = await Promise.all([subjectOf(booking), hirerInfoOf(booking.hirer_id)]);

  await db.transaction(async (trx) => {
    await trx("ratings").insert({
      id: generateId("review"),
      booking_id: booking.id,
      rater_id: userId,
      ratee_id: booking.hirer_id,
      ratee_type: "hirer",
      stars: input.stars,
      comment: input.comment ?? null,
    });
    await appendBookingEvent(trx, {
      bookingId: booking.id,
      merchantId: merchant.id,
      kind: "rated",
      tone: "grey",
      label: `You rated ${hirer.full_name} ${input.stars}/5`,
      body: input.comment ?? null,
      actorType: "merchant",
    });
    await writeAuditEntry(trx, {
      actorId: userId,
      actorType: "user",
      action: "booking.hirer_rated",
      entityType: "booking",
      entityId: booking.id,
      after: { stars: input.stars },
      requestId: ctx.requestId,
      ip: ctx.ip,
    });
  });

  return serializeDetail(booking, subject, hirer);
}

// ---------------------------------------------------------------------
// Background: expire unanswered requests (spec §14's 12h response window)
// ---------------------------------------------------------------------

/**
 * Requests whose clock has run out. Unanswered requests and quote requests
 * lapse on the 12-hour response window; a sent quote on its own 48-hour
 * clock (PR T3). Neither runs while another booking holds the dates on a
 * deadline, because the owner can't say yes then (hire safety HS3); the
 * request still ends when its own pickup time passes.
 */
function whereRequestLapsed(qb: Knex.QueryBuilder, now: Date): void {
  qb.where((q) =>
    q
      .where((w) =>
        w.whereIn("bookings.status", ["requested", "quote_requested"]).where("bookings.response_due_at", "<", now),
      )
      .orWhere((w) => w.where("bookings.status", "quoted").where("bookings.quote_expires_at", "<", now)),
  ).where((q) =>
    q.where("bookings.pickup_at", "<=", now).orWhereNotExists(function liveHold() {
      // `hold_due_at` is set only on an accepted, unpaid booking.
      this.select(db.raw("1"))
        .from("bookings as held")
        .where("held.status", "confirmed")
        .whereNotNull("held.hold_due_at")
        .whereRaw("held.pickup_at < bookings.dropoff_at AND held.dropoff_at > bookings.pickup_at")
        .whereRaw("(held.vehicle_id = bookings.vehicle_id OR held.driver_id = bookings.driver_id)");
    }),
  );
}

export async function expireStaleBookingRequests(
  now: Date = new Date(),
  /** Tests only: leave other files' bookings alone. */
  onlyBookingIds?: string[],
): Promise<number> {
  const stale = (await db("bookings").modify((q) => {
    whereRequestLapsed(q, now);
    if (onlyBookingIds) q.whereIn("id", onlyBookingIds);
  })) as BookingRow[];

  for (const booking of stale) {
    const done = await db.transaction(async (trx) => {
      const updatedRows = await trx<BookingRow>("bookings")
        .where({ id: booking.id, status: booking.status }) // re-check status inside the txn in case it was just answered
        // and its clock, in case a released hold has just given it a fresh one
        .modify((q) => whereRequestLapsed(q, now))
        .update({
          status: "expired",
          refund_amount: booking.gross_amount,
          refund_currency: booking.gross_currency,
          commission_amount: 0,
          merchant_net_amount: 0,
        });
      // The merchant answered between the initial scan and this
      // transaction — the WHERE matched 0 rows, so nothing actually
      // changed. Skip the event/audit writes too, or the timeline would
      // permanently show a false "Request expired" on a booking that was
      // in fact accepted or declined in time.
      if (updatedRows === 0) return null;
      const closed = await onBookingClosed(trx, booking, now);
      /**
       * Recorded before the timeline event, so the event can say what
       * actually happened. `recordRefund` returns null when there was
       * nothing to refund, which since 2026-09-21 is the normal case -
       * a renter pays only after acceptance, so a request nobody
       * answered was never charged.
       *
       * The body used to claim "refunded in full" unconditionally. That
       * was written for the brief pay-first flow and became a standing
       * falsehood about money the moment the order was reversed.
       */
      const refundId = await recordRefund(trx, {
        bookingId: booking.id,
        reason: "expired",
        actorId: null,
        requestId: null,
        ip: null,
      });
      await appendBookingEvent(trx, {
        bookingId: booking.id,
        merchantId: booking.merchant_id,
        kind: "expired",
        tone: "grey",
        label: booking.status === "quoted" ? "Quote expired" : "Request expired",
        body:
          booking.status === "quoted"
            ? "The hirer didn't accept within 48 hours. The dates are open again - nothing was charged."
            : refundId
              ? "No answer within 12 hours. The hirer has been refunded in full."
              : "No answer within 12 hours. The dates are open again - the hirer was never charged.",
        actorType: "system",
      });
      await writeAuditEntry(trx, {
        actorId: null,
        actorType: "system",
        action: "booking.expired",
        entityType: "booking",
        entityId: booking.id,
        before: { status: booking.status },
        after: { status: "expired" },
      });
      // Sent after commit by the caller - a provider timeout must not
      // roll back the expiry that caused it.
      return { refundId, closed };
    });
    if (!done) continue;
    await enqueueClosedNotices(done.closed);
    if (done.refundId) await executeRefund(done.refundId, booking.ref);
  }
  return stale.length;
}

// ---------------------------------------------------------------------
// Background: end the deposit hold after a return (hire safety HS2)
// ---------------------------------------------------------------------

/**
 * Releases the deposit hold on returned hires once `deposit_release_at` has
 * passed: 24 h after return, or 48 h when a claim moved it. This is what
 * lets a paid hire reach a payout run (`payouts/service.ts#wherePayableHire`);
 * it moves no money. Paid and unpaid hires are both released.
 *
 * A null `deposit_release_at` stays out: only seeded rows have one.
 * Returns how many were released.
 */
export async function releaseEndedDepositHolds(now: Date = new Date()): Promise<number> {
  const ended = (await db<BookingRow>("bookings")
    .where({ status: "completed", deposit_released: false })
    .where("deposit_release_at", "<=", now)
    .pluck("id")) as string[];

  let released = 0;
  for (const id of ended) {
    released += await db.transaction(async (trx) => {
      // Asked again here: a claim may have moved the date since the scan.
      const [row] = await trx<BookingRow>("bookings")
        .where({ id, status: "completed", deposit_released: false })
        .where("deposit_release_at", "<=", now)
        .update({ deposit_released: true })
        .returning("*");
      if (!row) return 0;
      await writeAuditEntry(trx, {
        actorId: null,
        actorType: "system",
        action: "booking.deposit_hold_released",
        entityType: "booking",
        entityId: id,
        before: { deposit_released: false },
        after: { deposit_released: true, deposit_release_at: row.deposit_release_at },
      });
      return 1;
    });
  }
  return released;
}

export { RESPONSE_WINDOW_HOURS };
