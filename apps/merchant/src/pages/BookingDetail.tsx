import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { Button, EmptyState, ErrorState, Icon, OfflineState, Plate, Skeleton, SlowBar, StatusBadge, formatKes, useOnline } from "@cral/ui/v2";
import { handoverParam } from "../lib/today.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { useSlow } from "../lib/use-slow.js";
import { ApiClientError } from "../lib/api.js";
import { SUPPORT_EMAIL } from "../lib/support.js";
import { formatPayload } from "../lib/vehicle-categories.js";
import { useBookingDetail, useHirerHistory } from "../lib/bookings-api.js";
import { answerBy, bookingStatus, dayTime, daysWord, hireDays, holdLine, nextAction, papersLine, payoutMethodLabel, ratingWords } from "../lib/booking-view.js";
import { PayCard } from "../components/bookings/PayCard.js";
import { AcceptSheet, CancelSheet, DeclineSheet, HandoverSheet, HirerHistorySheet, QuoteSheet, RateSheet } from "../components/bookings/BookingSheets.js";
import "../components/bookings/bookings.css";

type SheetKind = "accept" | "quote" | "decline" | "cancel" | "handover" | "rate" | "hirer-history" | null;

/**
 * `/bookings/:id` on v2 (Phase 7 M2). One primary action per status, the
 * secondary ones beside it, then the trip, the hirer, what it pays (in
 * shillings, never a percentage, never a deposit) and the history. The
 * actions open v2 sheets with the same calls as before. Not from a canvas
 * file: v2 tokens.
 */
