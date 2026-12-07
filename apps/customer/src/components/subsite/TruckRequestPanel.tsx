import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Button, DateField, formatKes } from "@cral/ui/v2";
import type { CatalogVehicleDetail } from "../../lib/catalog-api.js";
import { HIRING_UNIT_LABEL, unitRate } from "../../lib/hiring-units.js";
import { earliestPickupDay, earliestReturnDay, formatHireDate, hireDays } from "../../lib/hire-dates.js";
import { routeFromParams, routeToParams } from "../../lib/truck-route.js";
import { useHireQuote } from "../../lib/hire-quote.js";
import { TruckRouteFields, truckRouteProblem, type TruckRouteDraft } from "../site/TruckRouteFields.js";
import { HireSlip, canRequest, slipState } from "../booking/HireSlip.js";
import "../booking/booking.css";

/**
 * The right-hand panel on `/trucks/:id` (UI2a), extracted from
 * `CarDetail.tsx`'s date panel rather than growing it. The route comes
 * first: from, to and what the load is (`TruckRouteFields`, same
 * validation, `truckRouteProblem`), then the day. Only a per-day truck
 * asks for an UNTIL; a trip, km, tonne or quoted job is one day as far as
 * the request goes, and the owner's price covers the job.
 *
 * The button reads "Ask for a price" on a quoted truck (C4) and "Request
 * this truck" on a flat-priced one. It goes to `/trucks/:id/request` with
 * the dates and the route in the query (lib/truck-route.ts), where
 * Booking.tsx sends the request as before.
 *
 * Phase 7 C3: v2 fields and button, and the live price slip from the
 * API's quote for a priced truck (never a sum made here). The route
 * fields (`TruckRouteFields`) are not yet restyled: flagged in the PR.
 */
export function TruckRequestPanel({ car }: { car: CatalogVehicleDetail }): JSX.Element {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const minDay = earliestPickupDay();
  const isDayUnit = car.hiring_unit === "day";
  const [route, setRoute] = useState<TruckRouteDraft>(() => routeFromParams(params));
  const [day, setDay] = useState(() => {
    const q = params.get("from") ?? "";
    return q && q >= minDay ? q : "";
  });
  const [until, setUntil] = useState(() => {
    const q = params.get("to") ?? "";
    return isDayUnit && q && q >= day ? q : "";
  });
  const [problem, setProblem] = useState<string | null>(null);

  const to = isDayUnit ? until : day;
  const days = hireDays(day, to);
  const belowMinimum = isDayUnit && days > 0 && days < car.minimum_hire_days;
  const minReturn = earliestReturnDay(day, car.minimum_hire_days) || minDay;
  const guide = car.hiring_unit === "km" || car.hiring_unit === "tonne";

  const datesSet = !!day && !!to && !belowMinimum;
  const q = useHireQuote(car, datesSet ? day : "", datesSet ? to : "", "");
  const slip = slipState({
    enabled: !car.quoted && datesSet,
    data: q.data,
    error: q.error,
    isPlaceholderData: q.isPlaceholderData,
    isFetching: q.isFetching,
  });

  const send = () => {
    const p =
      truckRouteProblem(route, car.payload_kg) ??
      (!day ? "Pick the day the truck collects the load." : null) ??
      (isDayUnit && !until ? "Pick the last day you need the truck." : null) ??
      (belowMinimum ? `This truck is hired for ${car.minimum_hire_days} days at a time.` : null) ??
      (!car.quoted && !canRequest(slip) ? (slip.kind === "refused" ? slip.message : "Wait for the price to load.") : null);
    setProblem(p);
    if (p) return;
    const q = routeToParams(route, new URLSearchParams({ from: day, to }));
    navigate(`/trucks/${car.id}/request?${q}`);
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
        {(car.quoted || car.minimum_charge) && (
          <p className="cral-book__note">
            {car.quoted ? `${car.owner.display_name} sees your route and load, then sends a price.` : ""}
            {car.minimum_charge ? ` From ${formatKes(car.minimum_charge.amount)} a job.` : ""}
          </p>
        )}
      </div>

      <TruckRouteFields
        value={route}
        onChange={(r) => {
          setRoute(r);
          setProblem(null);
        }}
        payloadKg={car.payload_kg}
      />

      <div className={isDayUnit ? "cral-book__dates" : undefined}>
        <DateField
          label={isDayUnit ? "From" : "Day"}
          value={day}
          min={minDay}
          onChange={(e) => {
            setDay(e.target.value);
            setProblem(null);
            const soonest = earliestReturnDay(e.target.value, car.minimum_hire_days);
            if (until && soonest && until < soonest) setUntil(soonest);
          }}
        />
        {isDayUnit && (
          <DateField
            label="Until"
            value={until}
            min={minReturn}
            onChange={(e) => {
              setUntil(e.target.value);
              setProblem(null);
            }}
          />
        )}
      </div>

      {belowMinimum && !problem ? (
        <p className="cral-book__note cral-book__note--warn" role="alert">
          This truck is hired for {car.minimum_hire_days} days at a time. The earliest return for this day is{" "}
          {formatHireDate(minReturn)}.
        </p>
      ) : (
        !car.quoted && (
          <HireSlip
            state={slip}
            onRetry={() => void q.refetch()}
            footnote={
              <>
                Pay by M-Pesa once the owner says yes. <Link to="/legal">Terms</Link>
              </>
            }
          />
        )
      )}
      {problem && (
        <p className="cral-book__note cral-book__note--warn" role="alert">
          {problem}
        </p>
      )}

      <Button size="lg" block onClick={send}>
        {car.quoted ? "Ask for a price" : "Request this truck"}
      </Button>
      {car.quoted && <p className="cr-muted cral-pay__small">Free to send. Nothing is charged until you accept a price.</p>}
    </div>
  );
}
