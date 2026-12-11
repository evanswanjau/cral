import { useState } from "react";
import { fetchDriverQueue, type DriverQueueFilter } from "../../lib/drivers-api.js";
import { DRIVER_FILTERS, NOUNS, driverItem } from "../../lib/queue-view.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { QueueList, useQueuePages } from "../../components/console/review/QueueList.js";

/**
 * The driver review queue (owner's call, 2026-10-18 - docs/plans/drivers.md)
 * on v2 (Phase 7 O2b): the shared Review list frame, same call as v1 plus
 * the cursor for "Show more". Not from a canvas or preview screen.
 */

export function Queue(): JSX.Element {
  usePageTitle("Drivers");
  const [filter, setFilter] = useState<DriverQueueFilter>("open");
  const list = useQueuePages(["admin", "drivers", "list", filter], (cursor) => fetchDriverQueue(filter, cursor));
  const now = new Date();
  return (
    <QueueList
      {...list.state}
      title="Drivers"
      lede="Drivers merchants list for hire. Check the licence, national ID and KRA PIN, then approve. A driver can't be booked until their merchant's account is approved too."
      filters={DRIVER_FILTERS}
      filter={filter}
      onFilter={setFilter}
      waitingFilter="open"
      noun={NOUNS.driver}
      order="oldest first"
      items={list.rows.map((r) => driverItem(r, now))}
      total={list.first?.total ?? null}
    />
  );
}
