import { ApiError, kes, type Money } from "@cral/types";
import { db } from "../../db/client.js";
import { generateId } from "../../lib/ids.js";
import { nextBookingRef } from "../../lib/booking-ref.js";
import { writeAuditEntry } from "../../lib/audit.js";
import { computeBookingPricing } from "../../lib/booking-pricing.js";
import { encodeCursor, decodeCursor } from "../../lib/pagination.js";
import { notify } from "../../lib/notifications.js";
import { notifyAdmins } from "../../lib/admin-notifications.js";
import { recordRefund, executeRefund } from "../../lib/refunds.js";
import {
  earliestPickupDayKey,
  inclusiveHireDays,
  nairobiDayKey,
} from "../../lib/dates.js";
import {
  enqueueClosedNotices,
  enqueueNotificationDelivery,
  enqueueRenterNotificationDelivery,
} from "../../jobs/notification-delivery.js";
import { baseCatalogQuery } from "../catalog/service.js";
import { basePublicDriverQuery, requirePublicDriver } from "../catalog/drivers.js";
import { driverFirstName, subjectOf } from "../../lib/booking-subject.js";
import { placeLine, routeAndLoadOf } from "../../lib/booking-route.js";
import { OPEN_REQUEST_STATUSES, quoteOf } from "../../lib/booking-quote.js";
import { needsQuote } from "../vehicles/hiring-units.js";
import type { DriverRow, MerchantRow } from "../merchant/db-types.js";
import { getRenterVerification } from "../customer-account/service.js";
import { bookingPapers, papersNeeded } from "../../lib/renter-papers.js";
import type { BookingRow, BookingStatus, HandoverRow } from "../bookings/db-types.js";
import type { CancelBookingInput, CreateBookingInput, EnterDriverCodeInput, ListMyBookingsQuery } from "./schemas.js";
import { hashCode } from "../../lib/otp.js";
import { assertNotSample } from "../../lib/sample-listings.js";
import { findDateClash, lockAndAssertDatesFree } from "../../lib/hire-dates.js";
import { onBookingClosed } from "../../lib/booking-closed.js";
import { canRenterCancel } from "../../lib/booking-cancel.js";
import { holdOf, startHold } from "../../lib/booking-hold.js";
import { isPaidInFull } from "../../lib/booking-paid.js";
import { pickupPlace } from "../../lib/pickup-address.js";
import { noticeAccepted, noticeRenterCancelled } from "../../lib/booking-notices.js";
import { OTP_MAX_ATTEMPTS } from "../../lib/handover-codes.js";

/**
 * The renter's side of a booking. A row created here is an ordinary
 * `bookings` row - it lands in the merchant's existing Bookings queue
 * untouched, and is the first real generator for the
 * `category: "booking"` notification that portal has always rendered.
 *
 * Nothing is charged here. The design's own words: "Send request, pay
 * nothing yet." Payment (`POST /bookings/{id}/pay`) only applies once the
 * merchant has accepted and the booking is `confirmed`.
 */

export interface RequestContext {
  ip: string | null;
  requestId: string | null;
}


/**
 * How long a merchant has to answer. Read from the merchant module's own
 * constant rather than redeclared, so the countdown the renter sees and
 * the deadline the expiry sweep enforces cannot drift apart.
 *
 * NOTE: this is 12 hours. The canvas copy says four ("{owner} has four
 * hours to accept", "REQUEST LAPSES IN"). Flagged rather than silently
 * changed - moving it alters merchant-side behaviour that already ships.
 */
const RESPONSE_WINDOW_HOURS = 12;

interface PublicVehicleForBooking {
  id: string;
  merchant_id: string;
  make: string;
  model: string;
  year: string;
  type: string;
  registration: string;
  seats: number;
  transmission: string;
  chauffeured: boolean;
  county: string | null;
  pickup_address: string | null;
  daily_rate_amount: number;
  hiring_unit: string;
  hourly_rate_amount: number | null;
  trip_rate_amount: number | null;
  minimum_hire_days: number;
  /** Trucks only (PR T1) - what the truck carries, in kg. */
  payload_kg: number | null;
  /** "Always quote me first" (PR T3). */
  quote_required: boolean;
  m_user_id: string;
  m_owner_type: string;
  m_company_name: string | null;
  m_trading_name: string | null;
  m_first_name: string | null;
  m_surname: string | null;
  m_payout_method: string;
  m_payout_same: boolean;
  m_payout_detail: string | null;
}

/**
 * The same two gates the public catalog applies, from the same place: a
 * car is only actionable while it is a live listing on an approved
 * merchant. A car that fails either is a 404, never a 403 - a renter
 * should not be able to tell a paused listing from one that never was.
 */
async function requirePublicVehicle(vehicleId: string): Promise<PublicVehicleForBooking> {
  const row = (await baseCatalogQuery()
    .where("v.id", vehicleId)
    .select(
      "v.id",
      "v.merchant_id",
      "v.make",
      "v.model",
      "v.year",
      "v.type",
      "v.registration",
      "v.seats",
      "v.transmission",
      "v.chauffeured",
      "v.county",
      "v.pickup_address",
      "v.daily_rate_amount",
      "v.hiring_unit",
      "v.hourly_rate_amount",
      "v.trip_rate_amount",
      "v.minimum_hire_days",
      "v.payload_kg",
      "v.quote_required",
      "m.user_id as m_user_id",
      "m.owner_type as m_owner_type",
      "m.company_name as m_company_name",
      "m.trading_name as m_trading_name",
      "m.first_name as m_first_name",
      "m.surname as m_surname",
      "m.payout_method as m_payout_method",
      "m.payout_same as m_payout_same",
      "m.payout_detail as m_payout_detail",
    )
    .first()) as PublicVehicleForBooking | undefined;

  if (!row) {
    throw new ApiError({
      status: 404,
      type: "not_found",
      code: "vehicle_not_found",
      message: "That listing isn't available.",
    });
  }
  return row;
}

function ownerDisplayName(v: PublicVehicleForBooking): string {
  if (v.m_owner_type === "company") {
    return v.m_trading_name || v.m_company_name || "(no name on file)";
  }
  return v.m_first_name || "(no name on file)";
}

/**
 * Hire days are Nairobi calendar days, counted inclusively (owner's call,
 * 2026-09-19): the 19th to the 19th is one day, the 19th to the 20th is
 * two. Delegates to the shared helper so the client's quote and the
 * stored price cannot drift apart.
 */
function daysBetween(pickup: Date, dropoff: Date): number {
  return inclusiveHireDays(pickup, dropoff);
}

/** Hours between two instants, rounded up - a 45-minute job is billed as one hour, not zero. */
function hoursBetween(pickup: Date, dropoff: Date): number {
  return Math.max(1, Math.ceil((dropoff.getTime() - pickup.getTime()) / (60 * 60 * 1000)));
}

/**
 * What a booking is actually priced on, picked off the vehicle's own
 * `hiring_unit` (owner's call, 2026-09-23) - day (unchanged default),
 * hour, or trip. `quantity` feeds straight into `computeBookingPricing`,
 * which has always just multiplied a rate by a quantity regardless of what
 * that quantity counts.
 */
