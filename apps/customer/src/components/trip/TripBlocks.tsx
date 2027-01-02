import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Button, Icon, StatusBadge, formatKes } from "@cral/ui/v2";
import { bookingTitle, ownerName, type BookingDetail, type HandoverStatus } from "../../lib/bookings-api.js";
import { photoSrc } from "../../lib/catalog-api.js";
import { pickupLine, type HoldView } from "../../lib/hold-view.js";
import { handoverLine, tripStatus } from "../../lib/trip-status.js";
import { VEHICLE_CATEGORY_LABEL, crewNote, formatPayload, isCarCategory } from "../../lib/vehicle-categories.js";
import "./trip.css";

/**
 * The trip page's cards (Phase 7 C6), props only so their words are
 * tested as markup. Not from a canvas file: v2 tokens in the C3 pay
 * panel's shape. Every stage is the server's; a handover shows where a
 * code stands, never the code.
 */

const NAIROBI = "Africa/Nairobi";

export const firstName = (name: string, fallback: string): string => name.split(" ")[0] || fallback;

/** A live hh:mm:ss to a deadline. */
export function Countdown({ dueAt, label }: { dueAt: string; label: string }): JSX.Element {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, new Date(dueAt).getTime() - now);
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    <div className="cral-trip__count">
      <span className="cral-trip__count-label">{label}</span>
      <span className="cral-trip__count-value">
        {pad(Math.floor(left / 3_600_000))}:{pad(Math.floor((left % 3_600_000) / 60_000))}:{pad(Math.floor((left % 60_000) / 1000))}
      </span>
    </div>
  );
}

/** Where the dates stand: held for the hirer, behind someone else, or released (HS4). */
export function HoldBlock({ view, again }: { view: HoldView; again: string | null }): JSX.Element {
  return (
    <section className="cral-trip__card" aria-labelledby="trip-hold">
      <h2 id="trip-hold" className="cral-trip__card-h">
        {view.title}
      </h2>
      <p className="cral-trip__text">{view.body}</p>
      {again && (
        <Link to={again} className="cral-trip__link">
          Request again
          <Icon name="arrow-right" size={18} />
        </Link>
      )}
    </section>
  );
}

/** Waiting on the owner: nothing is charged until they accept. */
export function WaitingBlock({ owner, dueAt }: { owner: string; dueAt: string | null }): JSX.Element {
  return (
    <section className="cral-trip__card" aria-labelledby="trip-now">
      <div>
        <StatusBadge tone="pending" label={`Waiting for ${owner}`} />
      </div>
      <h2 id="trip-now" className="cral-trip__card-h">
        Request sent
      </h2>
      <p className="cral-trip__text">
        This page moves on when {owner} answers, and we'll text and email you. Nothing is charged until they accept.
      </p>
      {dueAt && <Countdown dueAt={dueAt} label="Request lapses in" />}
    </section>
  );
}

/**
 * A truck quote (PR T3): waiting for the owner's price, or the price in,
 * held until it lapses. Accepting confirms the booking; paying is next.
 */
export function QuoteBlock({
  owner,
  booking,
  accepting,
  error,
  onAccept,
}: {
  owner: string;
  booking: Pick<BookingDetail, "status" | "quote" | "response_due_at">;
  accepting: boolean;
  error: string | null;
  onAccept: () => void;
}): JSX.Element {
  if (booking.status === "quote_requested" || !booking.quote) {
    return (
      <section className="cral-trip__card" aria-labelledby="trip-now">
        <div>
          <StatusBadge tone="pending" label={`Waiting for ${owner}'s price`} />
        </div>
        <h2 id="trip-now" className="cral-trip__card-h">
          {owner} is pricing it
        </h2>
        <p className="cral-trip__text">
          They see your route and load, and send one price. We'll text and email you. Nothing is charged unless you accept it.
        </p>
        {booking.response_due_at && <Countdown dueAt={booking.response_due_at} label="Request lapses in" />}
      </section>
    );
  }
  return (
    <section className="cral-trip__card" aria-labelledby="trip-now">
      <div>
        <StatusBadge tone="review" label={`${owner}'s price`} />
      </div>
      <h2 id="trip-now" className="cr-visually-hidden">
        {owner}'s price
      </h2>
      <p className="cral-trip__amount">{formatKes(booking.quote.amount.amount)}</p>
      {booking.quote.note && <p className="cral-trip__text">"{booking.quote.note}"</p>}
      <p className="cral-trip__text">Accept it to book, then pay by M-Pesa.</p>
      {booking.quote.expires_at && <Countdown dueAt={booking.quote.expires_at} label="Price held for" />}
      {error && (
        <p className="cral-trip__error" role="alert">
          {error}
        </p>
      )}
      <Button size="lg" block loading={accepting} disabled={accepting} onClick={onAccept}>
        Accept and pay
      </Button>
    </section>
  );
}

