import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Icon } from "@cral/ui/v2";
import { ListPage } from "@/components/list/ListPage";
import { FeeRow } from "../components/sales/FeeRows.js";
import { useProfile } from "../lib/settings-api.js";
import { useSaleFees } from "../lib/sales-api.js";
import { usePageTitle } from "../lib/use-page-title.js";
import "../components/vehicles/vehicles.css";

/**
 * "Fees" under Cars for sale on v2 (Phase 7 M5a; CS4). Listing fees and
 * boosts, paid by M-Pesa, and any fee on a sold car raised before CRAL
 * stopped charging one (2026-12-10). Always shillings, never a percentage.
 * The look is the admin
 * Portal's (`components/list`).
 */
export function SaleFees(): JSX.Element {
  usePageTitle("Fees");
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
    q.data?.boost_packages?.length ? "Boosts you buy show here." : null,
    q.data?.listing_fee && q.data.listing_fee.amount > 0 ? "Listing fees show here." : null,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <ListPage
      back={
        <Link to="/sales" className="m-vh__back">
          <Icon name="chevron-left" size={18} /> Cars for sale
        </Link>
      }
      title="Fees"
      lede={lede || "What you owe CRAL for listing and boosting cars, paid by M-Pesa."}
      q={q}
      count={q.data?.data.length ?? 0}
      noun="fees"
      empty={{ title: "Nothing to pay", body: "Listing fees and boosts you buy show here." }}
    >
      <ul className="m-0 list-none p-0 [&>li+li]:border-t [&>li+li]:border-[#F1F2F5]">
        {q.data?.data.map((inv) => <FeeRow key={inv.id} inv={inv} phone={phone} onPaid={refresh} />)}
      </ul>
    </ListPage>
  );
}
