import { useState } from "react";
import { fetchPayoutRuns } from "../../lib/payouts-api.js";
import { PAYOUT_NOUN, listKey, payoutFilters, payoutItem, payoutOrder, type PayoutFilter } from "../../lib/payouts-view.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { QueueList, useQueuePages } from "../../components/console/review/QueueList.js";

/**
 * Finance's payout queue (owner's call, 2026-10-11): runs are cut on each
 * merchant's schedule and wait here until someone presses Pay.
 *
 * Phase 7 O4: on v2 through the shared list frame (`review/QueueList`),
 * not from a canvas or preview screen. v1's call, filters and counts, plus
 * the cursor for "Show more"; the key keeps v1's `["admin", "payout-runs",
 * "list", filter]` prefix. The figure is `sendable`, what Pay would send.
 */
export function Queue(): JSX.Element {
  usePageTitle("Payouts");
  const [filter, setFilter] = useState<PayoutFilter>("open");
  const list = useQueuePages(listKey(filter), (cursor) => fetchPayoutRuns(filter, cursor));
  return (
    <QueueList
      {...list.state}
      title="Payouts"
      lede="Runs are cut on each merchant's payout day. Check one, then pay it: a payment starts only when you press Pay."
      filters={payoutFilters(list.first?.counts)}
      filter={filter}
      onFilter={setFilter}
      waitingFilter="open"
      waitingBody="No payouts waiting."
      noun={PAYOUT_NOUN}
      order={payoutOrder(filter)}
      items={list.rows.map(payoutItem)}
      total={null}
    />
  );
}
