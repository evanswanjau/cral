import { BookingRoad } from "@cral/ui/v2";
import type { BookingDetail } from "../../lib/bookings-api.js";
import { roadStop, roadStops, roadVehicle } from "../../lib/booking-road.js";
import "./booking.css";

/** `12 Dec`, on the Nairobi calendar. */
function day(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Nairobi" });
}

/**
 * The booking as a road (Phase 7 C3, spec "Booking as a road"): where this
 * booking really is, with its pickup and return days under the last two
 * stops. Nothing for a booking that has left the road (declined, expired,
 * cancelled): its status card says so instead.
 */
export function TripRoad({ booking, paid }: { booking: BookingDetail; paid: boolean }): JSX.Element | null {
  const at = roadStop(booking.status, paid);
  if (at === null) return null;
  return (
    <div className="cral-trip-road">
      <BookingRoad
        label="Booking progress"
        stops={roadStops(booking)}
        current={at}
        vehicle={roadVehicle(booking)}
        notes={{ 3: day(booking.pickup_at), 4: day(booking.dropoff_at) }}
      />
    </div>
  );
}