function unitPricingBasis(
  vehicle: PublicVehicleForBooking,
  pickupAt: Date,
  dropoffAt: Date,
): { unit: string; quantity: number; rateAmountCents: number } {
  if (vehicle.hiring_unit === "hour") {
    if (!vehicle.hourly_rate_amount) {
      throw new ApiError({
        status: 422,
        type: "validation_error",
        code: "vehicle_not_bookable",
        message: "This listing has no hourly rate set yet.",
      });
    }
    return { unit: "hour", quantity: hoursBetween(pickupAt, dropoffAt), rateAmountCents: vehicle.hourly_rate_amount };
  }
  if (vehicle.hiring_unit === "trip") {
    if (!vehicle.trip_rate_amount) {
      throw new ApiError({
        status: 422,
        type: "validation_error",
        code: "vehicle_not_bookable",
        message: "This listing has no trip rate set yet.",
      });
    }
    // A trip is a flat fee - the pickup/dropoff window still matters for
    // scheduling and availability, just not for the price.
    return { unit: "trip", quantity: 1, rateAmountCents: vehicle.trip_rate_amount };
  }
  const days = daysBetween(pickupAt, dropoffAt);
  if (days < vehicle.minimum_hire_days) {
    throw new ApiError({
      status: 422,
      type: "validation_error",
      code: "below_minimum_hire",
      message: `This car is hired for a minimum of ${vehicle.minimum_hire_days} ${
        vehicle.minimum_hire_days === 1 ? "day" : "days"
      }.`,
      field: "dropoff_at",
    });
  }
  return { unit: "day", quantity: days, rateAmountCents: vehicle.daily_rate_amount };
}

/**
 * The driver's part of a booking (docs/plans/drivers.md): one of their
 * three rates, on the same quantity rules as a car - inclusive Nairobi days,
 * hours rounded up, or a flat trip. A car + driver booking defaults to the
 * car's own unit so the two legs count the same span.
 */
function driverPricingBasis(
  driver: DriverRow,
  requested: string | undefined,
  pickupAt: Date,
  dropoffAt: Date,
): { unit: string; quantity: number; rateAmountCents: number } {
  const rates: Record<string, number | null> = {
    day: driver.daily_rate_amount,
    hour: driver.hourly_rate_amount,
    trip: driver.trip_rate_amount,
  };
  const unit = requested ?? (["day", "hour", "trip"].find((u) => rates[u]) as string);
  const rate = rates[unit];
  if (!rate) {
    throw new ApiError({
      status: 422,
      type: "validation_error",
      code: "driver_rate_unavailable",
      message: `This driver doesn't offer a ${unit === "day" ? "daily" : unit === "hour" ? "hourly" : "per-trip"} rate.`,
      field: "driver_unit",
    });
  }
  const quantity =
    unit === "hour" ? hoursBetween(pickupAt, dropoffAt) : unit === "trip" ? 1 : daysBetween(pickupAt, dropoffAt);
  return { unit, quantity, rateAmountCents: rate };
}

// ---------------------------------------------------------------------
// Serialization - the same public projection the catalog uses
// ---------------------------------------------------------------------

interface VehicleFacts {
  id: string;
  make: string;
  model: string;
  year: string;
  /** The five-category slug. `category` on the wire, `type` in the DB. */
  category: string;
  registration: string;
  county: string | null;
  seats: number;
  transmission: string;
  chauffeured: boolean;
  owner_display_name: string;
  primary_photo_url: string | null;
}

async function vehicleFactsFor(vehicleIds: string[]): Promise<Map<string, VehicleFacts>> {
  const out = new Map<string, VehicleFacts>();
  if (!vehicleIds.length) return out;

  const [rows, photos] = await Promise.all([
    db("vehicles as v")
      .join("merchants as m", "m.id", "v.merchant_id")
      .whereIn("v.id", vehicleIds)
      .select(
        "v.id",
        "v.make",
        "v.model",
        "v.year",
        "v.type",
        "v.registration",
        "v.county",
        "v.seats",
        "v.transmission",
        "v.chauffeured",
        "m.owner_type as m_owner_type",
        "m.company_name as m_company_name",
        "m.trading_name as m_trading_name",
        "m.first_name as m_first_name",
      ),
    db("documents")
      .whereIn("vehicle_id", vehicleIds)
      .where("kind", "vehicle_photo")
      .orderBy("created_at", "asc")
      .select("id", "vehicle_id"),
  ]);

  const firstPhoto = new Map<string, string>();
  for (const p of photos as { id: string; vehicle_id: string }[]) {
    if (!firstPhoto.has(p.vehicle_id)) firstPhoto.set(p.vehicle_id, p.id);
  }

  for (const r of rows as (PublicVehicleForBooking & { id: string })[]) {
    const photoId = firstPhoto.get(r.id);
    out.set(r.id, {
      id: r.id,
      make: r.make,
      model: r.model,
      year: r.year,
      // `category` on the wire, per the frozen contract - the column is
      // called `type`, and serializing it under that name meant every
      // client reading `vehicle.category` got undefined.
      category: r.type,
      registration: r.registration,
      county: r.county,
      seats: r.seats,
      transmission: r.transmission.toLowerCase(),
      chauffeured: r.chauffeured,
      owner_display_name: ownerDisplayName(r),
      primary_photo_url: photoId ? `/catalog/vehicles/${r.id}/photos/${photoId}` : null,
    });
  }
  return out;
}

interface DriverFacts {
  id: string;
  display_name: string;
  /** Who the driver drives for - the same public owner name a car shows. */
  merchant_name: string;
}

async function driverFactsFor(driverIds: (string | null)[]): Promise<Map<string, DriverFacts>> {
  const ids = [...new Set(driverIds.filter((d): d is string => !!d))];
  if (!ids.length) return new Map();
  const rows = (await db("drivers as d")
    .join("merchants as m", "m.id", "d.merchant_id")
    .whereIn("d.id", ids)
    .select("d.id", "d.full_name", "m.owner_type", "m.company_name", "m.trading_name", "m.first_name")) as Array<
    Pick<DriverRow, "id" | "full_name"> & Pick<MerchantRow, "owner_type" | "company_name" | "trading_name" | "first_name">
  >;
  return new Map(
    rows.map((r) => [
      r.id,
      {
        id: r.id,
        display_name: driverFirstName(r.full_name),
        merchant_name:
          r.owner_type === "company"
            ? r.trading_name || r.company_name || "(no name on file)"
            : r.first_name || "(no name on file)",
      },
    ]),
  );
}

function serializeSummary(b: BookingRow, vehicle: VehicleFacts | undefined, driver: DriverFacts | undefined = undefined) {
  return {
    id: b.id,
    ref: b.ref,
    status: b.status,
    pickup_at: b.pickup_at.toISOString(),
    dropoff_at: b.dropoff_at.toISOString(),
    days: daysBetween(b.pickup_at, b.dropoff_at),
    rate_unit: b.rate_unit,
    rate_quantity: b.rate_quantity,
    gross: kes(b.gross_amount) as Money,
    vehicle: vehicle ?? null,
    // Set when a driver is on the booking; `vehicle` is null on a
    // driver-only booking (the renter's own car, `hire_car_details`).
    driver: driver ?? null,
    driver_amount: b.driver_amount === null ? null : (kes(b.driver_amount) as Money),
    driver_rate_unit: b.driver_rate_unit,
    driver_rate_quantity: b.driver_rate_quantity,
    hire_car_details: b.hire_car_details,
    created_at: b.created_at.toISOString(),
  };
}

