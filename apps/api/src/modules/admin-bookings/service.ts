import { ApiError, kes, type Money } from "@cral/types";
import { db } from "../../db/client.js";
import { applyCursor, toPaginatedResult } from "../../lib/pagination.js";
import type { BookingRow, BookingStatus } from "../bookings/db-types.js";
import type { VehicleRow, DocumentRow } from "../merchant/db-types.js";
import type { PaymentRequestRow } from "../payments/service.js";
import { RENTER_DOC_KINDS } from "../customer-account/schemas.js";
import { routeAndLoadOf } from "../../lib/booking-route.js";
import { quoteOf } from "../../lib/booking-quote.js";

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

  const [lookups, hirer, idDocs, payment] = await Promise.all([
    lookupsFor([booking]),
    db("users").where({ id: booking.hirer_id }).first("email"),
    db<DocumentRow>("documents")
      .where({ user_id: booking.hirer_id })
      .whereIn("kind", RENTER_DOC_KINDS),
    booking.payment_request_id
      ? db<PaymentRequestRow>("payment_requests").where({ id: booking.payment_request_id }).first("status")
      : null,
  ]);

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
    hirer_id_verified: idVerified,
    merchant_id: booking.merchant_id,
    vehicle_id: booking.vehicle_id,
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