/** Where the pickup and return codes stand: the latest of each kind, never the code. */
export function HandoverBlock({ handovers }: { handovers: HandoverStatus[] }): JSX.Element | null {
  if (handovers.length === 0) return null;
  // Newest first from the API: the first of each kind is the live one.
  const latest = new Map<HandoverStatus["kind"], HandoverStatus>();
  for (const h of handovers) if (!latest.has(h.kind)) latest.set(h.kind, h);
  return (
    <section className="cral-trip__card" aria-labelledby="trip-handover">
      <h2 id="trip-handover" className="cral-trip__card-h">
        Handover
      </h2>
      <dl className="cral-trip__handover">
        {(["pickup", "return"] as const).map((kind) => {
          const h = latest.get(kind);
          if (!h) return null;
          return (
            <div key={kind}>
              <dt>{kind === "pickup" ? "Pickup code" : "Return code"}</dt>
              <dd>{handoverLine(h)}</dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}

/** Declined or cancelled: the reason, said plainly. */
export function ClosedNote({ title, text }: { title: string; text: string }): JSX.Element {
  return (
    <section className="cral-trip__card" aria-label={title}>
      <h2 className="cral-trip__card-h">{title}</h2>
      <p className="cral-trip__text">{text}</p>
    </section>
  );
}

const dayLabel = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: NAIROBI, day: "numeric", month: "short", year: "numeric" });

function Row({ label, value, total }: { label: string; value: string; total?: boolean }): JSX.Element {
  return (
    <div className={total ? "cral-trip__total" : undefined}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

/** The car or driver, and the booking's facts and total, beside the steps. */
export function TripSummary({ booking, paid = false }: { booking: BookingDetail; paid?: boolean }): JSX.Element {
  const title = bookingTitle(booking);
  const s = tripStatus(booking.status);
  const v = booking.vehicle;
  return (
    <aside className="cral-trip__aside" aria-label="Booking details">
      <div className="cral-trip__photo">
        {v?.primary_photo_url ? (
          <img src={photoSrc(v.primary_photo_url)} alt={`${v.make} ${v.model}`} loading="lazy" decoding="async" />
        ) : (
          <Icon name={v ? "car" : "driver"} size={32} />
        )}
      </div>
      <div>
        <p className="cral-trip__name">{title}</p>
        {v ? (
          <>
            <p className="cral-trip__sub">
              <span className="cral-trip__plate">{v.registration}</span> · {v.county ?? "Location on request"}
            </p>
            <p className="cral-trip__sub">
              {[
                VEHICLE_CATEGORY_LABEL[v.category] ?? v.category,
                // Seats and gearbox describe a car only; a machine comes "With operator" (PR H6).
                ...(isCarCategory(v.category) ? [`${v.seats} seats`, v.transmission === "manual" ? "Manual" : "Auto"] : []),
                crewNote({ category: v.category, chauffeured: Boolean(booking.driver) || v.chauffeured }),
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </>
        ) : (
          <p className="cral-trip__sub">
            Driving your car{booking.hire_car_details ? `: ${booking.hire_car_details}` : ""} · drives for {ownerName(booking)}
          </p>
        )}
      </div>
      <dl className="cral-trip__rows">
        <div>
          <dt>Status</dt>
          <dd>
            <StatusBadge tone={s.tone} label={s.label} />
          </dd>
        </div>
        <Row label="Pickup" value={dayLabel(booking.pickup_at)} />
        <Row label="Return" value={dayLabel(booking.dropoff_at)} />
        {booking.route ? (
          <>
            <Row label="From" value={`${booking.route.from}, ${booking.route.from_county}`} />
            <Row label="To" value={`${booking.route.to}, ${booking.route.to_county}`} />
          </>
        ) : (
          <Row label="Where" value={pickupLine(booking, paid) ?? booking.pickup_location} />
        )}
        {booking.cargo && (
          <Row label="Load" value={booking.cargo.kg ? `${booking.cargo.description} · ${formatPayload(booking.cargo.kg)}` : booking.cargo.description} />
        )}
        {booking.note_from_hirer && <Row label="Your note" value={booking.note_from_hirer} />}
        {booking.driver_amount && <Row label="Driver" value={formatKes(booking.driver_amount.amount)} />}
        <Row total label="Total" value={booking.status === "quote_requested" ? "Price on its way" : formatKes(booking.total_due.amount)} />
      </dl>
    </aside>
  );
}