/**
 * The renter's own view of a handover in progress or done - never the OTP
 * itself (only its hash exists server-side; the real code only ever went
 * out by email, see bookings/service.ts#createHandover). This is "is there
 * a code on its way / has pickup or return happened", the state Trip
 * detail (C8) renders - not a second copy of the merchant's handover UI.
 */
function serializeHandoverForHirer(h: HandoverRow) {
  return {
    kind: h.kind,
    state: h.state,
    // `driver`: the driver was texted the code and reads it to the renter,
    // who enters it on the trip page (DR4). `hirer`: emailed to the renter.
    code_holder: h.code_holder,
    masked_destination: h.masked_destination,
    otp_expires_at: h.otp_expires_at ? h.otp_expires_at.toISOString() : null,
    completed_at: h.completed_at ? h.completed_at.toISOString() : null,
  };
}

async function handoversForHirer(bookingId: string) {
  const rows = await db<HandoverRow>("handovers")
    .where({ booking_id: bookingId })
    .orderBy("created_at", "desc");
  return rows.map(serializeHandoverForHirer);
}

function serializeDetail(
  b: BookingRow,
  vehicle: VehicleFacts | undefined,
  driver: DriverFacts | undefined,
  handovers: ReturnType<typeof serializeHandoverForHirer>[],
) {
  return {
    ...serializeSummary(b, vehicle, driver),
    // Zero on a customer-created booking - CRAL takes no deposit for now
    // (owner's call, 2026-09-11). Kept in the shape so the field does not
    // appear and disappear if that changes.
    deposit: kes(b.deposit_amount) as Money,
    // CRAL charges the renter no booking fee and takes no deposit, so what
    // they are asked for is exactly the hire. Composed here rather than on
    // the client so the figure on the screen is one the server produced.
    total_due: kes(b.gross_amount + b.deposit_amount) as Money,
    pickup_location: b.pickup_location,
    dropoff_location: b.dropoff_location,
    ...routeAndLoadOf(b),
    quote: quoteOf(b),
    note_from_hirer: b.note_from_hirer,
    response_due_at: b.response_due_at ? b.response_due_at.toISOString() : null,
    decline_reason_code: b.decline_reason_code,
    cancel_reason: b.cancel_reason,
    // Hire safety HS4: how long the dates are held, and why they were released.
    hold: holdOf(b),
    close_reason: b.close_reason,
    handovers,
  };
}

const PAPER_NAME = { national_id: "national ID", driving_licence: "driving licence" } as const;

/** "a car", "a truck", "a machine" or "a driver" - for the request gate's copy. */
function hireNoun(vehicle: PublicVehicleForBooking | null): string {
  if (!vehicle) return "a driver";
  if (vehicle.type === "truck") return "a truck";
  if (vehicle.type === "machinery") return "a machine";
  return "a car";
}

const CLOSED: readonly BookingStatus[] = ["declined", "expired", "cancelled"];

/**
 * Where a closed booking's money is, so the page never says "nothing was
 * charged" over a payment. The worst news first when there are several.
 */
async function moneyBackOf(b: BookingRow): Promise<"none" | "checking" | "on_its_way" | "sent" | "problem"> {
  if (!CLOSED.includes(b.status)) return "none";
  const states = (await db("refunds").where({ booking_id: b.id }).pluck("status")) as string[];
  if (states.includes("failed")) return "problem";
  if (states.includes("pending")) return "on_its_way";
  // A prompt nobody has answered for yet: it may still turn out paid.
  if (await db("payment_requests").where({ booking_id: b.id, status: "pending" }).first("id")) return "checking";
  if (states.length > 0) return "sent";
  // Paid and closed with no refund on record: a person has to look at it.
  return (await db("payment_requests").where({ booking_id: b.id, status: "success" }).first("id")) ? "problem" : "none";
}

/** The exact place, for a paid hire that hasn't been called off (spec: never before payment). */
async function pickupAddressOf(b: BookingRow): Promise<string | null> {
  if (CLOSED.includes(b.status) || !(await isPaidInFull(b))) return null;
  return (await pickupPlace(b))?.address ?? null;
}

async function detailOf(b: BookingRow) {
  const linked = b.linked_booking_id
    ? await db<BookingRow>("bookings").where({ id: b.linked_booking_id }).first("id", "ref", "status", "gross_amount")
    : undefined;
  const waiting = (OPEN_REQUEST_STATUSES as readonly string[]).includes(b.status);
  const [facts, drivers, handovers, documents, clash, canCancel, pickupAddress, moneyBack] = await Promise.all([
    vehicleFactsFor(b.vehicle_id ? [b.vehicle_id] : []),
    driverFactsFor([b.driver_id]),
    handoversForHirer(b.id),
    bookingPapers(b),
    waiting ? findDateClash(db, b) : null,
    canRenterCancel(b),
    pickupAddressOf(b),
    moneyBackOf(b),
  ]);
  return {
    ...serializeDetail(
      b,
      b.vehicle_id ? facts.get(b.vehicle_id) : undefined,
      b.driver_id ? drivers.get(b.driver_id) : undefined,
      handovers,
    ),
    // The other half of a car + another owner's driver request.
    linked_booking: linked
      ? { id: linked.id, ref: linked.ref, status: linked.status, gross: kes(linked.gross_amount) as Money }
      : null,
    // The papers this hire needs and whether Ops has cleared them (H5) -
    // Trip detail shows "being checked" in place of Pay until they are.
    documents,
    // Someone else has these dates; never who.
    dates_held: clash !== null,
    can_cancel: canCancel,
    pickup_address: pickupAddress,
    money_back: moneyBack,
  };
}

// ---------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------

/**
 * A truck request's route and load (PR T2), checked and ready to store -
 * or null for anything that isn't a truck. A truck is hired to move
 * something, so the owner needs to know from where, to where and what
 * before they can say yes; every other listing refuses the fields rather
 * than silently dropping them.
 */
function truckLoadOf(vehicle: PublicVehicleForBooking | null, input: CreateBookingInput) {
  const given =
    input.route_from !== undefined ||
    input.route_from_county !== undefined ||
    input.route_to !== undefined ||
    input.route_to_county !== undefined ||
    input.cargo_description !== undefined ||
    (input.cargo_kg !== undefined && input.cargo_kg !== null);

  if (vehicle?.type !== "truck") {
    if (given) {
      throw new ApiError({
        status: 422,
        type: "validation_error",
        code: "route_not_applicable",
        message: "A route and load only go on a truck request.",
        field: "route_from",
      });
    }
    return null;
  }

  const missing = (
    [
      ["route_from", input.route_from, "Where should the truck collect the load?"],
      ["route_from_county", input.route_from_county, "Which county is the collection in?"],
      ["route_to", input.route_to, "Where is the load going?"],
      ["route_to_county", input.route_to_county, "Which county is the load going to?"],
    ] as const
  ).find(([, value]) => !value);
  if (missing) {
    throw new ApiError({
      status: 422,
      type: "validation_error",
      code: "route_required",
      message: missing[2],
      field: missing[0],
    });
  }
  if (!input.cargo_description) {
    throw new ApiError({
      status: 422,
      type: "validation_error",
      code: "cargo_required",
      message: "Say what the truck will be moving.",
      field: "cargo_description",
    });
  }
  const kg = input.cargo_kg ?? null;
  if (kg !== null && vehicle.payload_kg !== null && kg > vehicle.payload_kg) {
    const t = (n: number) => `${Number((n / 1000).toFixed(1))} t`;
    throw new ApiError({
      status: 422,
      type: "validation_error",
      code: "cargo_over_capacity",
      message: `This truck carries up to ${t(vehicle.payload_kg)}, and your load is ${t(kg)}.`,
      field: "cargo_kg",
    });
  }

  return {
    route_from: input.route_from!,
    route_from_county: input.route_from_county!,
    route_to: input.route_to!,
    route_to_county: input.route_to_county!,
    cargo_description: input.cargo_description,
    cargo_kg: kg,
  };
}

