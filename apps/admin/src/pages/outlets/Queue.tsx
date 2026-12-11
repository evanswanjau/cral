import { useState } from "react";
import { fetchOutletQueue, type OutletQueueFilter } from "../../lib/outlets-api.js";
import { NOUNS, OUTLET_FILTERS, outletItem } from "../../lib/queue-view.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { QueueList, useQueuePages } from "../../components/console/review/QueueList.js";

/**
 * The outlet queue (Phase 4 GS1 - docs/decisions/garage.md): merchants'
 * premises waiting for a visit and a decision. On v2 (Phase 7 O2b): the
 * shared Review list frame, same call as v1 plus the cursor for "Show
 * more". Not from a canvas or preview screen.
 */

export function Queue(): JSX.Element {
  usePageTitle("Outlets");
  const [filter, setFilter] = useState<OutletQueueFilter>("open");
  const list = useQueuePages(["admin", "outlets", "list", filter], (cursor) => fetchOutletQueue(filter, cursor));
  const now = new Date();
  return (
    <QueueList
      {...list.state}
      title="Outlets"
      lede="Merchants' premises. Someone visits each address, then the checklist records what they found. An outlet can't go live until its merchant's account is approved too."
      filters={OUTLET_FILTERS}
      filter={filter}
      onFilter={setFilter}
      waitingFilter="open"
      noun={NOUNS.outlet}
      order="oldest first"
      items={list.rows.map((r) => outletItem(r, now))}
      total={list.first?.total ?? null}
    />
  );
}
