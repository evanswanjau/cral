import type { IconName } from "@cral/ui/v2";
import type { BookingStatus } from "./bookings-api.js";

/**
 * The booking road's stops and where a booking is on it (Phase 7 C3,
 * spec: "asked, owner said yes, paid, handover, returned"). Pure, so the
 * rules are tested without a DOM.
 */
export const HIRE_ROAD = ["Asked", "Owner said yes", "Paid", "Handover", "Returned"] as const;
export const QUOTE_ROAD = ["Asked", "Price sent", "Paid", "Handover", "Returned"] as const;
export const DRIVER_ROAD = ["Asked", "Owner said yes", "Paid", "Job starts", "Job done"] as const;

export interface RoadSubject {
  status: BookingStatus;
  vehicle: { category: string } | null;
  driver: unknown;
  route?: unknown;
  quote?: unknown;
}

export function roadStops(b: RoadSubject): readonly string[] {
  if (b.quote || b.status === "quote_requested" || b.status === "quoted") return QUOTE_ROAD;
  if (!b.vehicle) return DRIVER_ROAD;
  return HIRE_ROAD;
}

/**
 * The stop a booking is at, or null when it has left the road (declined,
 * expired, cancelled). "Paid" is never ticked on an unpaid hire: an
 * `active` booking with no payment stays at "Owner said yes".
 */
export function roadStop(status: BookingStatus, paid: boolean): number | null {
  switch (status) {
    case "requested":
    case "quote_requested":
      return 0;
    case "quoted":
      return 1;
    case "confirmed":
      return paid ? 2 : 1;
    case "active":
      return paid ? 3 : 1;
    case "completed":
      return 4;
    default:
      return null;
  }
}

export function roadVehicle(b: RoadSubject): IconName {
  if (!b.vehicle) return "driver";
  if (b.route || b.vehicle.category === "truck") return "truck";
  if (b.vehicle.category === "machinery") return "machinery";
  return "car";
}