export function BookingDetail(): JSX.Element {
  const { bookingId } = useParams<{ bookingId: string }>();
  const navigate = useNavigate();
  const online = useOnline();
  const q = useBookingDetail(bookingId);
  const b = q.data;
  const { data: hirerHistory } = useHirerHistory(bookingId);
  usePageTitle(b ? `Booking ${b.ref}` : "Booking");
  const [sheet, setSheet] = useState<SheetKind>(null);
  const [handoverKind, setHandoverKind] = useState<"pickup" | "return">("pickup");
  const loading = q.isPending && q.fetchStatus === "fetching";
  const slow = useSlow(loading);

  // Today's "Enter pickup code" / "Mark returned" land here with
  // ?handover=pickup|return (M1). Open the same handover once, after a
  // fresh read and only when the status allows it (opening it sends the
  // hirer a code), then drop the param so a reload or Back can't resend.
  const { search } = useLocation();
  const deepLinked = useRef<string | null>(null);
  useEffect(() => {
    if (!b || q.isFetching || deepLinked.current === b.id || !new URLSearchParams(search).has("handover")) return;
    deepLinked.current = b.id;
    const kind = handoverParam(search, b.status);
    // An unpaid hire can't start yet: no code goes out for it.
    if (kind && nextAction(b, new Date())?.kind === kind) {
      setHandoverKind(kind);
      setSheet("handover");
    }
    navigate({ search: "" }, { replace: true });
  }, [b, q.isFetching, search, navigate]);

  const back = (
    <Link to="/bookings" className="m-bk__back">
      <Icon name="chevron-left" size={18} /> All bookings
    </Link>
  );

  if (!b) {
    let state: JSX.Element;
    if (q.isPending && q.fetchStatus !== "paused" && online) {
      state = (
        <div className="m-bk" aria-busy="true">
          {slow && <SlowBar />}
          <Skeleton h={28} w={160} />
          <Skeleton h={40} w={260} />
          <Skeleton h={180} r={16} />
          <Skeleton h={140} r={16} />
        </div>
      );
    } else if (q.error instanceof ApiClientError && q.error.status === 404) {
      state = <EmptyState title="Booking not found">It may belong to another account, or the link is wrong.</EmptyState>;
    } else if (online && !q.isPending) {
      state = <ErrorState onRetry={() => void q.refetch()} />;
    } else {
      state = <OfflineState onRetry={() => void q.refetch()} />;
    }
    return (
      <div className="m-bk">
        {back}
        {state}
      </div>
    );
  }

  const s = bookingStatus(b.status);
  const now = new Date();
  const primary = nextAction(b, now);
  const held = holdLine(b, now);
  const hasVehicle = !!b.vehicle_registration;
  const papers = papersLine(hirerHistory, b.status, hasVehicle);
  const rating = ratingWords(b.hirer_rating);
  const supportHref = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(`Booking ${b.ref}`)}`;

  function open(kind: Exclude<SheetKind, null | "handover">) {
    setSheet(kind);
  }
  function runPrimary() {
    if (!primary) return;
    if (primary.kind === "pickup" || primary.kind === "return") {
      setHandoverKind(primary.kind);
      setSheet("handover");
      return;
    }
    open(primary.kind);
  }

  return (
    <div className="m-bk m-bk--detail">
      {back}
      {!online && (
        <p className="m-bk__offline" role="status">
          You're offline. This is what we last saw.
        </p>
      )}

      <header className="m-bk__card" style={{ display: "grid", gap: 10 }}>
        <div className="m-bk__tags">
          <Plate value={b.ref} kind="Booking" />
          <StatusBadge tone={s.tone} label={s.label} />
          {(b.status === "requested" || b.status === "quote_requested") && !b.dates_held && b.response_due_at && <StatusBadge tone="pending" label={answerBy(b.response_due_at, now)} />}
        </div>
        <h1 className="cr-title m-bk__h">{b.hirer_name}</h1>
        <p className="m-bk__muted">
          {b.subject_label}, {daysWord(hireDays(b.pickup_at, b.dropoff_at))}
        </p>
        {held && (
          <p className="m-bk__muted" role="status">
            {held}
          </p>
        )}
        {b.status === "quoted" && b.quote && (
          <p className="m-bk__muted">
            You quoted <span className="cr-money">{formatKes(b.quote.amount.amount)}</span>
            {b.quote.expires_at ? `. The hirer has until ${dayTime(b.quote.expires_at)} to accept` : ""}. You keep <span className="cr-money">{formatKes(b.merchant_net.amount)}</span>.
          </p>
        )}
        <div className="m-bk__actions">
          {primary && (
            <Button icon={primary.kind === "pickup" || primary.kind === "return" ? "key" : undefined} onClick={runPrimary}>
              {primary.label}
            </Button>
          )}
          {(b.status === "requested" || b.status === "quote_requested") && (
            <Button variant="secondary" onClick={() => open("decline")}>
              Turn it down
            </Button>
          )}
          {(b.status === "confirmed" || b.status === "active") && (
            <Button variant="secondary" onClick={() => open("cancel")}>
              Cancel booking
            </Button>
          )}
          {(b.status === "active" || b.status === "completed") && (
            <a href={supportHref} className="cr-btn cr-btn--ghost cr-btn--md">
              <span className="cr-btn__face">
                <span className="cr-btn__label">Contact support</span>
              </span>
            </a>
          )}
        </div>
      </header>

      <div className="m-bk__grid">
        <div className="m-bk__col">
          <section className="m-bk__card" aria-labelledby="bk-trip">
            <h2 id="bk-trip" className="m-bk__card-h">
              {hasVehicle ? "The hire" : "The job"}
            </h2>
            <dl className="m-bk__kv">
              <div>
                <dt>Pickup</dt>
                <dd>
                  {dayTime(b.pickup_at)} - {b.pickup_location}
                </dd>
              </div>
              <div>
                <dt>Drop-off</dt>
                <dd>
                  {dayTime(b.dropoff_at)} - {b.dropoff_location}
                </dd>
              </div>
              {b.route && (
                <div>
                  <dt>Route</dt>
                  <dd>
                    {b.route.from}, {b.route.from_county} to {b.route.to}, {b.route.to_county}
                  </dd>
                </div>
              )}
              {b.cargo && (
                <div>
                  <dt>The load</dt>
                  <dd>{b.cargo.kg ? `${b.cargo.description} - about ${formatPayload(b.cargo.kg)}` : b.cargo.description}</dd>
                </div>
              )}
              {b.note_from_hirer && (
                <div>
                  <dt>Note from the hirer</dt>
                  <dd>{b.note_from_hirer}</dd>
                </div>
              )}
            </dl>
          </section>

          <section className="m-bk__card" aria-labelledby="bk-hirer">
            <h2 id="bk-hirer" className="m-bk__card-h">
              The hirer
            </h2>
            <dl className="m-bk__kv">
              <div>
                <dt>{b.hirer_is_corporate ? "Company account" : "Individual"}</dt>
                <dd>
                  {b.hirer_name}
                  {rating ? ` - ${rating}` : ""}
                </dd>
              </div>
              {hirerHistory && (
                <div>
                  <dt>On CRAL</dt>
                  <dd>
                    Since {new Date(hirerHistory.member_since).toLocaleDateString("en-GB", { month: "short", year: "numeric" })} - {hirerHistory.completed_count} completed
                  </dd>
                </div>
              )}
            </dl>
            {papers && <p className="m-bk__muted" style={{ marginTop: 10 }}>{papers}</p>}
            <p className="m-bk__muted" style={{ marginTop: 10 }}>
              There is no chat on CRAL, and hirer phone numbers stay private. To reach this hirer, call CRAL and we pass the message on.
            </p>
            <div style={{ marginTop: 10 }}>
              <Button variant="secondary" size="sm" onClick={() => open("hirer-history")}>
                Full history
              </Button>
            </div>
          </section>

          {b.driver && (
            <section className="m-bk__card" aria-labelledby="bk-driver">
              <h2 id="bk-driver" className="m-bk__card-h">
                Driver
              </h2>
              <p style={{ fontWeight: 600 }}>{b.driver.full_name}</p>
              <p className="m-bk__muted">
                {hasVehicle
                  ? "Drives your car for the whole hire."
                  : b.has_linked_booking
                    ? `Driving a car the hirer booked from another owner on CRAL${b.hire_car_details ? `: ${b.hire_car_details}` : "."}`
                    : `Driving the hirer's own car${b.hire_car_details ? `: ${b.hire_car_details}` : "."}`}
              </p>
            </section>
          )}

          {hasVehicle && (
            <section className="m-bk__card" aria-labelledby="bk-vehicle">
              <h2 id="bk-vehicle" className="m-bk__card-h">
                Vehicle
              </h2>
              <p style={{ fontWeight: 600 }}>
                {b.vehicle_make} {b.vehicle_model} - {b.vehicle_registration}
              </p>
              <p className="m-bk__muted">
                {[b.vehicle_type, b.vehicle_year, b.vehicle_chauffeured ? "With driver" : "Self-drive", b.vehicle_pickup_address].filter(Boolean).join(" - ")}
              </p>
              <p className="m-bk__muted" style={{ marginTop: 8 }}>
                {b.has_linked_booking
                  ? "The hirer booked a driver from another owner on CRAL to drive this car. Hand the car to that driver."
                  : b.vehicle_chauffeured
                    ? "Driver included - you or your named driver must be free for the whole hire."
                    : "Self-drive. The hirer drives."}
              </p>
            </section>
          )}
        </div>

        <div className="m-bk__col">
          <PayCard b={b} />

          <section className="m-bk__card" aria-labelledby="bk-payout">
            <h2 id="bk-payout" className="m-bk__card-h">
              Paid to
            </h2>
            <p style={{ fontWeight: 600 }}>
              {payoutMethodLabel(b.payout_method)} - {b.payout_detail}
            </p>
            <p className="m-bk__muted">{b.payout_account_name}</p>
          </section>

          <section className="m-bk__card" aria-labelledby="bk-history">
            <h2 id="bk-history" className="m-bk__card-h">
              History
            </h2>
            <ol className="m-bk__events">
              {b.events.map((e, i) => (
                <li key={i}>
                  <span className="m-bk__event-label">{e.label}</span>
                  {e.body && <span className="m-bk__muted">{e.body}</span>}
                  <span className="m-bk__event-when">{dayTime(e.occurred_at)}</span>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>

      {sheet === "accept" && <AcceptSheet b={b} onClose={() => setSheet(null)} />}
      {sheet === "quote" && <QuoteSheet b={b} onClose={() => setSheet(null)} />}
      {sheet === "decline" && <DeclineSheet b={b} onClose={() => setSheet(null)} />}
      {sheet === "cancel" && <CancelSheet b={b} onClose={() => setSheet(null)} />}
      {sheet === "handover" && <HandoverSheet b={b} kind={handoverKind} onClose={() => setSheet(null)} />}
      {sheet === "rate" && <RateSheet b={b} onClose={() => setSheet(null)} />}
      {sheet === "hirer-history" && bookingId && <HirerHistorySheet bookingId={bookingId} onClose={() => setSheet(null)} />}
    </div>
  );
}
