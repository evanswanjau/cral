import { useState } from "react";
import { fetchGarageOrders } from "../../lib/garage-orders-api.js";
import { GARAGE_FILTERS, GARAGE_NOUN, garageItem, type GarageFilter, type GarageKindFilter } from "../../lib/garage-view.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { GarageKindChips } from "../../components/console/review/OrderParts.js";
import { QueueList, useQueuePages } from "../../components/console/review/QueueList.js";

/**
 * Garage jobs and spare parts (Phase 4 GS4, PT1). The problem queue comes
 * first: a customer who raised one is waiting on Ops to release the money
 * or refund it. The other filters look a job up. `admin_support` and
 * `admin_finance` (and `admin_super`), as the endpoints allow.
 *
 * Phase 7 O3b: on v2 through the shared list frame (`review/QueueList`),
 * not from a canvas or preview screen. v1's call, filters and cursor; the
 * key keeps v1's `["admin", "garage-orders", "list", filter, kind]`
 * prefix. Newest first, the API's order.
 */
export function Queue(): JSX.Element {
  usePageTitle("Garage jobs and parts");
  const [filter, setFilter] = useState<GarageFilter>("problem");
  const [kind, setKind] = useState<GarageKindFilter>("all");
  const list = useQueuePages(["admin", "garage-orders", "list", filter, kind], (cursor) => fetchGarageOrders(filter, cursor, kind));
  return (
    <QueueList
      {...list.state}
      title="Garage jobs and parts"
      lede="Garage jobs and spare parts customers buy through CRAL. A raised problem or a wrong-part dispute holds the money until you settle it here: release it to the garage or dealer, or refund the customer."
      banner={<GarageKindChips kind={kind} onKind={setKind} />}
      filters={GARAGE_FILTERS}
      filter={filter}
      onFilter={setFilter}
      waitingFilter="problem"
      waitingBody="No problems waiting. Nothing to settle."
      noun={GARAGE_NOUN[kind]}
      order="newest opened first"
      items={list.rows.map((o) => garageItem(o, filter))}
      total={null}
    />
  );
}
