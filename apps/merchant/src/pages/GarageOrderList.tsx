import { useRef, useState } from "react";
import { ListPage, showing } from "@/components/list/ListPage";
import { OrderRows } from "../components/garage/OrderRows.js";
import { useGarageOrderPages, type OrderFilter } from "../lib/garage-orders-api.js";
import { orderPageCounts } from "../lib/garage-jobs-view.js";
import { usePageTitle } from "../lib/use-page-title.js";

const FILTERS: Array<{ key: OrderFilter; label: string }> = [
  { key: "active", label: "Active" },
  { key: "done", label: "Done" },
  { key: "all", label: "All" },
];

const EMPTY: Record<OrderFilter, { title: string; body: string }> = {
  active: { title: "Nothing active", body: "One appears here when a customer accepts one of your quotes." },
  done: { title: "Nothing done yet", body: "Confirmed, cancelled and refunded ones show here." },
  all: { title: "None yet", body: "One appears here when a customer accepts one of your quotes." },
};

/**
 * "Jobs and orders" on v2 (Phase 7 M6c): garage jobs and parts orders
 * from accepted quotes, filters with the API's whole-set to-start
 * count, every page through the cursor (the old list stopped at 100).
 * The look is the admin
 * Portal's (`components/list`).
 */
export function GarageOrderList(): JSX.Element {
  usePageTitle("Jobs and orders");
  const [filter, setFilter] = useState<OrderFilter>("active");
  const q = useGarageOrderPages(filter);

  // Keep the last whole-set count while a new filter's first page loads, so the chip doesn't blank.
  const lastCounts = useRef(orderPageCounts(q.data?.pages));
  const fresh = orderPageCounts(q.data?.pages);
  if (fresh) lastCounts.current = fresh;
  const counts = lastCounts.current;
  const rows = q.data?.pages.flatMap((p) => p.data) ?? [];

  return (
    <ListPage
      title="Jobs and orders"
      lede="Quotes customers accepted. Nothing is handed over or started until the customer has paid CRAL. What you keep is paid in a payout run after they confirm."
      filters={{
        label: "Filter jobs and orders",
        value: filter,
        onChange: setFilter,
        options: FILTERS.map((f) => ({ key: f.key, label: f.key === "active" && counts?.to_start ? `${f.label} (${counts.to_start} paid, waiting on you)` : f.label, count: undefined })),
      }}
      q={q}
      count={rows.length}
      noun="jobs and orders"
      empty={{ ...EMPTY[filter], filtered: filter !== "all" }}
      foot={showing(rows.length, undefined, "jobs and orders")}
    >
      <OrderRows rows={rows} />
    </ListPage>
  );
}
