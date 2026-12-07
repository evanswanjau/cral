import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { EmptyState, ErrorState, Icon, OfflineState, Skeleton, SlowBar, useOnline } from "@cral/ui/v2";
import { FeeRow } from "../components/sales/FeeRows.js";
import { useProfile } from "../lib/settings-api.js";
import { useSaleFees } from "../lib/sales-api.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { useSlow } from "../lib/use-slow.js";
import "../components/vehicles/vehicles.css";

/**
 * "Fees" under Cars for sale on v2 (Phase 7 M5a; CS3e, CS4). Sale fees,
 * listing fees and boosts, paid by M-Pesa. Always shillings, never a
 * percentage. Not from a canvas file: v2 tokens.
 */
export function SaleFees(): JSX.Element {
  usePageTitle("Fees");
  const online = useOnline();
  const qc = useQueryClient();
  const q = useSaleFees();
  const profile = useProfile();
  const phone = profile.data?.phone ?? "";
  // A paid boost changes the listing too.
  const refresh = useCallback(() => {
    void qc.invalidateQueries({ queryKey: ["sale-fees"] });
    void qc.invalidateQueries({ queryKey: ["sale-listing"] });
    void qc.invalidateQueries({ queryKey: ["sale-listings"] });
  }, [qc]);
  // Each sentence only once CRAL has set that fee.
  const lede = [
    q.data?.fee_bands?.agreed ? "When a car you listed sells, CRAL charges a fixed fee by its asking price, paid by M-Pesa within 7 days." : null,
    q.data?.boost_packages?.length ? "Boosts you buy show here too." : null,
    q.data?.listing_fee && q.data.listing_fee.amount > 0 ? "So do listing fees." : null,
  ]
    .filter(Boolean)
    .join(" ");
  const loading = !q.data && q.fetchStatus === "fetching";
  const slow = useSlow(loading);

  let body: JSX.Element;
  if (!q.data) {
    if (loading && online) {
      body = (
        <>
          {slow && <SlowBar />}
          <Skeleton h={120} r={16} />
          <Skeleton h={120} r={16} />
        </>
      );
    } else if (online && !q.isPending) {
      body = <ErrorState onRetry={() => void q.refetch()} />;
    } else {
      body = <OfflineState onRetry={() => void q.refetch()} />;
    }
  } else if (q.data.data.length === 0) {
    body = <EmptyState title="Nothing to pay">Anything you owe CRAL for cars you sell shows here.</EmptyState>;
  } else {
    body = (
      <ul className="m-vh__rows">
        {q.data.data.map((inv) => (
          <FeeRow key={inv.id} inv={inv} phone={phone} onPaid={refresh} />
        ))}
      </ul>
    );
  }

  return (
    <div className="m-vh" aria-busy={loading || undefined}>
      <Link to="/sales" className="m-vh__back">
        <Icon name="chevron-left" size={18} /> Cars for sale
      </Link>
      <header>
        <h1 className="cr-title m-vh__h">Fees</h1>
        <p className="m-vh__muted">{lede || "What you owe CRAL for cars you sell, paid by M-Pesa."}</p>
      </header>
      {!online && q.data && (
        <p className="m-vh__offline" role="status">
          You're offline. This is what we last saw.
        </p>
      )}
      {body}
    </div>
  );
}
