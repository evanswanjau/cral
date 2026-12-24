import { useRef, useState } from "react";
import { ListPage, showing } from "@/components/list/ListPage";
import { RequestRows } from "../components/garage/RequestRows.js";
import { useGarageRequestPages, type GarageFilter } from "../lib/garage-api.js";
import { pageCounts } from "../lib/garage-view.js";
import { usePageTitle } from "../lib/use-page-title.js";

const FILTERS: Array<{ key: GarageFilter; label: string }> = [
  { key: "to_quote", label: "To quote" },
  { key: "quoted", label: "Quoted" },
  { key: "closed", label: "Closed" },
  { key: "all", label: "All" },
];

/** Where requests come from: live premises in the customer's county, matched to what they offer (`pickOutlets`). Kind-neutral. */
const WHERE = "Requests from customers in your county can come to your live premises. Each one matches what the premises offer.";

const EMPTY: Record<GarageFilter, { title: string; body: string }> = {
  to_quote: { title: "Nothing to price", body: WHERE },
  quoted: { title: "No quotes out", body: "Quotes you've sent show here while the customer decides. Each is valid 48 hours." },
  closed: { title: "Nothing closed yet", body: "Requests that were accepted, closed by the customer or that you said no to show here." },
  all: { title: "No requests yet", body: WHERE },
};

/**
 * "Quote requests" on v2 (Phase 7 M6b): garage and parts requests to this
 * merchant's premises, filters with the API's whole-set count, every
 * page through the cursor (the old list stopped at 100). The look is the admin
 * Portal's (`components/list`).
 */
export function GarageRequestList(): JSX.Element {
  usePageTitle("Quote requests");
  const [filter, setFilter] = useState<GarageFilter>("to_quote");
  const q = useGarageRequestPages(filter);

  // Keep the last whole-set count while a new filter's first page loads, so the chip doesn't blank.
  const lastCounts = useRef(pageCounts(q.data?.pages));
  const fresh = pageCounts(q.data?.pages);
  if (fresh) lastCounts.current = fresh;
  const counts = lastCounts.current;
  const rows = q.data?.pages.flatMap((p) => p.data) ?? [];

  return (
    <ListPage
      title="Quote requests"
      lede="Customers ask for a price for work on their car or for a part. Quotes are valid 48 hours from sending."
      filters={{
        label: "Filter quote requests",
        value: filter,
        onChange: setFilter,
        options: FILTERS.map((f) => ({ key: f.key, label: f.label, count: f.key === "to_quote" ? counts?.to_quote : undefined })),
      }}
      q={q}
      count={rows.length}
      noun="requests"
      empty={{ ...EMPTY[filter], filtered: filter !== "all" }}
      foot={showing(rows.length, undefined, "requests")}
    >
      <RequestRows rows={rows} />
    </ListPage>
  );
}
