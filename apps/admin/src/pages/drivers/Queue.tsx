import { useState } from "react";
import { fetchDriverQueue, type DriverQueueFilter, type DriverStatus } from "../../lib/drivers-api.js";
import { DRIVER_FILTERS, NOUNS, driverItem } from "../../lib/queue-view.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { QueueList, useQueuePages } from "../../components/console/review/QueueList.js";

/**
 * The driver review queue (owner's call, 2026-10-18 - docs/plans/drivers.md)
 * on v2 (Phase 7 O2b): the shared Review list frame, same call as v1 plus
 * the cursor for "Show more". Not from a canvas or preview screen.
 */

/** v1 badge map, kept for `MerchantFile.tsx` (People group) until it moves to v2. The driver case left it in O2c. */
export const DRIVER_STATUS: Record<DriverStatus, { label: string; bg: string; border: string; fg: string }> = {
  pending: { label: "NEEDS REVIEW", bg: "#FFF3DB", border: "#F5D9A3", fg: "#8A5200" },
  review: { label: "WITH A REVIEWER", bg: "#E1F1FA", border: "#A9D6EE", fg: "#075D93" },
  action: { label: "CHANGES SENT", bg: "#FDE7EA", border: "#F7BDC5", fg: "#A50E22" },
  rejected: { label: "REJECTED", bg: "#FDE7EA", border: "#F7BDC5", fg: "#A50E22" },
  live: { label: "APPROVED", bg: "#DDF3E9", border: "#A8DEC7", fg: "#076945" },
  paused: { label: "PAUSED", bg: "#F1F3F6", border: "#CDD2DA", fg: "#5A6373" },
};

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
