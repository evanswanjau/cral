import { ApiError, kes, type Money } from "@cral/types";
import { db } from "../../db/client.js";
import { holdOf } from "../../lib/booking-hold.js";
import { applyCursor, toPaginatedResult } from "../../lib/pagination.js";
import type { BookingRow, BookingStatus, HandoverRow } from "../bookings/db-types.js";
import { readCaseDocument } from "../admin-vehicles/service.js";
import type { VehicleRow, DocumentRow } from "../merchant/db-types.js";
import type { PaymentRequestRow } from "../payments/service.js";
import { RENTER_DOC_KINDS } from "../customer-account/schemas.js";
import { routeAndLoadOf } from "../../lib/booking-route.js";
import { quoteOf } from "../../lib/booking-quote.js";
import { generateId } from "../../lib/ids.js";
import { writeAuditEntry } from "../../lib/audit.js";
import { isPaidInFull } from "../../lib/booking-paid.js";
import { notifyAdmins } from "../../lib/admin-notifications.js";
import { deliverDriverJobSms } from "../../jobs/driver-job-sms.js";

/**
 * Read-only Ops visibility into customer bookings - the same footing as
 * the Merchants lens ("approving a vehicle does not verify the business -
 * those are two separate decisions"). No decision endpoint lives here;
 * cancel/refund/dispute belong to a later phase.
 */

/** The list's tabs: groups of statuses, in the words the Portal uses. */
export const BOOKING_TABS = {
  pending: ["requested", "quote_requested", "quoted"],
  confirmed: ["confirmed"],
  on_hire: ["active"],
  completed: ["completed"],
  cancelled: ["declined", "expired", "cancelled"],
} as const satisfies Record<string, readonly BookingStatus[]>;
export type BookingTab = keyof typeof BOOKING_TABS;

/** What was hired, as the list filters and shows it. */
export const BOOKING_TYPES = ["self_drive", "with_driver", "driver_only", "machine", "truck"] as const;
export type BookingType = (typeof BOOKING_TYPES)[number];

export const BOOKING_SORTS = { requested: "created_at", pickup: "pickup_at", total: "gross_amount" } as const;
export type BookingSort = keyof typeof BOOKING_SORTS;

export interface ListAdminBookingsQuery {
  /** A tab, or nothing for all. */
  tab?: BookingTab;
  /** Ref, hirer name or email, merchant name, or registration (ILIKE). */
  q?: string;
  types?: BookingType[];
  /** Nairobi days, YYYY-MM-DD, both inclusive. */
  pickupFrom?: string;
  pickupTo?: string;
  requestedFrom?: string;
  requestedTo?: string;
  /** Only bookings Ops flagged for follow-up. */
  flagged?: boolean;
  sort: BookingSort;
  dir: "asc" | "desc";
  cursor?: string;
  pageSize: number;
}

/** The first instant of a Nairobi day; Nairobi is UTC+3 all year (no DST). */
const dayStart = (day: string) => new Date(`${day}T00:00:00+03:00`);
const dayEnd = (day: string) => {
  const end = dayStart(day);
  end.setUTCDate(end.getUTCDate() + 1);
  return end;
};

interface NameLookup {
  hirerNames: Map<string, string>;
  /** Null where the merchant has no name on file. */
  merchantNames: Map<string, string | null>;
  vehicles: Map<string, Pick<VehicleRow, "make" | "model" | "year" | "registration" | "type">>;
  driverNames: Map<string, string>;
}

async function lookupsFor(bookings: BookingRow[]): Promise<NameLookup> {
  const hirerIds = [...new Set(bookings.map((b) => b.hirer_id))];
  const merchantIds = [...new Set(bookings.map((b) => b.merchant_id))];
  const vehicleIds = [...new Set(bookings.map((b) => b.vehicle_id).filter((v): v is string => !!v))];
  // Driver-only bookings have no car of ours (docs/plans/drivers.md).
  const driverIds = [...new Set(bookings.map((b) => b.driver_id).filter((v): v is string => !!v))];

  const [hirers, merchants, vehicles, drivers] = await Promise.all([
    db("users").whereIn("id", hirerIds).select("id", "full_name", "email"),
    db("merchants").whereIn("id", merchantIds).select("id", "owner_type", "company_name", "first_name", "surname"),
    db<VehicleRow>("vehicles").whereIn("id", vehicleIds).select("id", "make", "model", "year", "registration", "type"),
    driverIds.length ? db("drivers").whereIn("id", driverIds).select("id", "full_name") : Promise.resolve([] as Array<{ id: string; full_name: string }>),
  ]);

  return {
    hirerNames: new Map(hirers.map((h) => [h.id, h.full_name ?? h.email])),
    merchantNames: new Map(
      merchants.map((m) => [
        m.id,
        m.owner_type === "company" && m.company_name ? m.company_name : [m.first_name, m.surname].filter(Boolean).join(" ") || null,
      ]),
    ),
    vehicles: new Map(vehicles.map((v) => [v.id, v])),
    driverNames: new Map(drivers.map((d) => [d.id, d.full_name])),
  };
}