/**
 * Who and when a hire is for, checked: the dates, the listing, the driver
 * and the owner-first driver rule. Moved out of `createBooking` unchanged
 * (Phase 7 C3) so `quoteHire` runs the very same checks, in the same
 * order, and can never price a hire the request would refuse.
 */
async function resolveHire(input: { vehicle_id?: string | undefined; driver_id?: string | undefined; pickup_at: string; dropoff_at: string }) {
  const pickupAt = new Date(input.pickup_at);
  const dropoffAt = new Date(input.dropoff_at);

  // Same-day hires are legitimate - out in the morning, back by six - so
  // the comparison is on Nairobi calendar days, not on the instants. A
  // return *day* before the pickup day is the only ordering error.
  const pickupDay = nairobiDayKey(pickupAt);
  const dropoffDay = nairobiDayKey(dropoffAt);
  if (dropoffDay < pickupDay) {
    throw new ApiError({
      status: 422,
      type: "validation_error",
      code: "invalid_dates",
      message: "The return date can't be before the pickup date.",
      field: "dropoff_at",
    });
  }
  if (!(dropoffAt.getTime() > pickupAt.getTime())) {
    throw new ApiError({
      status: 422,
      type: "validation_error",
      code: "invalid_dates",
      message: "The return time has to be after the pickup time.",
      field: "dropoff_at",
    });
  }
  // Cars are back with their owner by six, so a hire can't start after
  // that either (owner's call, 2026-09-19). The client's date input
  // already carries this as its `min`; re-checked here because a typed-in
  // date bypasses the attribute.
  const earliest = earliestPickupDayKey();
  if (pickupDay < earliest) {
    throw new ApiError({
      status: 422,
      type: "validation_error",
      code: "invalid_dates",
      message:
        pickupDay < nairobiDayKey(new Date())
          ? "Pickup can't be in the past."
          : "It's past six in Nairobi, so the earliest pickup is tomorrow.",
      field: "pickup_at",
    });
  }

  const vehicle = input.vehicle_id ? await requirePublicVehicle(input.vehicle_id) : null;
  const driver = input.driver_id ? await requirePublicDriver(input.driver_id) : null;
  // The car's owner's own drivers come first (owner's call, 2026-10-19).
  // Only when they have none can the renter add another owner's driver -
  // and then the request is split into two linked bookings, one per
  // owner, so every booking still pays out once, to one merchant.
  const otherOwnersDriver = !!(vehicle && driver && driver.merchant_id !== vehicle.merchant_id);
  if (vehicle && driver && vehicle.chauffeured && otherOwnersDriver) {
    throw new ApiError({
      status: 422,
      type: "validation_error",
      code: "driver_not_for_this_car",
      message: "This car already comes with a driver.",
      field: "driver_id",
    });
  }
  if (otherOwnersDriver) {
    const ownerDriver = await basePublicDriverQuery().where("d.merchant_id", vehicle!.merchant_id).first("d.id");
    if (ownerDriver) {
      throw new ApiError({
        status: 422,
        type: "validation_error",
        code: "owner_driver_first",
        message: "This car's owner has their own drivers - pick one of them.",
        field: "driver_id",
      });
    }
  }
  return { pickupAt, dropoffAt, vehicle, driver, otherOwnersDriver };
}

/**
 * The legs a hire is priced on: the car's (by its own unit) and the
 * driver's. Moved out of `createBooking` unchanged (Phase 7 C3) so
 * `quoteHire` prices with the same functions; nothing here is a second
 * copy of a pricing rule.
 */
function priceHireLegs(
  vehicle: PublicVehicleForBooking | null,
  driver: Awaited<ReturnType<typeof requirePublicDriver>> | null,
  driverUnit: string | undefined,
  pickupAt: Date,
  dropoffAt: Date,
) {
  // A per-km / per-tonne truck, or a listing whose owner asked to quote
  // first (PR T3), isn't priced here: the request goes out as a quote
  // request and the owner names the figure once they've seen it. Its money
  // columns stay zero until then.
  const quoted = vehicle ? needsQuote(vehicle) : false;
  const carLeg = vehicle
    ? quoted
      ? { unit: vehicle.hiring_unit, quantity: 1, rateAmountCents: 0 }
      : unitPricingBasis(vehicle, pickupAt, dropoffAt)
    : null;
  // A driver only shares the car's unit when they can be priced on it -
  // nobody has a per-km driver rate, so a quoted truck's driver falls back
  // to their own first rate.
  const sharedUnit = carLeg && ["day", "hour", "trip"].includes(carLeg.unit) ? carLeg.unit : undefined;
  const driverLeg = driver ? driverPricingBasis(driver, driverUnit ?? sharedUnit, pickupAt, dropoffAt) : null;
  return { quoted, carLeg, driverLeg };
}

