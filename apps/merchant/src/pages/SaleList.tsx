import { useRef } from "react";
import { ActionLink, ListPage } from "@/components/list/ListPage";
import { SaleRows } from "../components/sales/SaleRows.js";
import { listingFeeWords } from "../lib/sale-view.js";
import { MIN_SALE_PHOTOS, useSaleFees, useSalePages } from "../lib/sales-api.js";
import { usePageTitle } from "../lib/use-page-title.js";

/**
 * "Cars for sale" on v2 (Phase 7 M5a): what needs you first, then every
 * listing through the cursor. Listing fee from the API, never assumed
 * free. The look is the admin
 * Portal's (`components/list`).
 */
export function SaleList(): JSX.Element {
  usePageTitle("Cars for sale");
  const q = useSalePages();
  const fees = useSaleFees();

  const lastCounts = useRef(q.data?.pages[0]?.counts);
  if (q.data?.pages[0]) lastCounts.current = q.data.pages[0].counts;
  const counts = lastCounts.current;
  const rows = q.data?.pages.flatMap((p) => p.data) ?? [];
  const sentBack = counts?.needs_action ?? 0;

  return (
    <ListPage
      title="Cars for sale"
      lede={`Cars you're selling. CRAL checks each listing and its logbook before it goes up. You and the buyer agree the price and pay each other directly.${fees.data ? ` ${listingFeeWords(fees.data.listing_fee)}` : ""}`}
      actions={
        <>
          <ActionLink to="/sales/fees">Fees</ActionLink>
          {/* One primary per view: the empty state carries its own when there is nothing yet. */}
          <ActionLink to="/sales/new" primary={counts?.all !== 0}>
            List a car
          </ActionLink>
        </>
      }
      alert={sentBack > 0 ? { words: `${sentBack} ${sentBack === 1 ? "listing needs" : "listings need"} something from you` } : null}
      q={q}
      count={rows.length}
      noun="cars"
      empty={{
        title: "No cars listed yet",
        body: `Add the car's details, at least ${MIN_SALE_PHOTOS} photos and the logbook, then send it to CRAL.`,
        action: (
          <ActionLink to="/sales/new" primary>
            List a car
          </ActionLink>
        ),
      }}
      foot={`${counts ? `${counts.all} listed - ${counts.live} for sale. ` : ""}Never pay or take a deposit to hold a car before a viewing.`}
    >
      <SaleRows rows={rows} />
    </ListPage>
  );
}
