import { useSearchParams } from "react-router-dom";
import { fetchRenters } from "../lib/renters-api.js";
import { renterFilterFrom, type RenterFilter } from "../lib/renters-filter.js";
import { NOUNS, RENTER_FILTER_OPTIONS, renterItem } from "../lib/queue-view.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { QueueList, useQueuePages } from "../components/console/review/QueueList.js";

/**
 * The renter document review queue - the real decision path the
 * documents_required booking gate and the pickup handover gate both key
 * off. On v2 (Phase 7 O2b): the shared Review list frame, same call as v1
 * plus the cursor, so "Show more" reaches every renter (v1 showed the
 * first 25 under a total of all). Not from a canvas or preview screen.
 */
export function Renters(): JSX.Element {
  usePageTitle("Renters");
  // In the URL, so the Inbox's Renters row opens on Pending (O1).
  const [params, setParams] = useSearchParams();
  const filter = renterFilterFrom(params);
  const setFilter = (key: RenterFilter) => setParams(key === "all" ? {} : { filter: key }, { replace: true });
  const list = useQueuePages(["admin", "renters", "list", filter], (cursor) =>
    fetchRenters(cursor ? { filter, cursor } : { filter }),
  );
  const now = new Date();
  return (
    <QueueList
      {...list.state}
      title="Renters"
      lede="Everyone who has uploaded an ID or licence. A renter can send a booking request the moment both are uploaded - only the pickup handover waits on you."
      filters={RENTER_FILTER_OPTIONS}
      filter={filter}
      onFilter={setFilter}
      waitingFilter="pending"
      noun={NOUNS.renter}
      order="most waiting first"
      items={list.rows.map((r) => renterItem(r, now))}
      total={list.first?.total ?? null}
    />
  );
}