export async function createBooking(
  userId: string,
  input: CreateBookingInput,
  ctx: RequestContext,
) {
  const { pickupAt, dropoffAt, vehicle, driver, otherOwnersDriver } = await resolveHire(input);
  const carDetails = input.hire_car_details?.trim() || null;
  if (!vehicle && !carDetails) {
    throw new ApiError({
      status: 422,
      type: "validation_error",
      code: "hire_car_details_required",
      message: "Tell the driver what car they'll be driving.",
      field: "hire_car_details",
    });
  }

  const load = truckLoadOf(vehicle, input);

  const { quoted, carLeg, driverLeg } = priceHireLegs(vehicle, driver, input.driver_unit, pickupAt, dropoffAt);

  // What gets booked, one row per owner: normally one; two when the driver
  // is another owner's (see the owner-first rule above).
  interface Part {
    merchantId: string;
    vehicle: PublicVehicleForBooking | null;
    driver: Awaited<ReturnType<typeof requirePublicDriver>> | null;
    carLeg: typeof carLeg;
    driverLeg: typeof driverLeg;
    carDetails: string | null;
  }
  const parts: Part[] = otherOwnersDriver
    ? [
        { merchantId: vehicle!.merchant_id, vehicle, driver: null, carLeg, driverLeg: null, carDetails: null },
        {
          merchantId: driver!.merchant_id,
          vehicle: null,
          driver,
          carLeg: null,
          driverLeg,
          carDetails: `${vehicle!.make} ${vehicle!.model} ${vehicle!.registration}, hired on CRAL from ${ownerDisplayName(vehicle!)}`.slice(0, 200),
        },
      ]
    : [
        {
          merchantId: (vehicle?.merchant_id ?? driver?.merchant_id) as string,
          vehicle,
          driver,
          carLeg,
          // The owner's own driver is part of what they quote for, so they
          // aren't priced separately on a quote request.
          driverLeg: quoted ? null : driverLeg,
          carDetails: vehicle ? null : carDetails,
        },
      ];

  // A sample listing is never bookable, whatever the screen shows
  // (`lib/sample-listings.ts`). Checked before the renter's own papers so
  // nobody is asked to verify a phone for a car they can't have.
  await assertNotSample(parts.map((p) => p.merchantId));

  // A reachable, proven phone before the request goes out (owner's call,
  // 2026-09-19). This is the same "verify where the reason is
  // self-evident" call the merchant side made for the payout number: the
  // owner rings this number, the M-Pesa prompt goes to it, and it is how
  // the renter is told their request was accepted - which is an SMS, and
  // `notification-delivery.ts` will not text an unverified number.
  const account = await db("users").where({ id: userId }).first("phone", "phone_verified");
  if (!account?.phone) {
    throw new ApiError({
      status: 422,
      type: "validation_error",
      code: "phone_required",
      message: "Add the phone number the owner should reach you on.",
      field: "phone",
    });
  }
  if (!account.phone_verified) {
    throw new ApiError({
      status: 422,
      type: "validation_error",
      code: "phone_verification_required",
      message: "Confirm your phone number so the owner can reach you and we can text you their answer.",
      field: "phone",
    });
  }

  // The papers this hire needs must be on file to request (owner's
  // decision 3, 2026-11-26: the ID always, the licence only when the
  // renter drives - `lib/renter-papers.ts`). Ops clearing them is a
  // separate, later gate: a request may go out while they are being read,
  // but payment waits for it (`payments/service.ts#initiatePayment`), so
  // the keys never do.
  const needed = papersNeeded({
    hasVehicle: !!vehicle,
    chauffeured: !!vehicle?.chauffeured,
    hasDriver: !!driver,
  });
  const verification = await getRenterVerification(userId);
  const notUploaded = verification.documents.filter((d) => d.state === "missing" && needed.includes(d.kind));
  if (notUploaded.length > 0) {
    throw new ApiError({
      status: 422,
      type: "validation_error",
      code: "documents_required",
      message: `Add your ${notUploaded.map((d) => PAPER_NAME[d.kind]).join(" and ")} before requesting ${hireNoun(vehicle)}.`,
      field: "documents",
    });
  }

  // Only a confirmed or active hire holds dates. A renter's own pending
  // requests deliberately do not - the design allows requesting two cars
  // for the same dates, since only one of them can ever be confirmed.
  // Same rule for the driver: one driver, one job at a time. Nothing is
  // locked here, since a request holds nothing; accepting is what does.
  const clash = await findDateClash(db, {
    vehicle_id: vehicle?.id ?? null,
    driver_id: driver?.id ?? null,
    pickup_at: pickupAt,
    dropoff_at: dropoffAt,
  });
  if (clash) {
    throw new ApiError({
      status: 409,
      type: "conflict",
      code: clash.kind === "vehicle" ? "dates_unavailable" : "driver_unavailable",
      message:
        clash.kind === "vehicle"
          ? "That car is already booked for those dates."
          : "That driver is already booked for those dates.",
    });
  }

  const hirer = await db("users").where({ id: userId }).first("full_name", "phone");

  const created = await db.transaction(async (trx) => {
    const rows: { booking: BookingRow; notificationId: string }[] = [];
    for (const part of parts) {
      // Every figure is computed here, from the stored rates - one leg per
      // thing hired, summed, the same commission on each.
      const carPricing = part.carLeg ? computeBookingPricing(part.carLeg.rateAmountCents, part.carLeg.quantity) : null;
      const driverPricing = part.driverLeg
        ? computeBookingPricing(part.driverLeg.rateAmountCents, part.driverLeg.quantity)
        : null;
      const sum = (pick: (p: ReturnType<typeof computeBookingPricing>) => Money) =>
        (carPricing ? pick(carPricing).amount : 0) + (driverPricing ? pick(driverPricing).amount : 0);
      const pricing = {
        gross: kes(sum((p) => p.gross)),
        commission: kes(sum((p) => p.commission)),
        merchantNet: kes(sum((p) => p.merchantNet)),
      };
      const unit = part.carLeg?.unit ?? part.driverLeg!.unit;
      const quantity = part.carLeg?.quantity ?? part.driverLeg!.quantity;

      // Snapshot of where the merchant is paid, taken now so a later
      // payout-settings change can't rewrite an existing booking.
      const m = (await trx<MerchantRow>("merchants").where({ id: part.merchantId }).first())!;
      const merchantUser = await trx("users").where({ id: m.user_id }).first("phone");
      const location = part.vehicle?.county ?? vehicle?.county ?? part.driver?.county ?? "To be agreed with the owner";
      // A truck request carries its own route, on both halves of a split
      // request - the driver drives the same load the same way.

      const [inserted] = await trx<BookingRow>("bookings")
        .insert({
          id: generateId("booking"),
          ref: await nextBookingRef(trx),
          merchant_id: part.merchantId,
          vehicle_id: part.vehicle?.id ?? null,
          driver_id: part.driver?.id ?? null,
          driver_amount: driverPricing ? driverPricing.gross.amount : null,
          driver_currency: driverPricing ? driverPricing.gross.currency : null,
          driver_rate_unit: part.driverLeg?.unit ?? null,
          driver_rate_quantity: part.driverLeg?.quantity ?? null,
          hire_car_details: part.carDetails,
          linked_booking_id: rows[0]?.booking.id ?? null,
          hirer_id: userId,
          status: part.vehicle && quoted ? "quote_requested" : "requested",
          pickup_at: pickupAt,
          dropoff_at: dropoffAt,
          rate_unit: unit,
          rate_quantity: quantity,
          // The exact pickup address is withheld until the booking is
          // confirmed; the county is what the renter has seen all along.
          pickup_location: load ? placeLine(load.route_from, load.route_from_county) : location,
          dropoff_location: load ? placeLine(load.route_to, load.route_to_county) : location,
          ...(load ?? {}),
          note_from_hirer: input.note_from_hirer ?? null,
          gross_amount: pricing.gross.amount,
          gross_currency: pricing.gross.currency,
          commission_amount: pricing.commission.amount,
          commission_currency: pricing.commission.currency,
          merchant_net_amount: pricing.merchantNet.amount,
          merchant_net_currency: pricing.merchantNet.currency,
          // CRAL takes no deposit for now (owner's call, 2026-09-11). There
          // is no disbursement rail, so a deposit could be collected and not
          // returned - and a stored figure nobody holds is exactly the kind
          // of fiction the hardcoded `id_verified` badge was removed for.
          //
          // CONSEQUENCE, flagged: the merchant claim flow caps a claim at
          // `deposit_amount`, so on a customer-created booking every claim
          // exceeds the cap and escalates straight to a dispute. That is
          // truthful (there is no deposit to claim against) but it means the
          // claim path is effectively dispute-only until a deposit exists.
          deposit_amount: 0,
          deposit_currency: "KES",
          payout_method: m.payout_method,
          payout_detail: (m.payout_same ? merchantUser?.phone : m.payout_detail) ?? "",
          payout_account_name:
            m.owner_type === "company"
              ? m.trading_name || m.company_name || "(no name on file)"
              : m.first_name || "(no name on file)",
          response_due_at: new Date(Date.now() + RESPONSE_WINDOW_HOURS * 60 * 60 * 1000),
        })
        .returning("*");
      if (!inserted) throw new Error("Failed to create booking");

      const subject = await subjectOf(inserted);
      const notificationId = await notify(trx, {
        merchantId: part.merchantId,
        category: "booking",
        title: part.vehicle && quoted ? "New quote request" : "New booking request",
        body:
          `${hirer?.full_name ?? "A renter"} asked for ${subject.long} from ${pickupAt.toDateString()} to ${dropoffAt.toDateString()}.` +
          (load ? ` ${load.route_from_county} to ${load.route_to_county}: ${load.cargo_description}.` : ""),
        ref: inserted.ref,
        subjectType: "booking",
        subjectId: inserted.id,
      });

      await writeAuditEntry(trx, {
        actorType: "user",
        actorId: userId,
        action: "booking.requested",
        entityType: "booking",
        entityId: inserted.id,
        after: {
          vehicle_id: part.vehicle?.id ?? null,
          driver_id: part.driver?.id ?? null,
          merchant_id: part.merchantId,
          linked_booking_id: inserted.linked_booking_id,
          pickup_at: pickupAt.toISOString(),
          dropoff_at: dropoffAt.toISOString(),
          gross_amount: pricing.gross.amount,
          deposit_amount: 0,
          ...(load ?? {}),
        },
        ip: ctx.ip,
        requestId: ctx.requestId,
      });
      // The Portal bell (2026-12-17): Ops with the bookings queue hears of it too.
      await notifyAdmins(trx, {
        kind: "booking_requested",
        title: `${inserted.ref} ${part.vehicle && quoted ? "quote request" : "booking request"}`,
        body: `${hirer?.full_name ?? "A renter"} asked for ${subject.long}.`,
        href: `/bookings/${inserted.id}`,
      });
      rows.push({ booking: inserted, notificationId });
    }
    // Point the first at the second too, so either side finds its pair.
    if (rows.length === 2) {
      const [first] = await trx<BookingRow>("bookings")
        .where({ id: rows[0]!.booking.id })
        .update({ linked_booking_id: rows[1]!.booking.id })
        .returning("*");
      rows[0]!.booking = first!;
    }
    return rows;
  });

  // After the commit, never inside it: a failed SMS or email must not
  // roll back the booking the renter just made.
  for (const { booking, notificationId } of created) {
    await enqueueNotificationDelivery(booking.merchant_id, [notificationId]);
  }

  return detailOf(created[0]!.booking);
}

