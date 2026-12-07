import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ClearState, Icon, Plate, StatusBadge, formatKes } from "@cral/ui/v2";
import type { Fix, HandoverKind, Waiting } from "../../lib/today.js";
import "./today.css";

/**
 * Merchant Today (Phase 7 M1), the R5 preview's `MerchantToday` with real
 * data. Props only, so it renders in a node test. Shilling amounts only,
 * net: never a commission percentage, never a hirer's deposit, no gross
 * beside net. Copy uses "-" only. Not from a canvas file; from the
 * approved preview.
 */

export interface HandoverView {
  kind: HandoverKind;
  late: boolean;
  ref: string;
  day: string;
  time: string;
  what: string;
  who: string;
  action: { label: string; to: string };
}

export interface TodayViewProps {
  /** e.g. "Mon 7 Dec". */
  dateLine: string;
  /** Net shillings only. Null for a seller with no payouts (their fees are a fix row). */
  money: { nextPayoutCents: number; nextPayoutDay: string | null; paidThisMonthCents: number } | null;
  onHireCount: number;
  /** "Account documents are in review." while CRAL checks them; never a tick. */
  reviewLine: string | null;
  handover: HandoverView | null;
  /** The handover card's button is the page's one primary action. */
  handoverIsPrimary: boolean;
  /** The one primary action when it isn't the handover. */
  primary: { label: string; to: string } | null;
  waiting: Waiting[];
  fixes: Fix[];
  driverOnly: boolean;
}

function LinkButton({ to, variant, size = "md", block = false, icon, children }: { to: string; variant: "primary" | "secondary"; size?: "sm" | "md" | "lg"; block?: boolean; icon?: "key" | "arrow-right" | "calendar"; children: ReactNode }): JSX.Element {
  return (
    <Link to={to} className={`cr-btn cr-btn--${variant} cr-btn--${size}${block ? " cr-btn--block" : ""}`}>
      <span className="cr-btn__face">
        {icon && <Icon name={icon} size={18} />}
        <span className="cr-btn__label">{children}</span>
      </span>
    </Link>
  );
}

export function TodayView(p: TodayViewProps): JSX.Element {
  const job = p.driverOnly ? "job" : "booking";
  return (
    <div className="m-today">
      <header className="m-today__head">
        <p className="cr-overline">{p.dateLine}</p>
        <h1 className="cr-title m-today__h">Today</h1>
        {p.onHireCount > 0 && (
          <p className="m-today__muted">
            {p.onHireCount} {p.driverOnly ? (p.onHireCount === 1 ? "job" : "jobs") : "on hire"} {p.driverOnly ? "running now" : "now"}
          </p>
        )}
      </header>

      {p.money && (
        <section className="m-today__money" aria-labelledby="today-money">
          <h2 id="today-money" className="m-today__money-label">
            {p.money.nextPayoutDay ? `Next payout - ${p.money.nextPayoutDay}` : "Next payout - nothing waiting yet"}
          </h2>
          <p className="cr-money m-today__money-sum">{formatKes(p.money.nextPayoutCents)}</p>
          <p className="m-today__money-sub">
            Paid out this month <span className="cr-money">{formatKes(p.money.paidThisMonthCents)}</span>
          </p>
          <Link to="/payouts" className="m-today__money-link">
            Payouts <Icon name="chevron-right" size={16} />
          </Link>
        </section>
      )}

      {p.primary && (
        <div className="m-today__primary">
          <LinkButton to={p.primary.to} variant="primary" size="lg" block icon="arrow-right">
            {p.primary.label}
          </LinkButton>
        </div>
      )}

      {p.handover ? (
        <section className="m-today__card m-today__next" aria-labelledby="today-next">
          <div className="m-today__next-top">
            <h2 id="today-next" className="cr-overline m-today__next-h">
              {p.handover.kind === "pickup" ? "Next pickup" : "Next return"}
            </h2>
            <Plate value={p.handover.ref} kind="Booking" />
          </div>
          {p.handover.late && (
            <div>
              <StatusBadge tone="rejected" label="Late" />
            </div>
          )}
          <p className="m-today__next-when">
            <span className="m-today__next-day">{p.handover.day}</span> <span className="cr-display m-today__next-time">{p.handover.time}</span>
          </p>
          <p className="m-today__next-what">{p.handover.what}</p>
          <p className="m-today__muted">{p.handover.who}</p>
          <LinkButton to={p.handover.action.to} variant={p.handoverIsPrimary ? "primary" : "secondary"} size="lg" block icon="key">
            {p.handover.action.label}
          </LinkButton>
        </section>
      ) : (
        <section className="m-today__card">
          <ClearState
            title="Nothing to hand over"
            action={
              <LinkButton to="/bookings" variant="secondary" icon="calendar">
                {`See ${job}s`}
              </LinkButton>
            }
          >
            Your next pickups and returns show here.
          </ClearState>
        </section>
      )}

      {p.waiting.length > 0 && (
        <section className="m-today__card" aria-labelledby="today-waiting">
          <h2 id="today-waiting" className="m-today__card-h">
            Waiting on you
          </h2>
          <ul className="m-today__rows">
            {p.waiting.map((w) => (
              <li key={w.id}>
                <Link to={w.to} className="m-today__row-link">
                  <span>{w.title}</span>
                  <Icon name="chevron-right" size={18} />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="m-today__card" aria-labelledby="today-fix">
        <h2 id="today-fix" className="m-today__card-h">
          Needs fixing
        </h2>
        {p.reviewLine && <p className="m-today__muted">{p.reviewLine}</p>}
        {p.fixes.length === 0 ? (
          !p.reviewLine && <p className="m-today__muted">Nothing needs fixing.</p>
        ) : (
          <ul className="m-today__rows">
            {p.fixes.map((f) => (
              <li key={f.id} className="m-today__fix">
                <span className="m-today__fix-text">{f.title}</span>
                <StatusBadge tone={f.tone} label={f.badge} />
                <LinkButton to={f.to} variant="secondary" size="sm">
                  {f.action}
                </LinkButton>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
