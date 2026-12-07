import { ownerName, type BookingDetail } from "./bookings-api.js";
import { vehicleNoun } from "./vehicle-categories.js";

/**
 * What to do next, under the plate once a booking is paid (Phase 7 C3;
 * moved out of `PayPanel` in C4 so a driver booking's words are tested).
 * Nothing while the owner hasn't said yes. A car: match the plate, the
 * pickup code comes by email. A driver alone: who is coming, and the
 * 4-digit code they read out (DR4).
 */
export function payTips(booking: Pick<BookingDetail, "status" | "vehicle" | "driver">): string[] {
  if (booking.status === "requested") return [];
  const v = booking.vehicle;
  if (v) return [`Match the plate on the ${vehicleNoun(v.category)} to ${v.registration}.`, "Your pickup code comes by email."];
  return [
    `Your driver is ${booking.driver?.display_name ?? "named on this booking"}, from ${ownerName(booking)}.`,
    "Your driver reads you a 4-digit code. Enter it on this page to start.",
  ];
}