// ---------------------------------------------------------------------
// Read
// ---------------------------------------------------------------------

const FILTER_STATUSES: Record<Exclude<ListMyBookingsQuery["filter"], "all">, BookingStatus[]> = {
  upcoming: ["requested", "quote_requested", "quoted", "confirmed"],
  on_hire: ["active"],
  completed: ["completed"],
  cancelled: ["cancelled", "declined", "expired"],
};

/** One priced leg of a hire, as the renter sees it: the gross only. */
export interface HireQuoteLine {
  id: "hire" | "driver";
  unit: string;
  quantity: number;
  rate: Money;
  amount: Money;
  /** Another owner's driver: booked and paid as a second, linked booking. */
  separate: boolean;
}

/**
 * `GET /catalog/vehicles/{id}/quote` (Phase 7 C3): what a hire would cost,
 * before the request. Same checks (`resolveHire`, `assertNotSample`) and
 * the same pricing (`priceHireLegs`, `computeBookingPricing`) as
 * `createBooking`, so the slip a renter reads is the figure the booking is
 * written with. Only gross leaves this function - never commission - and
 * `total` is the sum of what the booking(s) will carry as `total_due`
 * (gross plus a deposit that is zero on every customer booking).
 */
export async function quoteHire(input: {
  vehicle_id: string;
  driver_id?: string | undefined;
  pickup_at: string;
  dropoff_at: string;
}): Promise<{ quoted: boolean; lines: HireQuoteLine[]; total: Money | null }> {
  const { pickupAt, dropoffAt, vehicle, driver, otherOwnersDriver } = await resolveHire(input);
  // Priced before the sample check, in `createBooking`'s order. Date
  // clashes are not checked here: the request itself may still 409
  // `dates_unavailable`.
  const { quoted, carLeg, driverLeg } = priceHireLegs(vehicle, driver, undefined, pickupAt, dropoffAt);
  await assertNotSample([vehicle!.merchant_id, ...(driver ? [driver.merchant_id] : [])]);

  const lines: HireQuoteLine[] = [];
  if (carLeg && !quoted) {
    lines.push({
      id: "hire",
      unit: carLeg.unit,
      quantity: carLeg.quantity,
      rate: kes(carLeg.rateAmountCents),
      amount: computeBookingPricing(carLeg.rateAmountCents, carLeg.quantity).gross,
      separate: false,
    });
  }
  // As `createBooking`: the owner's own driver is part of what they quote
  // for on a quoted listing; another owner's driver is always priced.
  if (driverLeg && (!quoted || otherOwnersDriver)) {
    lines.push({
      id: "driver",
      unit: driverLeg.unit,
      quantity: driverLeg.quantity,
      rate: kes(driverLeg.rateAmountCents),
      amount: computeBookingPricing(driverLeg.rateAmountCents, driverLeg.quantity).gross,
      separate: otherOwnersDriver,
    });
  }
  return {
    quoted,
    lines,
    total: quoted ? null : kes(lines.reduce((sum, l) => sum + l.amount.amount, 0)),
  };
}

/**
 * `GET /catalog/drivers/{id}/quote` (Phase 7 C4): what a driver for the
 * renter's own car would cost, before the request. `quoteHire`'s twin for a
 * booking with no car: `resolveHire` and `priceHireLegs` with the driver
 * alone and the unit the renter picked, then `assertNotSample` - the order
 * `createBooking` runs them in. Gross only, never commission; `total` is
 * the `total_due` the booking is written with (its deposit is zero).
 * Whether the driver is free is not checked here: the request may still be
 * 409 `driver_unavailable`.
 */
export async function quoteDriver(input: {
  driver_id: string;
  unit?: "day" | "hour" | "trip" | undefined;
  pickup_at: string;
  dropoff_at: string;
}): Promise<{ quoted: boolean; lines: HireQuoteLine[]; total: Money | null }> {
  const { pickupAt, dropoffAt, driver } = await resolveHire({
    driver_id: input.driver_id,
    pickup_at: input.pickup_at,
    dropoff_at: input.dropoff_at,
  });
  const { driverLeg } = priceHireLegs(null, driver, input.unit, pickupAt, dropoffAt);
  await assertNotSample([driver!.merchant_id]);

  const amount = computeBookingPricing(driverLeg!.rateAmountCents, driverLeg!.quantity).gross;
  return {
    quoted: false,
    lines: [
      {
        id: "driver",
        unit: driverLeg!.unit,
        quantity: driverLeg!.quantity,
        rate: kes(driverLeg!.rateAmountCents),
        amount,
        separate: false,
      },
    ],
    total: kes(amount.amount),
  };
}