/** What was hired: the vehicle's own type first, then whether a driver is on it. */
function typeOf(b: BookingRow, vehicle: Pick<VehicleRow, "type"> | undefined): BookingType {
  if (vehicle?.type === "truck") return "truck";
  if (vehicle?.type === "machinery") return "machine";
  if (b.driver_id && !b.vehicle_id) return "driver_only";
  if (b.driver_id) return "with_driver";
  return "self_drive";
}

/** One line for a vehicle, for the detail page: "Toyota Axio 2019 (KDA 1EY4YN)", with the driver if any. */
function vehicleLabel(b: BookingRow, lookups: NameLookup): string {
  const v = b.vehicle_id ? lookups.vehicles.get(b.vehicle_id) : undefined;
  const car = v ? `${v.make} ${v.model} ${v.year} (${v.registration})` : null;
  const driver = b.driver_id ? lookups.driverNames.get(b.driver_id) : undefined;
  if (driver) return car ? `${car} with driver ${driver}` : `Driver ${driver} (renter's own car)`;
  return car ?? "(vehicle no longer on file)";
}

function serializeSummary(b: BookingRow, lookups: NameLookup) {
  const v = b.vehicle_id ? lookups.vehicles.get(b.vehicle_id) : undefined;
  return {
    id: b.id,
    ref: b.ref,
    flagged: b.ops_flagged_at !== null,
    status: b.status,
    type: typeOf(b, v),
    pickup_at: b.pickup_at.toISOString(),
    dropoff_at: b.dropoff_at.toISOString(),
    gross: kes(b.gross_amount) as Money,
    hirer_name: lookups.hirerNames.get(b.hirer_id) ?? "(unknown)",
    /** Null when the merchant has no name on file: the Portal says so in words. */
    merchant_name: lookups.merchantNames.get(b.merchant_id) ?? null,
    /** Make and model, no year; null on a driver-only booking or a vehicle no longer on file. */
    vehicle_name: v ? `${v.make} ${v.model}` : null,
    registration: v?.registration ?? null,
    driver_name: (b.driver_id && lookups.driverNames.get(b.driver_id)) || null,
    vehicle_label: vehicleLabel(b, lookups),
    driver_id: b.driver_id,
    created_at: b.created_at.toISOString(),
  };
}

const vehiclesOfType = (types: string[]) => db("vehicles").select("id").whereIn("type", types);

