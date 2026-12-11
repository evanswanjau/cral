import { useState } from "react";
import { fetchPartsQueue, type PartsQueueFilter } from "../../lib/parts-api.js";
import { NOUNS, PART_FILTERS, partItem } from "../../lib/queue-view.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { QueueList, useQueuePages } from "../../components/console/review/QueueList.js";

/**
 * The parts product queue (Phase 5 PT5 - docs/decisions/parts.md): a new
 * seller's first 20 products, waiting for a photo and listing check, plus
 * every product by status. On v2 (Phase 7 O2b): the shared Review list
 * frame, same call as v1 plus the cursor for "Show more". Not from a
 * canvas or preview screen.
 */

export function Queue(): JSX.Element {
  usePageTitle("Parts");
  const [filter, setFilter] = useState<PartsQueueFilter>("open");
  const list = useQueuePages(["admin", "parts", "list", filter], (cursor) =>
    fetchPartsQueue(filter, cursor),
  );
  const now = new Date();
  return (
    <QueueList
      {...list.state}
      title="Parts"
      lede="A new seller's first 20 products wait here for a check of the photos and the listing. After that their products go on sale at once, and customers' reports come to the reports screen."
      links={[
        { to: "/parts/reviews", label: "Reviews" },
        { to: "/parts/reports", label: "Reported products" },
      ]}
      filters={PART_FILTERS}
      filter={filter}
      onFilter={setFilter}
      waitingFilter="open"
      noun={NOUNS.part}
      order="oldest first"
      items={list.rows.map((r) => partItem(r, now))}
      total={list.first?.total ?? null}
    />
  );
}
