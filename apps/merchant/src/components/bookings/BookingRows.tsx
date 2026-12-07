import { Link } from "react-router-dom";
import { StatusBadge, formatKes } from "@cral/ui/v2";
import type { BookingSummary } from "../../lib/bookings-api.js";
import { bookingStatus, dateSpan, rowSubject } from "../../lib/booking-view.js";
import "./bookings.css";

/**
 * The merchant's booking rows (Phase 7 M2), props only so they render in a
 * node test. Each row is a link. Money is the API's net "You keep" in
 * shillings; a quote request has no price yet, so it says so instead of a
 * zero. Not from a canvas file: v2 tokens.
 */
export function BookingRows({ rows }: { rows: BookingSummary[] }): JSX.Element {
  return (
    <ul className="m-bk__rows">
      {rows.map((b) => {
        const s = bookingStatus(b.status);
        return (
          <li key={b.id}>
            <Link to={`/bookings/${b.id}`} className="m-bk__row">
              <span className="m-bk__row-who">{b.hirer_name}</span>
              <span className="m-bk__row-money">
                {b.status === "quote_requested" ? (
                  <>
                    Price it<small>you set the price</small>
                  </>
                ) : (
                  <>
                    <span className="cr-money">{formatKes(b.merchant_net.amount)}</span>
                    <small>you keep</small>
                  </>
                )}
              </span>
              <span className="m-bk__row-what">{rowSubject(b)}</span>
              <span className="m-bk__row-meta">
                <span>{dateSpan(b.pickup_at, b.dropoff_at)}</span>
                <span>{b.ref}</span>
                {b.hirer_is_corporate && <span>Company</span>}
              </span>
              <span className="m-bk__row-status">
                <StatusBadge tone={s.tone} label={s.label} />
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