/** Everything the list narrows on except the tab, so the tab counts reflect the same view. */
function narrowed(query: Omit<ListAdminBookingsQuery, "tab" | "sort" | "dir" | "cursor" | "pageSize">) {
  let qb = db<BookingRow>("bookings");
  if (query.q) {
    // `%` and `_` typed by Ops are matched literally.
    const like = `%${query.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    qb = qb.where((w) =>
      w
        .whereILike("bookings.ref", like)
        .orWhereIn("bookings.hirer_id", db("users").select("id").whereILike("full_name", like).orWhereILike("email", like))
        .orWhereIn(
          "bookings.merchant_id",
          db("merchants")
            .select("id")
            .whereILike("company_name", like)
            .orWhereRaw("concat_ws(' ', first_name, surname) ILIKE ?", [like]),
        )
        .orWhereIn("bookings.vehicle_id", db("vehicles").select("id").whereILike("registration", like)),
    );
  }
  if (query.pickupFrom) qb = qb.where("bookings.pickup_at", ">=", dayStart(query.pickupFrom));
  if (query.pickupTo) qb = qb.where("bookings.pickup_at", "<", dayEnd(query.pickupTo));
  if (query.requestedFrom) qb = qb.where("bookings.created_at", ">=", dayStart(query.requestedFrom));
  if (query.requestedTo) qb = qb.where("bookings.created_at", "<", dayEnd(query.requestedTo));
  if (query.types?.length) {
    const types = new Set(query.types);
    qb = qb.where((w) => {
      // Each OR branch is one type, so the set reads as "any of these".
      w.whereRaw("false");
      if (types.has("truck")) w.orWhereIn("bookings.vehicle_id", vehiclesOfType(["truck"]));
      if (types.has("machine")) w.orWhereIn("bookings.vehicle_id", vehiclesOfType(["machinery"]));
      if (types.has("driver_only")) w.orWhere((d) => d.whereNotNull("bookings.driver_id").whereNull("bookings.vehicle_id"));
      if (types.has("with_driver"))
        w.orWhere((d) => d.whereNotNull("bookings.driver_id").whereNotNull("bookings.vehicle_id").whereNotIn("bookings.vehicle_id", vehiclesOfType(["truck", "machinery"])));
      if (types.has("self_drive"))
        w.orWhere((d) => d.whereNull("bookings.driver_id").whereNotNull("bookings.vehicle_id").whereNotIn("bookings.vehicle_id", vehiclesOfType(["truck", "machinery"])));
    });
  }
    if (query.flagged) qb = qb.whereNotNull("bookings.ops_flagged_at");
  return qb;
}

export async function listAdminBookings(query: ListAdminBookingsQuery) {
  const base = narrowed(query);
  let qb = base.clone();
  if (query.tab) qb = qb.whereIn("bookings.status", BOOKING_TABS[query.tab]);

  const sortColumn = BOOKING_SORTS[query.sort];
  const [rows, totalRow, byStatus] = await Promise.all([
    applyCursor(qb.clone(), { sortColumn, direction: query.dir, limit: query.pageSize, ...(query.cursor ? { cursor: query.cursor } : {}) }) as unknown as Promise<BookingRow[]>,
    qb.clone().count<{ count: string }[]>({ count: "*" }).first(),
    base.clone().select("status").count<{ status: BookingStatus; count: string }[]>({ count: "*" }).groupBy("status"),
  ]);
  const result = toPaginatedResult(rows, query.pageSize, sortColumn);
  const lookups = await lookupsFor(result.data);

  const perStatus = new Map(byStatus.map((r) => [r.status, Number(r.count)]));
  const sum = (statuses: readonly BookingStatus[]) => statuses.reduce((n, s) => n + (perStatus.get(s) ?? 0), 0);
  const counts = {
    all: [...perStatus.values()].reduce((n, c) => n + c, 0),
    pending: sum(BOOKING_TABS.pending),
    confirmed: sum(BOOKING_TABS.confirmed),
    on_hire: sum(BOOKING_TABS.on_hire),
    completed: sum(BOOKING_TABS.completed),
    cancelled: sum(BOOKING_TABS.cancelled),
  };

  return {
    items: result.data.map((b) => serializeSummary(b, lookups)),
    total: Number(totalRow?.count ?? 0),
    counts,
    next_cursor: result.next_cursor,
    has_more: result.has_more,
  };
}

/** How many bookings were requested after `since`: the list's "N new bookings" bar. */
export async function countBookingsSince(since: Date): Promise<number> {
  const row = await db("bookings").where("created_at", ">", since).count<{ count: string }[]>({ count: "*" }).first();
  return Number(row?.count ?? 0);
}

const PAYMENT_STATUS_NONE = "none" as const;

export async function getAdminBooking(id: string) {
  const booking = await db<BookingRow>("bookings").where({ id }).first();
  if (!booking) {
    throw new ApiError({ status: 404, type: "not_found", code: "booking_not_found", message: "No such booking." });
  }

  const [lookups, hirer, idDocs, payment, vehicle, merchantOwner, driver, handovers, photos, linked, notes, flaggedBy] = await Promise.all([
    lookupsFor([booking]),
    db("users").where({ id: booking.hirer_id }).first("email", "phone"),
    db<DocumentRow>("documents")
      .where({ user_id: booking.hirer_id })
      .whereIn("kind", RENTER_DOC_KINDS),
    booking.payment_request_id
      ? db<PaymentRequestRow>("payment_requests").where({ id: booking.payment_request_id }).first("status")
      : null,
    booking.vehicle_id
      ? db<VehicleRow>("vehicles")
          .where({ id: booking.vehicle_id })
          .first("id", "make", "model", "year", "registration", "type", "transmission", "fuel", "colour", "seats", "county", "status", "daily_rate_amount", "hiring_unit")
      : null,
    db("merchants as m").join("users as u", "u.id", "m.user_id").where("m.id", booking.merchant_id).first("u.phone", "u.email"),
    booking.driver_id ? db("drivers").where({ id: booking.driver_id }).first("id", "full_name", "phone", "county", "status", "photo_id") : null,
    db<HandoverRow>("handovers").where({ booking_id: booking.id }).orderBy("created_at", "asc").select("*"),
    // The listing's photos and the renter's pickup-condition photos, both documents.
    (booking.vehicle_id
      ? db<DocumentRow>("documents").where({ vehicle_id: booking.vehicle_id, kind: "vehicle_photo" }).orWhere({ booking_id: booking.id, kind: "handover_photo" })
      : db<DocumentRow>("documents").where({ booking_id: booking.id, kind: "handover_photo" })
    )
      .orderBy("created_at", "asc")
      .select("id", "kind", "original_name", "content_type", "created_at", "booking_id") as Promise<Array<Pick<DocumentRow, "id" | "kind" | "original_name" | "content_type" | "created_at">>>,
    booking.linked_booking_id ? db<BookingRow>("bookings").where({ id: booking.linked_booking_id }).first("id", "ref", "status") : null,
    db<BookingNoteRow>("booking_notes as n")
      .join("admin_users as a", "a.id", "n.admin_id")
      .where("n.booking_id", booking.id)
      .orderBy("n.created_at", "desc")
      .select("n.id", "n.body", "n.created_at", "a.full_name as admin_name") as unknown as Promise<Array<{ id: string; body: string; created_at: Date; admin_name: string }>>,
    booking.ops_flagged_by ? db("admin_users").where({ id: booking.ops_flagged_by }).first("full_name") : null,
  ]);
  const vehiclePhotos = photos.filter((p) => p.kind === "vehicle_photo");
  const conditionPhotos = photos.filter((p) => p.kind === "handover_photo");
  const photoOf = (p: Pick<DocumentRow, "id" | "original_name" | "content_type" | "created_at">) => ({
    document_id: p.id,
    url: `/admin/bookings/${booking.id}/photos/${p.id}`,
    original_name: p.original_name,
    content_type: p.content_type,
    uploaded_at: p.created_at.toISOString(),
  });

  const idVerified = (RENTER_DOC_KINDS as readonly string[]).every(
    (kind) => idDocs.find((d) => d.kind === kind)?.review_state === "ok",
  );

  const summary = serializeSummary(booking, lookups);
  return {
    ...summary,
    // The detail page prints the owner as one line; the list gets null and chooses its own words.
    merchant_name: summary.merchant_name ?? "(no name on file)",
    hirer_id: booking.hirer_id,
    hirer_email: hirer?.email ?? "(unknown)",
    hirer_phone: hirer?.phone ?? null,
    hirer_id_verified: idVerified,
    // Each identity document's state, so the page can say which one waits and link to its review.
    hirer_documents: RENTER_DOC_KINDS.map((kind) => {
      const d = idDocs.find((x) => x.kind === kind);
      return { kind, state: d ? d.review_state : "missing" };
    }),
    merchant_id: booking.merchant_id,
    merchant_phone: merchantOwner?.phone ?? null,
    merchant_email: merchantOwner?.email ?? null,
    vehicle_id: booking.vehicle_id,
    // The car as listed, with its photos (the Portal detail page, 2026-12-17).
    vehicle: vehicle
      ? {
          id: vehicle.id,
          make: vehicle.make,
          model: vehicle.model,
          year: vehicle.year,
          registration: vehicle.registration,
          type: vehicle.type,
          transmission: vehicle.transmission,
          fuel: vehicle.fuel,
          colour: vehicle.colour,
          seats: vehicle.seats,
          county: vehicle.county,
          status: vehicle.status,
          daily_rate: kes(vehicle.daily_rate_amount) as Money,
          hiring_unit: vehicle.hiring_unit,
          photos: vehiclePhotos.map(photoOf),
        }
      : null,
    driver: driver
      ? { id: driver.id, full_name: driver.full_name, phone: driver.phone, county: driver.county, status: driver.status, has_photo: !!driver.photo_id }
      : null,
    hire_car_details: booking.hire_car_details,
    // How long the dates are held, and why they were released (HS5).
    hold: holdOf(booking),
    close_reason: booking.close_reason,
    linked_booking: linked ? { id: linked.id, ref: linked.ref, status: linked.status } : null,
    rate_unit: booking.rate_unit,
    rate_quantity: booking.rate_quantity,
    // Ops sees the deposit (it is never shown to a merchant).
    deposit: kes(booking.deposit_amount) as Money,
    deposit_release_at: booking.deposit_release_at ? booking.deposit_release_at.toISOString() : null,
    deposit_released: booking.deposit_released,
    cancellation_fee: booking.cancellation_fee_amount === null ? null : (kes(booking.cancellation_fee_amount) as Money),
    refund: booking.refund_amount === null ? null : (kes(booking.refund_amount) as Money),
    payout: { method: booking.payout_method, detail: booking.payout_detail, account_name: booking.payout_account_name },
    decline_note: booking.decline_note,
    rating_open_until: booking.rating_open_until ? booking.rating_open_until.toISOString() : null,
    // The Portal's safe actions (2026-12-17): Ops-only, never shown to a renter or merchant.
    notes: notes.map((n) => ({ id: n.id, body: n.body, admin_name: n.admin_name, created_at: n.created_at.toISOString() })),
    flag: booking.ops_flagged_at ? { reason: booking.ops_flag_reason ?? "", at: booking.ops_flagged_at.toISOString(), by: flaggedBy?.full_name ?? "" } : null,
    can_resend_driver_sms: await canResendDriverSms(booking),
    handovers: handovers.map((h) => ({
      id: h.id,
      kind: h.kind,
      state: h.state,
      code_holder: h.code_holder,
      odometer_km: h.odometer_km,
      fuel_level: h.fuel_level,
      condition_notes: h.condition_notes,
      otp_sent_at: h.otp_sent_at ? h.otp_sent_at.toISOString() : null,
      confirmed_at: h.confirmed_at ? h.confirmed_at.toISOString() : null,
      completed_at: h.completed_at ? h.completed_at.toISOString() : null,
      expires_at: h.expires_at.toISOString(),
    })),
    condition_photos: conditionPhotos.map(photoOf),
    pickup_location: booking.pickup_location,
    dropoff_location: booking.dropoff_location,
    ...routeAndLoadOf(booking),
    quote: quoteOf(booking),
    note_from_hirer: booking.note_from_hirer,
    commission: kes(booking.commission_amount) as Money,
    merchant_net: kes(booking.merchant_net_amount) as Money,
    payment_status: payment?.status ?? PAYMENT_STATUS_NONE,
    response_due_at: booking.response_due_at ? booking.response_due_at.toISOString() : null,
    decline_reason_code: booking.decline_reason_code,
    cancel_reason: booking.cancel_reason,
    returned_at: booking.returned_at ? booking.returned_at.toISOString() : null,
  };
}

/**
 * A photo of this booking's car as listed, or one the renter took at
 * pickup: the document's bytes, only when it belongs to this booking.
 */
export async function readBookingPhoto(bookingId: string, documentId: string) {
  const booking = await db<BookingRow>("bookings").where({ id: bookingId }).first("id", "vehicle_id");
  if (!booking) {
    throw new ApiError({ status: 404, type: "not_found", code: "booking_not_found", message: "No such booking." });
  }
  const doc = await db<DocumentRow>("documents").where({ id: documentId }).first("id", "kind", "vehicle_id", "booking_id");
  const ofListing = !!doc && doc.kind === "vehicle_photo" && !!booking.vehicle_id && doc.vehicle_id === booking.vehicle_id;
  const ofPickup = !!doc && doc.kind === "handover_photo" && doc.booking_id === booking.id;
  if (!ofListing && !ofPickup) {
    throw new ApiError({ status: 404, type: "not_found", code: "document_not_found", message: "That photo isn't on this booking." });
  }
  return readCaseDocument(documentId);
}

interface BookingNoteRow {
  id: string;
  booking_id: string;
  admin_id: string;
  body: string;
  created_at: Date;
  updated_at: Date;
}

export interface AdminContextInput {
  adminId: string;
  adminName: string;
  ip: string | null;
  requestId: string | null;
}

async function requireBooking(id: string): Promise<BookingRow> {
  const booking = await db<BookingRow>("bookings").where({ id }).first();
  if (!booking) throw new ApiError({ status: 404, type: "not_found", code: "booking_not_found", message: "No such booking." });
  return booking;
}

/** An internal note: appended, audited, never shown outside Ops. */
export async function addBookingNote(id: string, body: string, ctx: AdminContextInput) {
  const booking = await requireBooking(id);
  const text = body.trim();
  const note = await db.transaction(async (trx) => {
    const [row] = await trx<BookingNoteRow>("booking_notes")
      .insert({ id: generateId("bookingNote"), booking_id: booking.id, admin_id: ctx.adminId, body: text })
      .returning("*");
    await writeAuditEntry(trx, {
      actorId: ctx.adminId,
      actorType: "admin",
      action: "booking.note_added",
      entityType: "booking",
      entityId: booking.id,
      after: { note_id: row!.id, length: text.length },
      requestId: ctx.requestId,
      ip: ctx.ip,
    });
    return row!;
  });
  return { id: note.id, body: note.body, admin_name: ctx.adminName, created_at: note.created_at.toISOString() };
}

/** Flag the booking for follow-up with a reason, or clear it. One flag per booking. */
export async function setBookingFlag(id: string, reason: string | null, ctx: AdminContextInput) {
  const booking = await requireBooking(id);
  const text = reason?.trim() || null;
  const now = new Date();
  await db.transaction(async (trx) => {
    await trx("bookings")
      .where({ id: booking.id })
      .update(text ? { ops_flag_reason: text, ops_flagged_at: now, ops_flagged_by: ctx.adminId, updated_at: now } : { ops_flag_reason: null, ops_flagged_at: null, ops_flagged_by: null, updated_at: now });
    await writeAuditEntry(trx, {
      actorId: ctx.adminId,
      actorType: "admin",
      action: text ? "booking.flagged" : "booking.flag_cleared",
      entityType: "booking",
      entityId: booking.id,
      before: booking.ops_flagged_at ? { reason: booking.ops_flag_reason } : null,
      after: text ? { reason: text } : null,
      requestId: ctx.requestId,
      ip: ctx.ip,
    });
    // A new or changed flag tells the rest of bookings Ops; clearing one doesn't.
    if (text && text !== booking.ops_flag_reason) {
      await notifyAdmins(trx, {
        kind: "booking_flagged",
        title: `${booking.ref} flagged for follow-up by ${ctx.adminName}`,
        body: text,
        href: `/bookings/${booking.id}`,
        exceptAdminId: ctx.adminId,
      });
    }
  });
  return text ? { reason: text, at: now.toISOString(), by: ctx.adminName } : null;
}

/** A driver's job text can be sent again while the job is paid for and not yet under way. */
async function canResendDriverSms(b: BookingRow): Promise<boolean> {
  return !!b.driver_id && b.status === "confirmed" && (await isPaidInFull(b));
}

/**
 * Send the driver's job SMS again. On a driver-only booking that mints a
 * fresh pickup code and expires the old one (`deliverDriverJobSms`), so
 * the only valid code is the one in the text that went out.
 */
export async function resendDriverJobSms(id: string, ctx: AdminContextInput) {
  const booking = await requireBooking(id);
  if (!(await canResendDriverSms(booking))) {
    throw new ApiError({ status: 409, type: "conflict", code: "driver_sms_not_resendable", message: "The driver's text can only be sent again on a paid booking with a driver that hasn't started." });
  }
  await db.transaction(async (trx) => {
    await trx("bookings").where({ id: booking.id }).update({ driver_sms_sent_at: null, updated_at: new Date() });
    await writeAuditEntry(trx, {
      actorId: ctx.adminId,
      actorType: "admin",
      action: "booking.driver_sms_resent",
      entityType: "booking",
      entityId: booking.id,
      requestId: ctx.requestId,
      ip: ctx.ip,
    });
  });
  await deliverDriverJobSms(booking.id);
  const sent = await db<BookingRow>("bookings").where({ id: booking.id }).first("driver_sms_sent_at");
  return { sent_at: sent?.driver_sms_sent_at ? sent.driver_sms_sent_at.toISOString() : null };
}
