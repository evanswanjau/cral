import { useState } from "react";
import { fetchSaleQueue, type SaleQueueFilter } from "../../lib/sales-api.js";
import { NOUNS, SALE_FILTERS, saleItem } from "../../lib/queue-view.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { QueueList, useQueuePages } from "../../components/console/review/QueueList.js";

/**
 * The sale-listing queue (Phase 6 CS2 - docs/decisions/car-sales.md): cars
 * merchants want to sell, waiting for a logbook and photo check. On v2
 * (Phase 7 O2b): the shared Review list frame, same call as v1 plus the
 * cursor for "Show more". Not from a canvas or preview screen.
 *
 * Every sales page is on v2 since O2d2, so the v1 `SALE_STATUS` and `S`
 * exports are gone (the parity test pins their absence).
 */

export function Queue(): JSX.Element {
  usePageTitle("Car sales");
  const [filter, setFilter] = useState<SaleQueueFilter>("open");
  const list = useQueuePages(["admin", "sales", "list", filter], (cursor) => fetchSaleQueue(filter, cursor));
  const now = new Date();
  return (
    <QueueList
      {...list.state}
      title="Car sales"
      lede="Cars merchants list for sale. Compare the logbook with the listing and the account, and check the photos are of this car, before it goes live."
      links={[
        { to: "/sales/disputes", label: "Sales and disputes" },
        { to: "/sales/money", label: "Sales money" },
        { to: "/sales/viewings", label: "Viewing requests" },
        { to: "/sales/reports", label: "Reported listings" },
      ]}
      filters={SALE_FILTERS}
      filter={filter}
      onFilter={setFilter}
      waitingFilter="open"
      noun={NOUNS.sale}
      order="oldest first"
      items={list.rows.map((r) => saleItem(r, now))}
      total={list.first?.total ?? null}
    />
  );
}
