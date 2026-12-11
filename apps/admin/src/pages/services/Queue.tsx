import { useState } from "react";
import { fetchServiceRequests } from "../../lib/services-api.js";
import { SERVICE_FILTERS, SERVICE_NOUN, serviceItem, serviceListParams, type ServiceFilter } from "../../lib/orders-view.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { QueueList, useQueuePages } from "../../components/console/review/QueueList.js";

/**
 * The towing/recovery queue - the first offering under "Services" (owner's
 * call, 2026-09-23). CRAL-run dispatch, so there's no merchant here - a
 * request goes straight from a renter to Ops.
 *
 * Phase 7 O3a2: on v2 through the shared list frame (`review/QueueList`),
 * not from a canvas or preview screen. Same call and filters as v1 plus the
 * API's own cursor for "Show more" (v1 showed only the first 25). "Open"
 * sends no `status` (the API's default is the open set; it has no `open`
 * value). The key keeps v1's `["admin", "service-requests", "list", filter]`
 * prefix. Oldest first, the API's order. No money on the list (v1 had none).
 */
export function Queue(): JSX.Element {
  usePageTitle("Services");
  const [filter, setFilter] = useState<ServiceFilter>("open");
  const list = useQueuePages(["admin", "service-requests", "list", filter], (cursor) => fetchServiceRequests(serviceListParams(filter, cursor)));
  return (
    <QueueList
      {...list.state}
      title="Services"
      lede="Towing and recovery requests. Quote them per km, or note it's subject to discussion - the renter accepts before anything is dispatched."
      filters={SERVICE_FILTERS}
      filter={filter}
      onFilter={setFilter}
      waitingFilter="open"
      waitingBody="No towing requests need a quote, a follow-up or dispatch."
      noun={SERVICE_NOUN}
      order="oldest first"
      items={list.rows.map(serviceItem)}
      total={null}
    />
  );
}
