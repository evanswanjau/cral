import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, EmptyState, ErrorState, Icon, OfflineState, Skeleton, SlowBar, formatKes, useOnline } from "@cral/ui/v2";
import { usePageTitle } from "../lib/use-page-title.js";
import { useSlow } from "../lib/use-slow.js";
import { detailState } from "../lib/listing-detail.js";
import { ApiClientError } from "../lib/api.js";
import { acceptQuote, bookingTitle, cancelMyBooking, getMyBooking, ownerName } from "../lib/bookings-api.js";
import { getPaymentState } from "../lib/payments-api.js";
import { cancelCopy, tripPollMs, tripStage } from "../lib/trip-status.js";
import { listingBase, vehicleNoun } from "../lib/vehicle-categories.js";
import { holdView, pickupLine } from "../lib/hold-view.js";
import { PayPanel } from "../components/booking/PayPanel.js";
import { TripRoad } from "../components/booking/TripRoad.js";
import { PapersBeingChecked } from "../components/hire/RenterPapers.js";
import { ClosedNote, HandoverBlock, HoldBlock, QuoteBlock, TripSummary, WaitingBlock, firstName } from "../components/trip/TripBlocks.js";
import { DriverCode } from "../components/trip/DriverCode.js";
import "../components/trip/trip.css";

/**
 * `/bookings/:id` - the home of a booking once it exists, on v2 in Phase 7
 * C6 around C3's road and pay panel. Every stage is derived from server
 * state on each load (`tripStage`), never from React state a reload would
 * lose: a request waits on the owner with a countdown, a quote waits for
 * or shows its price, an accepted booking pays once CRAL has cleared the
 * papers, and a paid one shows its receipt. Polled while someone else has
 * to answer (`tripPollMs`).
 *
 * A handover shows a code's state, never the code (only its hash exists
 * server-side). No deposit line. Not from a canvas file: the preview's
 * PayAndConfirm covers paying only; the rest is v2 tokens.
 */
