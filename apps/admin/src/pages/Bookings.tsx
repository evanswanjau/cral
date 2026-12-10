import { useState } from "react";
import { fetchBookings } from "../lib/bookings-api.js";
import { BOOKING_FILTERS, BOOKING_NOUN, bookingItem, bookingListParams, type BookingFilter } from "../lib/orders-view.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { QueueList, useQueuePages } from "../components/console/review/QueueList.js";

/**
 * Read-only Ops visibility into bookings - "approving a vehicle does not
 * verify the business" applies here too: no decision lives on this
 * screen, cancel/refund/dispute are a later phase.
 *
 * Phase 7 O3a: on v2 through the shared list frame (`review/QueueList`),
 * not from a canvas or preview screen. Same call and params as v1 plus the
 * API's own cursor for "Show more" (v1 showed only the first 25). The key
 * keeps v1's `["admin", "bookings", "list", status]` prefix. Declined,
 * Expired and Cancelled filters added (the API already takes them).
 */
export function Bookings(): JSX.Element {
  usePageTitle("Bookings");
  const [status, setStatus] = useState<BookingFilter>("");
  const list = useQueuePages(["admin", "bookings", "list", status], (cursor) => fetchBookings(bookingListParams(status, cursor)));
  return (
    <QueueList
      {...list.state}
      title="Bookings"
      lede="Every hire request, newest first. Read only: cancellations, refunds and disputes aren't handled from here yet."
      filters={BOOKING_FILTERS}
      filter={status}
      onFilter={setStatus}
      waitingFilter="requested"
      waitingBody="No booking requests are waiting on an owner to accept."
      allKey=""
      noun={BOOKING_NOUN}
      order="newest first"
      items={list.rows.map(bookingItem)}
      total={null}
    />
  );
}
