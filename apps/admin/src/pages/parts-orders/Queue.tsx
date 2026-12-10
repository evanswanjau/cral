import { useState } from "react";
import { fetchStoreOrders } from "../../lib/parts-api.js";
import { STORE_FILTERS, STORE_NOUN, storeItem, type StoreFilter } from "../../lib/parts-orders-view.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { QueueList, useQueuePages } from "../../components/console/review/QueueList.js";

/**
 * Parts store orders (Phase 5 PT8, docs/decisions/parts.md, "Problems,
 * refunds and Ops"): problems first. A problem waits for the shop for 48 h
 * unless it disputes; Ops can still decide sooner.
 *
 * Phase 7 O3c: on v2 through the shared list frame (`review/QueueList`),
 * not from a canvas or preview screen. v1's call and filters, plus the
 * cursor for "Show more"; the key keeps v1's `["admin", "parts-orders",
 * filter]` prefix.
 */
export function Queue(): JSX.Element {
  usePageTitle("Parts orders");
  const [filter, setFilter] = useState<StoreFilter>("problem");
  const list = useQueuePages(["admin", "parts-orders", filter], (cursor) => fetchStoreOrders(filter, cursor));
  return (
    <QueueList
      {...list.state}
      title="Parts orders"
      lede="Orders from the parts store. A reported problem gives the shop 48 hours to refund or dispute it; then it's yours. CRAL holds the money until it's settled."
      filters={STORE_FILTERS}
      filter={filter}
      onFilter={setFilter}
      waitingFilter="problem"
      waitingBody="No problems waiting. Nothing to settle."
      noun={STORE_NOUN}
      order="newest first"
      items={list.rows.map(storeItem)}
      total={null}
    />
  );
}