export async function listMyBookings(userId: string, query: ListMyBookingsQuery) {
  const all = await db<BookingRow>("bookings").where({ hirer_id: userId }).select("status");
  const counts: Record<string, number> = {
    all: all.length,
    upcoming: 0,
    on_hire: 0,
    completed: 0,
    cancelled: 0,
  };
  for (const row of all) {
    for (const [key, statuses] of Object.entries(FILTER_STATUSES)) {
      if (statuses.includes(row.status)) counts[key] = (counts[key] ?? 0) + 1;
    }
  }

  const qb = db<BookingRow>("bookings").where({ hirer_id: userId });
  if (query.filter !== "all") qb.whereIn("status", FILTER_STATUSES[query.filter]);

  if (query.cursor) {
    const decoded = decodeCursor(query.cursor);
    if (decoded) {
      qb.where((b) => {
        b.where("created_at", "<", decoded.v).orWhere((inner) => {
          inner.where("created_at", "=", decoded.v).andWhere("id", "<", decoded.id);
        });
      });
    }
  }

  const fetched = await qb
    .orderBy("created_at", "desc")
    .orderBy("id", "desc")
    .limit(query.limit + 1);

  const hasMore = fetched.length > query.limit;
  const rows = hasMore ? fetched.slice(0, query.limit) : fetched;
  const facts = await vehicleFactsFor([...new Set(rows.map((r) => r.vehicle_id).filter((v): v is string => !!v))]);
  const drivers = await driverFactsFor(rows.map((r) => r.driver_id));
  const last = rows[rows.length - 1];

  return {
    data: rows.map((r) =>
      serializeSummary(
        r,
        r.vehicle_id ? facts.get(r.vehicle_id) : undefined,
        r.driver_id ? drivers.get(r.driver_id) : undefined,
      ),
    ),
    next_cursor:
      hasMore && last ? encodeCursor({ v: last.created_at.toISOString(), id: last.id }) : null,
    has_more: hasMore,
    counts,
  };
}

async function requireOwnBooking(userId: string, bookingId: string): Promise<BookingRow> {
  const booking = await db<BookingRow>("bookings")
    .where({ id: bookingId, hirer_id: userId })
    .first();
  if (!booking) {
    throw new ApiError({
      status: 404,
      type: "not_found",
      code: "booking_not_found",
      message: "That booking doesn't exist on your account.",
    });
  }
  return booking;
}

export async function getMyBooking(userId: string, bookingId: string) {
  return detailOf(await requireOwnBooking(userId, bookingId));
}

// ---------------------------------------------------------------------
// Cancel
// ---------------------------------------------------------------------

export async function cancelMyBooking(
  userId: string,
  bookingId: string,
  input: CancelBookingInput,
  ctx: RequestContext,
) {
  const booking = await requireOwnBooking(userId, bookingId);

  // Anything still waiting on an answer - a request, a quote request, or a
  // quote the renter is saying "no thanks" to (PR T3) - is a withdrawal.
  const withdrawable = (OPEN_REQUEST_STATUSES as readonly string[]).includes(booking.status);
  // An accepted hire until its pickup time, and after it when a paid hire
  // can't start through no fault of the renter's (`lib/booking-cancel.ts`).
  if (!(await canRenterCancel(booking))) {
    throw new ApiError({
      status: 409,
      type: "conflict",
      code: "booking_not_cancellable",
      message:
        booking.status === "confirmed"
          ? "The pickup time has passed - contact the owner to sort this out."
          : "This booking can no longer be cancelled.",
    });
  }

  const { row: updated, refundId, closed } = await db.transaction(async (trx) => {
    // Locked and asked again, so a paper cleared at this moment can't let a
    // hire that could start be cancelled late.
    const current = await trx<BookingRow>("bookings").where({ id: booking.id }).forUpdate().first();
    if (!current || current.status !== booking.status || !(await canRenterCancel(current, trx))) {
      throw new ApiError({
        status: 409,
        type: "conflict",
        code: "booking_not_cancellable",
        message: "This booking was just answered - reload to see where it stands.",
      });
    }
    await trx<BookingRow>("bookings")
      .where({ id: booking.id })
      .update({ status: "cancelled", cancel_reason: input.reason ?? null });
    const closed = await onBookingClosed(trx, current, new Date());
    // The owner had set the dates aside for an accepted hire; a request they
    // hadn't answered just leaves their list.
    if (!withdrawable) {
      closed.merchant.push({
        merchantId: booking.merchant_id,
        id: await noticeRenterCancelled(trx, current, input.reason ?? null),
      });
    }

    await writeAuditEntry(trx, {
      actorType: "user",
      actorId: userId,
      action: withdrawable ? "booking.withdrawn" : "booking.cancelled_by_hirer",
      entityType: "booking",
      entityId: booking.id,
      before: { status: booking.status },
      after: { status: "cancelled", reason: input.reason ?? null },
      ip: ctx.ip,
      requestId: ctx.requestId,
    });
    await notifyAdmins(trx, {
      kind: "booking_cancelled",
      title: `${booking.ref} ${withdrawable ? "withdrawn by the renter" : "cancelled by the renter"}`,
      body: input.reason ?? null,
      href: `/bookings/${booking.id}`,
    });

    // A withdrawn request was never paid (`initiatePayment` refuses one
    // that isn't `confirmed`/`active`), so `recordRefund` finds no
    // `success` payment and returns null - only an accepted hire can have
    // one to give back. Full refund always: a renter can cancel only before
    // pickup, or when the hire can't start, and owes nothing either way.
    const refundId = await recordRefund(trx, {
      bookingId: booking.id,
      reason: "hirer_cancelled",
      actorId: userId,
      requestId: ctx.requestId,
      ip: ctx.ip,
    });

    const row = await trx<BookingRow>("bookings").where({ id: booking.id }).first();
    return { row: row as BookingRow, refundId, closed };
  });

  // Post-commit, same rule as every other refund in this codebase - a
  // failed send must not roll back the cancellation itself.
  await enqueueClosedNotices(closed);
  if (refundId) await executeRefund(refundId, booking.ref);

  return detailOf(updated);
}


// ---------------------------------------------------------------------
// Accept a quote (PR T3)
// ---------------------------------------------------------------------

/**
 * The renter takes the owner's quote. The owner already agreed by quoting,
 * so this goes straight to `confirmed` - no second accept - and payment
 * then runs exactly as it does for any confirmed booking. "No thanks" is
 * the ordinary withdraw (`cancelMyBooking`).
 *
 * The update is conditional on the status and expiry that were checked, so
 * an accept racing the expiry sweep or a withdraw can't both win.
 */