export function TripDetail(): JSX.Element {
  const { id = "" } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const online = useOnline();
  const [accepting, setAccepting] = useState(false);
  const [acceptError, setAcceptError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  // Focus follows the cancel confirm: its heading when it opens, the button again when it closes.
  const cancelHeading = useRef<HTMLHeadingElement>(null);
  const cancelOpened = useRef(false);
  useEffect(() => {
    if (confirmingCancel) {
      cancelOpened.current = true;
      cancelHeading.current?.focus();
    } else if (cancelOpened.current) {
      cancelOpened.current = false;
      document.getElementById("trip-cancel-open")?.focus();
    }
  }, [confirmingCancel]);

  const bq = useQuery({
    queryKey: ["bookings", id],
    queryFn: () => getMyBooking(id),
    enabled: !!id,
    retry: false,
    refetchInterval: (query) => tripPollMs(query.state.data),
    // An answer that lands while the tab was in the background is on screen the moment they look.
    refetchOnWindowFocus: true,
  });
  // Page level as well as in `PayPanel` (same key, one request): the road
  // and the choice between "pay" and "wait" turn on whether money landed.
  const payment = useQuery({
    queryKey: ["bookings", id, "payment"],
    queryFn: () => getPaymentState(id),
    enabled: !!id,
    retry: false,
  });

  const booking = bq.data;
  usePageTitle(booking ? booking.ref : "Trip");
  const screen = detailState({ hasData: !!booking, isPending: bq.isPending, fetchStatus: bq.fetchStatus, error: bq.error, online });
  const slow = useSlow(screen === "loading");
  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["bookings", id] });
  };

  const back = (
    <Link to="/bookings" className="cral-trip__back">
      <Icon name="chevron-left" size={20} />
      My bookings
    </Link>
  );

  // The deadline passes on screen without a tap: read the booking again then.
  const dueAt = booking?.hold?.due_at ?? null;
  const [, setDuePassed] = useState<string | null>(null);
  useEffect(() => {
    if (!dueAt) return;
    const left = Date.parse(dueAt) - Date.now();
    if (left <= 0) return;
    const t = window.setTimeout(() => {
      setDuePassed(dueAt);
      void queryClient.invalidateQueries({ queryKey: ["bookings", id] });
    }, left + 1000);
    return () => window.clearTimeout(t);
  }, [dueAt, id, queryClient]);
  // Money landing changes the booking too: the hold ends and the address shows.
  const landed = payment.data?.status === "success";
  const wasLanded = useRef<boolean | null>(null);
  const paymentRead = !!payment.data;
  useEffect(() => {
    if (!paymentRead) return;
    if (wasLanded.current === false && landed) void queryClient.invalidateQueries({ queryKey: ["bookings", id], exact: true });
    wasLanded.current = landed;
  }, [landed, paymentRead, id, queryClient]);

  if (screen !== "ready" || !booking) {
    const retry = () => void bq.refetch();
    return (
      <div className="cral-trip" aria-busy={screen === "loading" || undefined}>
        {back}
        {screen === "loading" ? (
          <>
            <h1 className="cr-visually-hidden">Your booking</h1>
            {slow && <SlowBar />}
            <Skeleton w="60%" h={30} style={{ margin: "8px 0 20px" }} />
            <Skeleton h={90} style={{ marginBottom: 16 }} />
            <Skeleton h={220} r={16} />
          </>
        ) : (
          <>
            <h1 className="cr-visually-hidden">Your booking</h1>
            {screen === "offline" ? (
              <OfflineState onRetry={retry} />
            ) : screen === "not-found" ? (
              <EmptyState
                title="That booking isn't here"
                action={
                  <Link to="/bookings" className="cr-btn cr-btn--secondary cr-btn--md">
                    <span className="cr-btn__face">
                      <span className="cr-btn__label">My bookings</span>
                    </span>
                  </Link>
                }
              />
            ) : (
              <ErrorState onRetry={retry} />
            )}
          </>
        )}
      </div>
    );
  }

  // Undefined until the payment state loads: the cancel copy then claims nothing.
  const paidKnown = payment.data ? payment.data.status === "success" : undefined;
  const paid = paidKnown === true;
  const stage = tripStage(booking, paid);
  const owner = ownerName(booking);
  const ownerFirst = firstName(owner, "the owner");
  const here = `/bookings/${booking.id}`;
  const cancel = booking.can_cancel ? cancelCopy(booking.status, paidKnown, formatKes(booking.total_due.amount)) : null;
  const hold = paid && booking.hold ? null : holdView(booking, new Date());
  const released = hold !== null && (booking.status === "expired" || booking.status === "declined");
  const again = !released
    ? null
    : booking.vehicle
      ? `${listingBase(booking.vehicle.category)}/${booking.vehicle.id}`
      : booking.driver
        ? `/drivers/${booking.driver.id}`
        : null;
  // Past the deadline there is nothing to pay, but a prompt already on the
  // phone still gets its answer here.
  const payable = !hold || hold.canPay || payment.data?.status === "pending";
  const collectAt = booking.status === "confirmed" ? pickupLine(booking, paid) : null;
  const halfGone = booking.linked_booking && ["declined", "expired", "cancelled"].includes(booking.linked_booking.status);

  const accept = async () => {
    if (accepting) return;
    setAcceptError(null);
    setAccepting(true);
    try {
      await acceptQuote(booking.id);
      await refresh();
    } catch (e) {
      setAcceptError(e instanceof ApiClientError ? e.message : "Couldn't accept that. Try again.");
    } finally {
      setAccepting(false);
    }
  };

  const doCancel = async () => {
    if (cancelling) return;
    setCancelError(null);
    setCancelling(true);
    try {
      await cancelMyBooking(booking.id);
      await refresh();
      setConfirmingCancel(false);
    } catch (e) {
      setCancelError(e instanceof ApiClientError ? e.message : "Couldn't cancel that. Try again.");
    } finally {
      setCancelling(false);
    }
  };

  const declineText = booking.decline_reason_code ? booking.decline_reason_code.replace(/_/g, " ") : null;

  return (
    <div className="cral-trip">
      {back}
      <div className="cral-trip__head">
        <h1 className="cr-title cral-trip__h">
          {bookingTitle(booking)}
          <span className="cral-trip__ref">{booking.ref}</span>
        </h1>
        <p className="cral-trip__owner">{owner}</p>
      </div>

      {booking.linked_booking && (
        <Link to={`/bookings/${booking.linked_booking.id}`} className="cral-trip__linked">
          {halfGone ? (
            <>
              {booking.vehicle ? "The driver" : "The car"} on {booking.linked_booking.ref} fell through.
              {booking.can_cancel ? " You can keep this booking, or cancel it below. " : " "}
            </>
          ) : (
            <>
              Booked with {booking.linked_booking.ref} ({booking.vehicle ? "your driver" : "the car"}), which is accepted and paid
              on its own.{" "}
            </>
          )}
          <strong>Open it</strong>
        </Link>
      )}

      {/* The booking as a road (C3). */}
      <TripRoad booking={booking} paid={paid} />

      <div className="cral-trip__grid">
        <div className="cral-trip__main">
          {hold && <HoldBlock view={hold} again={again} />}
          {/* While someone else has the dates, the owner can't answer and the clock is stopped. */}
          {stage.now === "wait" && !booking.dates_held && <WaitingBlock owner={ownerFirst} dueAt={booking.response_due_at} />}
          {stage.now === "quote" && !booking.dates_held && <QuoteBlock owner={ownerFirst} booking={booking} accepting={accepting} error={acceptError} onAccept={() => void accept()} />}
          {/* While the owner decides, which papers are still being read (H5). */}
          {stage.papersWhileOpen && <PapersBeingChecked items={booking.documents.items} accepted={false} ownerName={owner} here={here} />}
          {stage.now === "pay" && payable && <PayPanel booking={booking} />}
          {collectAt && <ClosedNote title="Where to pick it up" text={collectAt} />}
          {/* No Pay until CRAL clears the papers: the API refuses `papers_not_cleared` anyway. */}
          {stage.now === "papers" && <PapersBeingChecked items={booking.documents.items} accepted ownerName={owner} here={here} />}
          {stage.driverCode && <DriverCode booking={booking} onChanged={refresh} />}

          <HandoverBlock handovers={booking.handovers} />

          {booking.status === "declined" && !hold && declineText && <ClosedNote title="The owner declined" text={declineText} />}
          {booking.cancel_reason && <ClosedNote title="Cancelled" text={booking.cancel_reason} />}

          {cancel && confirmingCancel ? (
            <section className="cral-trip__card cral-trip__card--warn" aria-labelledby="trip-cancel">
              <h2 id="trip-cancel" ref={cancelHeading} tabIndex={-1} className="cral-trip__card-h">
                {cancel.title}
              </h2>
              <p className="cral-trip__text">{cancel.body}</p>
              {cancelError && (
                <p className="cral-trip__error" role="alert">
                  {cancelError}
                </p>
              )}
              <div className="cral-trip__actions">
                <Button variant="danger" loading={cancelling} disabled={cancelling} onClick={() => void doCancel()}>
                  {cancel.confirm}
                </Button>
                <Button variant="secondary" disabled={cancelling} onClick={() => setConfirmingCancel(false)}>
                  No, keep it
                </Button>
              </div>
            </section>
          ) : (
            <div className="cral-trip__actions">
              {paid && (
                <Link to="/bookings" className="cr-btn cr-btn--secondary cr-btn--md">
                  <span className="cr-btn__face">
                    <span className="cr-btn__label">All my bookings</span>
                  </span>
                </Link>
              )}
              {cancel && (
                <Button id="trip-cancel-open" variant="ghost" onClick={() => setConfirmingCancel(true)}>
                  {cancel.action}
                </Button>
              )}
              {!paid && !cancel && (
                <Link to={booking.vehicle ? listingBase(booking.vehicle.category) : "/drivers"} className="cral-trip__link">
                  {booking.vehicle ? `Find another ${vehicleNoun(booking.vehicle.category)}` : "Find another driver"}
                  <Icon name="arrow-right" size={18} />
                </Link>
              )}
            </div>
          )}
        </div>
        <TripSummary booking={booking} paid={paid} />
      </div>
    </div>
  );
}
