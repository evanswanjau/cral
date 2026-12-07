import type { Ref } from "react";
import { Link } from "react-router-dom";
import { Button, ErrorState, Field, Icon, OfflineState, Plate, Skeleton, formatKes } from "@cral/ui/v2";
import { isTerminalFailure, type PayView } from "../../lib/pay-state.js";
import "./booking.css";

/**
 * The M-Pesa money moment (Phase 7 C3), from the approved preview's
 * `PayAndConfirm`: one amount, one line, one action. Presentational only:
 * `PayPanel` owns the data, so every state here can be checked without a
 * network. Nothing promises anything about the money beyond the state.
 *
 * Deviations from the preview, flagged in the PR: no "Send the prompt
 * again" while waiting (the API returns the live prompt rather than push a
 * second one), no "Share trip details" (sharing a booking is not in the
 * spec), and a receipt line and two short tips on paid.
 */
export interface PayStageProps {
  view: PayView;
  /** `booking.total_due`, never a client figure. */
  amountCents: number;
  bookingRef: string;
  /** "KES 19,500 for Toyota Prado 2020". */
  summary: string;
  /** "Paid. You're booked." (or the legacy "Paid. Waiting for the owner."). */
  kicker: string;
  receipt: string | null;
  tips: string[];
  phone: string;
  editingPhone: boolean;
  onPhone: (v: string) => void;
  onEditPhone: () => void;
  phoneError: string | null;
  onPay: () => void;
  busy: boolean;
  online: boolean;
  error: string | null;
  /** The provider's own words on a failed prompt (`payments.md`). */
  failureReason: string | null;
  onRetryLoad: () => void;
  statusRef?: Ref<HTMLParagraphElement>;
}

/** The phone field's id, so the panel can focus it ("Use another number"). */
export const PAY_PHONE_ID = "cral-pay-phone";

/** `254712345678` -> `0712 345 678`; anything else as typed. */
export function displayPhone(p: string): string {
  const d = p.replace(/\D/g, "");
  const local = d.startsWith("254") && d.length === 12 ? `0${d.slice(3)}` : d.length === 10 && d.startsWith("0") ? d : null;
  return local ? `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}` : p;
}

function statusText(p: PayStageProps): string {
  switch (p.view) {
    case "ready":
      return p.phone && !p.editingPhone ? `Pay by M-Pesa from ${displayPhone(p.phone)}` : "Pay by M-Pesa";
    case "sent":
      return "Check your phone and enter your M-Pesa PIN";
    case "waiting":
      return "Still waiting for your phone";
    case "timed-out":
      return "No answer from your phone";
    case "failed":
    case "cancelled":
      return p.failureReason || "That didn't go through. Nothing was charged.";
    default:
      return "";
  }
}

export function PayStage(p: PayStageProps): JSX.Element {
  // Nothing read yet and no connection: say so, not a skeleton for ever.
  if ((p.view === "loading" || p.view === "unknown") && !p.online) {
    return (
      <section className="cral-pay" aria-label="Payment">
        <OfflineState onRetry={p.onRetryLoad} />
      </section>
    );
  }
  if (p.view === "loading") {
    return (
      <section className="cral-pay" aria-busy="true" aria-label="Payment">
        <div className="cral-pay__stage">
          <div className="cral-pay__amount">
            <Skeleton w={64} h={64} r={32} />
            <Skeleton w={180} h={40} />
            <Skeleton w={220} h={16} />
          </div>
        </div>
      </section>
    );
  }
  if (p.view === "unknown") {
    return (
      <section className="cral-pay" aria-label="Payment">
        <ErrorState title="Couldn't check your payment" onRetry={p.onRetryLoad} />
      </section>
    );
  }

  if (p.view === "paid") {
    return (
      <section className="cral-pay" aria-label="Payment">
        <div className="cral-pay__stage">
          <div className="cral-pay__paid">
            <p className="cral-pay__kicker" ref={p.statusRef} tabIndex={-1} role="status">
              {p.kicker}
            </p>
            <Plate value={p.bookingRef} kind="Booking" size="lg" stamp />
            <p className="cr-muted cral-pay__small">{p.summary}</p>
            {p.receipt && <p className="cral-pay__receipt">M-Pesa {p.receipt}</p>}
          </div>
        </div>
        {p.tips.length > 0 && (
          <ul className="cral-pay__tips">
            {p.tips.map((t) => (
              <li key={t}>
                <Icon name="check" size={16} />
                <span>{t}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="cral-pay__actions">
          <Link to="/bookings" className="cr-btn cr-btn--ghost cr-btn--md cr-btn--block">
            <span className="cr-btn__face">
              <span className="cr-btn__label">See my trips</span>
              <Icon name="arrow-right" size={18} />
            </span>
          </Link>
        </div>
      </section>
    );
  }

  const live = p.view === "sent" || p.view === "waiting";
  const retry = isTerminalFailure(p.view);
  const late = p.view === "timed-out" || p.view === "failed" || p.view === "cancelled";
  const showField = p.editingPhone;

  return (
    <section className="cral-pay" aria-label="Payment">
      <div className="cral-pay__stage">
        <div className="cral-pay__amount">
          <span className={`cral-pay__phone${p.view === "waiting" ? " is-breathing" : ""}${late ? " is-late" : ""}`} aria-hidden="true">
            <Icon name={p.view === "timed-out" ? "clock" : late ? "alert" : "phone"} size={28} />
          </span>
          <p className="cr-money cral-pay__sum">{formatKes(p.amountCents)}</p>
          <p className="cral-pay__line" ref={p.statusRef} tabIndex={-1} aria-live="polite">
            {p.view === "waiting" ? (
              <span className="cral-pay__wait">
                <span className="cral-pay__spin" aria-hidden="true" /> {statusText(p)}
              </span>
            ) : (
              statusText(p)
            )}
          </p>
        </div>
      </div>

      {!live && (
        <div className="cral-pay__actions">
          {showField && (
            <Field
              label="M-Pesa number"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="0712 345 678"
              value={p.phone}
              onChange={(e) => p.onPhone(e.target.value)}
              error={p.phoneError ?? undefined}
              id={PAY_PHONE_ID}
            />
          )}
          <Button size="lg" block icon={retry ? "refresh" : undefined} loading={p.busy} disabled={!p.online} onClick={p.onPay}>
            {retry ? "Try again" : `Pay ${formatKes(p.amountCents)}`}
          </Button>
          {!showField &&
            (retry ? (
              <Button variant="ghost" block onClick={p.onEditPhone}>
                Use another number
              </Button>
            ) : (
              <button type="button" className="cral-pay__link" onClick={p.onEditPhone}>
                Change number
              </button>
            ))}
          {!p.online && <p className="cral-book__note">You're offline. Pay once you're back.</p>}
          {p.error && (
            <p className="cral-pay__error" role="alert">
              {p.error}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
