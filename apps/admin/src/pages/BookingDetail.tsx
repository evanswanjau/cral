import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Plate, useOnline } from "@cral/ui/v2";
import { fetchBookingDetail } from "../lib/bookings-api.js";
import { BOOKING_STATUS_VIEW, bookingHireRows, bookingMoneyFoot, bookingMoneyRows, bookingPeopleRows } from "../lib/orders-view.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { CaseBack, CaseLoadState, StaleLine, StatusChip } from "../components/console/review/CaseParts.js";
import { FactSection } from "../components/console/review/OrderParts.js";

/**
 * One booking, read only (Ops visibility; cancel, refund and dispute are
 * a later phase).
 *
 * Phase 7 O3a: on v2 in the review cases' idiom, not from a canvas or
 * preview screen. Same call and query key as v1 (`fetchBookingDetail`,
 * `["admin", "bookings", id]`) and the same fields and conditions. Money
 * is the API's own figures with cents (v1 rounded to whole shillings),
 * labelled by status: a declined, expired or cancelled booking shows the
 * commission and owner's share "on record" (the API rewrites them on
 * close), never what the owner nets or that it was paid. Dates in Nairobi. No deposit
 * (the admin API sends none, v1 showed none); the commission in
 * shillings, never a percentage.
 */
export function BookingDetail(): JSX.Element {
  const { id } = useParams<{ id: string }>();
  const online = useOnline();
  const {
    data: b,
    error,
    isError,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ["admin", "bookings", id],
    queryFn: () => fetchBookingDetail(id!),
    enabled: !!id,
  });

  usePageTitle(b ? b.ref : "Booking");

  if (!b) {
    return (
      <CaseLoadState
        heading="Booking"
        backTo="/bookings"
        backLabel="Back to bookings"
        missingTitle="That isn't on file"
        missing="No booking has this link. It may have been mistyped."
        error={error}
        isError={isError}
        online={online}
        onRetry={() => void refetch()}
      />
    );
  }

  return (
    <div className="ops-review">
      <CaseBack to="/bookings" label="Back to bookings" />
      <StaleLine online={online} refreshFailed={isError} fetching={isFetching} onRetry={() => void refetch()} />

      <header className="ops-review__card ops-case-head">
        <div className="ops-case-head__main">
          <div className="ops-case-head__tags">
            <StatusChip view={BOOKING_STATUS_VIEW[b.status]} />
          </div>
          <h1 className="cr-title ops-review__h">{b.vehicle_label}</h1>
          <p className="cr-muted ops-case-head__facts">
            Renter {b.hirer_name}, owner {b.merchant_name}
          </p>
        </div>
        <div className="ops-case-head__side">
          <div className="ops-case-head__ref">
            <span className="cr-overline">Booking ref</span>
            <Plate value={b.ref} kind="Booking" />
          </div>
        </div>
      </header>

      <p className="ops-callout ops-tone--neutral ops-review__gap">
        Read only. Cancellations, refunds and disputes aren't handled from here yet.
      </p>

      <div className="ops-case-cols">
        <div className="ops-case-cols__work">
          <FactSection id="hire" title="The hire" rows={bookingHireRows(b)} />
        </div>
        <div className="ops-case-cols__side">
          <FactSection id="people" title="People" rows={bookingPeopleRows(b)} />
          <FactSection id="money" title="Money" rows={bookingMoneyRows(b)} foot={bookingMoneyFoot(b.status)} />
        </div>
      </div>
    </div>
  );
}
