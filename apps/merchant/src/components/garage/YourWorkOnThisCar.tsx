import { Link } from "react-router-dom";
import { Button, formatKes, useOnline } from "@cral/ui/v2";
import { SERVICE_LABELS } from "../../lib/garage-api.js";
import { useServiceRecord } from "../../lib/garage-orders-api.js";
import { nairobiDate } from "../../lib/garage-jobs-view.js";
import { slipLines } from "../../lib/garage-view.js";
import { QuoteSlip } from "./QuoteSlip.js";
import "../vehicles/vehicles.css";
import "./garage.css";

/**
 * "Your work on this car" on a garage job, on v2 (Phase 7 M6c): the jobs
 * this garage itself finished on the same customer car, from the car's
 * service record (GS4). Another garage's work is never shown. Only
 * completed jobs are on the record, so what you kept is the API's
 * snapshot in shillings. A loading line and a retry on error (v1 showed
 * nothing). Not from a canvas file: v2 tokens.
 */
export function YourWorkOnThisCar({ orderId }: { orderId: string }): JSX.Element {
  const online = useOnline();
  const q = useServiceRecord(orderId);
  const entries = q.data?.pages.flatMap((p) => p.data) ?? [];

  let body: JSX.Element;
  if (!q.data) {
    body =
      q.isError || (!online && !q.isFetching) ? (
        <div className="m-vh__foot">
          <p className="m-vh__muted">{online ? "Couldn't load your work on this car." : "You're offline. Your work on this car shows when you're back."}</p>
          <Button variant="secondary" size="sm" disabled={!online} onClick={() => void q.refetch()}>
            Try again
          </Button>
        </div>
      ) : (
        <p className="m-vh__muted">Loading your work on this car.</p>
      );
  } else if (entries.length === 0) {
    body = <p className="m-vh__muted">Jobs you finish on this car stay here, so you can see what you did last time. Only your own work is shown.</p>;
  } else {
    body = (
      <>
        <p className="m-vh__muted">Only jobs your garage finished are shown, never another garage's.</p>
        <ul className="m-gq-record">
          {entries.map((e) => (
            <li key={e.order_id}>
              <div className="m-vh-card__head">
                <Link to={`/garage/orders/${e.order_id}`} className="m-gq-record__ref">
                  {e.ref}
                </Link>
                <span className="m-vh__muted">{nairobiDate(e.completed_at)}</span>
              </div>
              <p className="m-vh-card__strong">
                {[e.part_name ?? (e.service_type ? (SERVICE_LABELS[e.service_type] ?? e.service_type) : "Garage job"), e.outlet_name ? `at ${e.outlet_name}` : null]
                  .filter(Boolean)
                  .join(" - ")}
              </p>
              <QuoteSlip
                title={e.ref}
                lines={slipLines(e.lines)}
                totalLabel="Customer paid"
                totalCents={e.total.amount}
                keepCents={null}
                facts={`You kept ${formatKes(e.take_home.amount)} after CRAL's service fee`}
                announce={false}
              />
            </li>
          ))}
        </ul>
        {q.isFetchNextPageError && (
          <p className="m-vh__error" role="alert">
            Couldn't load older jobs. Try again.
          </p>
        )}
        {q.hasNextPage && (
          <Button variant="secondary" size="sm" loading={q.isFetchingNextPage} disabled={!online} onClick={() => void q.fetchNextPage()}>
            Show older jobs
          </Button>
        )}
      </>
    );
  }

  return (
    <section className="m-vh-card" aria-label="Your work on this car">
      <h2 className="m-vh-card__title">Your work on this car</h2>
      {body}
    </section>
  );
}
