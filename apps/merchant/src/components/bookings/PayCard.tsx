import { formatKes } from "@cral/ui/v2";
import type { BookingDetail } from "../../lib/bookings-api.js";
import { payLines } from "../../lib/booking-view.js";

/**
 * What a booking pays the merchant, in the API's shilling amounts (Phase 7
 * M2). The commission is an amount, never a percentage; there is no
 * deposit line (the merchant API sends none). A quote request has no
 * price yet. Props only, markup-tested.
 */
export function PayCard({ b }: { b: Pick<BookingDetail, "status" | "gross" | "commission" | "cancellation_fee" | "refund" | "merchant_net"> }): JSX.Element {
  const pay = payLines(b);
  return (
    <section className="m-bk__card" aria-labelledby="bk-pay">
      <h2 id="bk-pay" className="m-bk__card-h">
        What this booking pays
      </h2>
      {!pay ? (
        <p className="m-bk__muted">Nothing is priced yet. Send a price and you see what you keep before it goes.</p>
      ) : (
        <dl className="m-bk__pay">
          {pay.lines.map((l) => (
            <div key={l.id}>
              <dt>{l.label}</dt>
              <dd className="cr-money">
                {l.minus ? "- " : ""}
                {formatKes(l.cents)}
              </dd>
            </div>
          ))}
          <div className="m-bk__pay-keep">
            <dt>You keep</dt>
            <dd className="cr-money">{formatKes(pay.keepCents)}</dd>
          </div>
        </dl>
      )}
    </section>
  );
}
