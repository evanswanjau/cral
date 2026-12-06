import { useEffect, useState } from "react";
import { BookingRoad, HIRE_STOPS } from "../../src/v2/BookingRoad.js";
import { Button } from "../../src/v2/Button.js";
import { Icon } from "../../src/v2/icons.js";
import { formatKes } from "../../src/v2/money.js";
import { Plate } from "../../src/v2/Plate.js";
import { SiteHeader } from "../bits.js";
import { SampleTag } from "../frame.js";
import { booking } from "../sample-data.js";

type PayState = "ready" | "sent" | "waiting" | "timeout" | "paid";

const STEPS: { id: PayState; label: string }[] = [
  { id: "ready", label: "Ready" },
  { id: "sent", label: "Sent" },
  { id: "waiting", label: "Still waiting" },
  { id: "timeout", label: "Timed out" },
  { id: "paid", label: "Paid" },
];

/**
 * Revolut/M-Pesa-calm money screens: one amount, one line, one action.
 * Nothing here promises anything about the money beyond the state.
 */
export function PayAndConfirm(): JSX.Element {
  const [st, setSt] = useState<PayState>("ready");
  const total = booking.dailyCents * booking.days;
  const l = booking.listing;

  // In the real app the prompt moves on by itself; here "Sent" drifts to
  // "Still waiting" after a few seconds, as it would on a slow phone.
  useEffect(() => {
    if (st !== "sent") return;
    const t = window.setTimeout(() => setSt("waiting"), 4000);
    return () => window.clearTimeout(t);
  }, [st]);

  const paid = st === "paid";

  return (
    <div className="pv-pay">
      <SiteHeader back="#/car" />
      <SampleTag />
      <div className="pv-demo" role="group" aria-label="Preview: payment state">
        <span className="pv-demo__label">Preview state</span>
        {STEPS.map((s) => (
          <button key={s.id} type="button" aria-pressed={st === s.id} onClick={() => setSt(s.id)}>
            {s.label}
          </button>
        ))}
      </div>

      <main className={`pv-pay__body is-${st}`}>
        <h1 className="cr-visually-hidden">Pay for your booking</h1>
        <div className="pv-pay__stage" aria-live="polite">
          {paid ? (
            <div className="pv-pay__paid" key="paid">
              <p className="pv-pay__kicker">Paid. You're booked.</p>
              <Plate value={booking.ref} kind="Booking" size="lg" stamp />
              <p className="cr-muted pv-pay__small">
                {formatKes(total)} for {l.title}, {booking.days} days
              </p>
            </div>
          ) : (
            <div className="pv-pay__amount" key="amount">
              <span className={st === "waiting" ? "pv-pay__phone is-breathing" : "pv-pay__phone"}>
                <Icon name={st === "timeout" ? "clock" : "phone"} size={28} />
              </span>
              <p className="cr-money pv-pay__sum">{formatKes(total)}</p>
              <p className="pv-pay__line">
                {st === "ready" && <>Pay by M-Pesa from {booking.phoneMasked}</>}
                {st === "sent" && <>Check your phone and enter your M-Pesa PIN</>}
                {st === "waiting" && (
                  <span className="pv-pay__wait">
                    <span className="pv-spin" aria-hidden="true" /> Still waiting for your phone
                  </span>
                )}
                {st === "timeout" && <>No answer from your phone</>}
              </p>
            </div>
          )}
        </div>


        <div className="pv-pay__actions">
          {st === "ready" && (
            <Button size="lg" block onClick={() => setSt("sent")}>
              Pay {formatKes(total)}
            </Button>
          )}
          {st === "waiting" && (
            <Button variant="ghost" block onClick={() => setSt("sent")}>
              Send the prompt again
            </Button>
          )}
          {st === "timeout" && (
            <>
              <Button size="lg" block icon="refresh" onClick={() => setSt("sent")}>
                Try again
              </Button>
              <Button variant="ghost" block>
                Use another number
              </Button>
            </>
          )}
          {paid && (
            <>
              <Button size="lg" block variant="secondary" icon="whatsapp">
                Share trip details
              </Button>
              <Button variant="ghost" block trailingIcon="arrow-right">
                See my trips
              </Button>
            </>
          )}
        </div>

        <BookingRoad
          label="Booking progress"
          stops={HIRE_STOPS}
          current={paid ? 2 : 1}
          notes={{ 0: "6 Dec", 1: "6 Dec", ...(paid ? { 2: "Now" } : {}), 3: "12 Dec" }}
        />
      </main>
    </div>
  );
}