export async function acceptQuote(userId: string, bookingId: string, ctx: RequestContext) {
  const booking = await requireOwnBooking(userId, bookingId);
  if (booking.status !== "quoted") {
    throw new ApiError({
      status: 409,
      type: "conflict",
      code: "no_quote_to_accept",
      message:
        booking.status === "quote_requested"
          ? "The owner hasn't sent a price yet."
          : "There's no open quote on this booking any more.",
    });
  }
  if (!booking.quote_expires_at || booking.quote_expires_at.getTime() <= Date.now()) {
    throw new ApiError({
      status: 409,
      type: "conflict",
      code: "quote_expired",
      message: "This quote has lapsed. Send a new request if you still need the truck.",
    });
  }

  const hirer = await db("users").where({ id: userId }).first("full_name");
  const { row, notificationId, renterNotificationId } = await db.transaction(async (trx) => {
    // First accepted holds the dates. Losing leaves the quote open.
    await lockAndAssertDatesFree(trx, booking);
    const [accepted] = await trx<BookingRow>("bookings")
      .where({ id: booking.id, status: "quoted" })
      .where("quote_expires_at", ">", new Date())
      .update({ status: "confirmed", quote_expires_at: null })
      .returning("*");
    if (!accepted) {
      throw new ApiError({
        status: 409,
        type: "conflict",
        code: "no_quote_to_accept",
        message: "This quote just changed - reload to see where it stands.",
      });
    }
    const updated = await startHold(trx, accepted, new Date());
    await trx("booking_events").insert({
      id: generateId("bookingEvent"),
      booking_id: booking.id,
      merchant_id: booking.merchant_id,
      kind: "quote_accepted",
      tone: "blue",
      label: "The hirer accepted your quote",
      body: `${hirer?.full_name ?? "The hirer"} will pay by M-Pesa to lock it in.`,
      actor_type: "hirer",
      actor_name: hirer?.full_name ?? null,
    });
    await writeAuditEntry(trx, {
      actorType: "user",
      actorId: userId,
      action: "booking.quote_accepted",
      entityType: "booking",
      entityId: booking.id,
      before: { status: "quoted" },
      after: { status: "confirmed", gross_amount: booking.gross_amount },
      ip: ctx.ip,
      requestId: ctx.requestId,
    });
    const subject = await subjectOf(updated);
    const notificationId = await notify(trx, {
      merchantId: booking.merchant_id,
      category: "booking",
      title: `${booking.ref} quote accepted`,
      body: `${hirer?.full_name ?? "The hirer"} accepted your price for ${subject.long}. They'll pay to lock it in.`,
      ref: booking.ref,
      subjectType: "booking",
      subjectId: booking.id,
    });
    // They said yes themselves, so only a deadline is news to them.
    const renterNotificationId = updated.hold_step ? await noticeAccepted(trx, updated) : null;
    return { row: updated, notificationId, renterNotificationId };
  });

  // After the commit, never inside it - same rule as createBooking.
  await enqueueNotificationDelivery(row.merchant_id, [notificationId]);
  if (renterNotificationId) await enqueueRenterNotificationDelivery([renterNotificationId]);
  return detailOf(row);
}

// ---------------------------------------------------------------------
// The driver's code (DR4, docs/plans/drivers-that-work.md)
// ---------------------------------------------------------------------

function codeConflict(code: string, message: string): never {
  throw new ApiError({ status: 409, type: "conflict", code, message });
}

/**
 * The renter enters the code their driver read out, and the job starts.
 *
 * Only for a booking with no car of the merchant's (driver only, or the
 * driver half of a linked booking): its code was texted to the driver
 * when it was paid (`jobs/driver-job-sms.ts`), so the driver proves who
 * they are to the renter and the owner's login isn't needed at the
 * roadside. There is no car of the merchant's to check over, so a right
 * code completes the pickup in one step: the handover is `completed` and
 * the booking `active`, in one transaction with its audit row.
 *
 * Same guards as the merchant's code step: five wrong tries spend the
 * code (`otp_attempts_exhausted`), after which the owner can still run
 * the handover from their portal as before. The renter's papers must be
 * cleared, as for any pickup.
 */
export async function enterDriverCode(userId: string, bookingId: string, input: EnterDriverCodeInput, ctx: RequestContext) {
  const booking = await requireOwnBooking(userId, bookingId);
  if (booking.vehicle_id !== null || booking.driver_id === null) {
    codeConflict("driver_code_not_used", "The owner runs this booking's handover - read them the code we emailed you.");
  }
  if (booking.status !== "confirmed") {
    codeConflict(
      "booking_not_confirmed",
      booking.status === "active" ? "This job has already started." : `A ${booking.status} booking can't start.`,
    );
  }

  const handover = await db<HandoverRow>("handovers")
    .where({ booking_id: booking.id, kind: "pickup", code_holder: "driver" })
    .whereIn("state", ["otp_sent", "failed"])
    .orderBy("created_at", "desc")
    .first();
  if (!handover) {
    codeConflict("driver_code_not_sent", "Your driver hasn't been sent a code for this job yet.");
  }
  if (handover.state === "failed" || handover.otp_attempts >= OTP_MAX_ATTEMPTS) {
    codeConflict("otp_attempts_exhausted", "Too many wrong codes. Ask the owner to start the handover from their CRAL account.");
  }
  if (handover.otp_expires_at && handover.otp_expires_at.getTime() < Date.now()) {
    throw new ApiError({
      status: 422,
      type: "validation_error",
      code: "otp_expired",
      message: "This booking's time is over, so its code no longer works.",
    });
  }

  const papers = await bookingPapers(booking);
  if (!papers.cleared) {
    throw new ApiError({
      status: 422,
      type: "validation_error",
      code: "hirer_documents_not_accepted",
      message: "CRAL is still checking your papers for this hire. The job can start once they're cleared.",
      field: "documents",
    });
  }

  if (handover.otp_code_hash !== hashCode(input.code)) {
    const attempts = handover.otp_attempts + 1;
    await db<HandoverRow>("handovers")
      .where({ id: handover.id, state: "otp_sent" })
      .update({ otp_attempts: attempts, state: attempts >= OTP_MAX_ATTEMPTS ? "failed" : "otp_sent" });
    throw new ApiError({
      status: 422,
      type: "validation_error",
      code: "otp_incorrect",
      message:
        attempts >= OTP_MAX_ATTEMPTS
          ? "That code doesn't match, and that was the last try. Ask the owner to start the handover from their CRAL account."
          : "That code doesn't match. Ask your driver to read it again.",
      field: "code",
    });
  }

  const hirer = await db("users").where({ id: userId }).first("full_name");
  const now = new Date();
  const { row, notificationId } = await db.transaction(async (trx) => {
    // Conditional on the status read above, so two taps can't both start it.
    const [started] = await trx<BookingRow>("bookings")
      .where({ id: booking.id, status: "confirmed" })
      .update({ status: "active" })
      .returning("*");
    if (!started) codeConflict("booking_not_confirmed", "This job has already started.");

    await trx<HandoverRow>("handovers")
      .where({ id: handover.id })
      .update({ state: "completed", confirmed_at: now, completed_at: now });
    // Any pickup the owner opened meanwhile is moot now.
    await trx<HandoverRow>("handovers")
      .where({ booking_id: booking.id, kind: "pickup" })
      .whereNot({ id: handover.id })
      .whereNotIn("state", ["completed", "expired", "failed"])
      .update({ state: "expired" });

    await trx("booking_events").insert({
      id: generateId("bookingEvent"),
      booking_id: booking.id,
      merchant_id: booking.merchant_id,
      kind: "vehicle_handed_over",
      tone: "green",
      label: "Job started",
      body: `${hirer?.full_name ?? "The renter"} entered your driver's code.`,
      actor_type: "hirer",
      actor_name: hirer?.full_name ?? null,
    });
    await writeAuditEntry(trx, {
      actorType: "user",
      actorId: userId,
      action: "booking.activated",
      entityType: "booking",
      entityId: booking.id,
      before: { status: "confirmed" },
      after: { status: "active", via: "driver_code" },
      ip: ctx.ip,
      requestId: ctx.requestId,
    });
    // News to the owner: they weren't there and didn't run it.
    const subject = await subjectOf(started);
    const notificationId = await notify(trx, {
      merchantId: booking.merchant_id,
      category: "booking",
      title: `${booking.ref} · job started`,
      body: `${hirer?.full_name ?? "The renter"} entered the code from ${subject.short}. The job is under way.`,
      ref: booking.ref,
      subjectType: "booking",
      subjectId: booking.id,
    });
    return { row: started, notificationId };
  });

  await enqueueNotificationDelivery(row.merchant_id, [notificationId]);
  return detailOf(row);
}
