import { useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Button, DateField, Select, formatKes } from "@cral/ui/v2";
import type { CatalogVehicleDetail } from "../../lib/catalog-api.js";
import { earliestReturnDay, formatHireDate } from "../../lib/hire-dates.js";
import { HIRING_UNIT_LABEL, unitRate } from "../../lib/hiring-units.js";
import { driversForCar, rateLine } from "../../lib/drivers-api.js";
import { useHireQuote } from "../../lib/hire-quote.js";
import { bookingHref, quoteDates, useBookingParams } from "../../lib/booking-params.js";
import { vehicleNoun } from "../../lib/vehicle-categories.js";
import { HireSlip, canRequest, slipState } from "../booking/HireSlip.js";
import "../booking/booking.css";

/**
 * The booking box on `/cars/:id` and `/machinery/:id` (Phase 7 C3), from
 * the approved preview's Car detail: the rate, Pickup and Return, the
 * driver add-on, and the live price slip - every figure on it the API's
 * own quote (`lib/hire-quote.ts`), never a sum made here. The choice lives
 * in the address, so the phone bar reads the same quote.
 */
export function CarRequestPanel({ car }: { car: CatalogVehicleDetail }): JSX.Element {
  const navigate = useNavigate();
  const { from, to, driverId, minDay, set } = useBookingParams();

  // A self-drive car offers a driver (owner's call, 2026-10-19): the
  // owner's own drivers first, other owners' only when they have none.
  const driversQ = useQuery({
    queryKey: ["catalog", "vehicle-drivers", car.id],
    queryFn: () => driversForCar(car.id),
    retry: false,
    enabled: !car.chauffeured,
  });
  const carDrivers = driversQ.data;
  const drivers = car.chauffeured ? [] : (carDrivers?.data ?? []);
  const driver = drivers.find((d) => d.id === driverId) ?? null;
  // A driver in an old link who isn't offered any more is dropped from the
  // address, so the panel and the phone bar price the same thing.
  // Known once the list loaded or failed (a failed list offers no driver).
  const listed = car.chauffeured || driversQ.isFetched || driversQ.isError;
  useEffect(() => {
    if (driverId && listed && !driver) set({ driver: "" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [driverId, listed, driver]);

  // The minimum is a date rule, checked where the dates are picked (the
  // API refuses it too): only a day listing has one.
  const isDayUnit = car.hiring_unit === "day";
  const guide = car.hiring_unit === "km" || car.hiring_unit === "tonne";
  const minHire = isDayUnit ? car.minimum_hire_days : 1;
  const minReturn = earliestReturnDay(from, minHire) || minDay;
  const asked = quoteDates(car, from, to);
  const belowMinimum = asked.belowMinimum;

  // Held until the driver list says whether `?driver=` is real, so a stale
  // link never flashes a refusal before it is dropped.
  const holdForDrivers = !!driverId && !listed;
  const q = useHireQuote(car, holdForDrivers ? "" : asked.from, holdForDrivers ? "" : asked.to, driver?.id ?? "");
  const slip = slipState({
    enabled: !car.quoted && !!from && !!to && !belowMinimum && !holdForDrivers,
    data: q.data,
    error: q.error,
    isPlaceholderData: q.isPlaceholderData,
    isFetching: q.isFetching,
  });
  const ready = !!from && !!to && !belowMinimum && (car.quoted || canRequest(slip));

  const request = () => {
    if (!ready) return;
    // No sign-in gate here: a signed-out visitor signs up inline on the
    // booking page as part of sending the request.
    navigate(bookingHref(car, from, to, driver?.id ?? ""));
  };

  return (
    <div className="cral-book">
      <div>
        <h2 className="cral-book__h">
          {car.quoted && !guide ? (
            "Price by quote"
          ) : (
            <>
              <span className="cr-money">{formatKes(unitRate(car).amount)}</span>{" "}
              <span className="cr-muted">
                / {HIRING_UNIT_LABEL[car.hiring_unit]}
                {guide ? ", a guide" : ""}
              </span>
            </>
          )}
        </h2>
        {car.minimum_charge && <p className="cral-book__note">From {formatKes(car.minimum_charge.amount)} a job.</p>}
      </div>

      <div className="cral-book__dates">
        <DateField
          label="Pickup"
          value={from}
          min={minDay}
          onChange={(e) => {
            const v = e.target.value;
            // Never a dead end: a return before the new pickup, or inside
            // the minimum, moves on to the earliest return.
            const soonest = earliestReturnDay(v, minHire);
            set({ from: v, to: to && soonest && to < soonest ? soonest : to });
          }}
        />
        <DateField label="Return" value={to} min={minReturn} onChange={(e) => set({ to: e.target.value })} />
      </div>

      {drivers.length > 0 && (
        <Select
          label="Add a driver"
          icon="driver"
          value={driver?.id ?? ""}
          onChange={(e) => set({ driver: e.target.value })}
          hint={carDrivers?.source === "other_owners" ? "From other owners, paid separately." : undefined}
          options={[{ value: "", label: "No driver" }, ...drivers.map((d) => ({ value: d.id, label: `${d.display_name} · ${rateLine(d)}` }))]}
        />
      )}

      {!from || !to ? (
        <p className="cral-book__note">Pick your dates{car.quoted ? " to ask for a price" : " to see the price"}.</p>
      ) : car.quoted ? (
        <p className="cral-book__note">
          {car.owner.display_name} prices each job after seeing your request. Nothing is charged until you accept.
        </p>
      ) : belowMinimum ? (
        <p className="cral-book__note cral-book__note--warn" role="alert">
          This {vehicleNoun(car.category)} is hired for {minHire} days at a time. The earliest return is {formatHireDate(minReturn)}.
        </p>
      ) : (
        <HireSlip
          state={slip}
          onRetry={() => void q.refetch()}
          footnote={
            <>
              Pay by M-Pesa once the owner says yes. <Link to="/legal">Terms</Link>
            </>
          }
        />
      )}

      <Button size="lg" block disabled={!ready} onClick={request}>
        {car.quoted ? "Ask for a price" : "Request to book"}
      </Button>
    </div>
  );
}
