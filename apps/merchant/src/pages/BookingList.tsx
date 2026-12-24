import { useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ListPage, showing } from "@/components/list/ListPage";
import { BOOKING_FILTER_ORDER, bookingFilterLabel } from "../components/portal/status.js";
import { BookingRows } from "../components/bookings/BookingRows.js";
import { useBookingPages, type BookingFilter } from "../lib/bookings-api.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { useOffering } from "../lib/use-offering.js";

const FILTERS = new Set<string>(BOOKING_FILTER_ORDER);

/**
 * `/bookings` on v2 (Phase 7 M2): "Jobs" for a merchant who offers only
 * drivers. Filters with the API's whole-set counts, rows as links, every
 * page through the API's cursor. The old "Return today" and
 * requests banners went: Today carries the next handover and what's
 * waiting. The
 * list look is the admin Portal's (`components/list`).
 */
export function BookingList(): JSX.Element {
  const { driverOnly, fleet } = useOffering();
  const word = driverOnly ? "Jobs" : "Bookings";
  usePageTitle(word);
  // Today links here with ?filter=requests|upcoming; only a known filter is taken.
  const [params] = useSearchParams();
  const asked = params.get("filter");
  const [filter, setFilter] = useState<BookingFilter>(asked && FILTERS.has(asked) ? (asked as BookingFilter) : "all");
  const q = useBookingPages(filter);

  // Keep the last whole-set counts while a new filter's first page loads, so the chips don't blank.
  const lastCounts = useRef(q.data?.pages[0]?.counts);
  if (q.data?.pages[0]) lastCounts.current = q.data.pages[0].counts;
  const counts = lastCounts.current;
  const rows = q.data?.pages.flatMap((p) => p.data) ?? [];

  const noun = word.toLowerCase();
  return (
    <ListPage
      title={word}
      lede={`Hirers pay CRAL upfront. Your payout clears 24 hours after ${driverOnly ? "each job is done" : `you get the ${fleet.one} back`}.`}
      filters={{
        label: `Filter ${noun}`,
        value: filter,
        onChange: setFilter,
        options: BOOKING_FILTER_ORDER.map((f) => ({ key: f, label: bookingFilterLabel(f), count: counts?.[f] })),
      }}
      q={q}
      count={rows.length}
      noun={noun}
      empty={
        filter === "all"
          ? { title: `No ${noun} yet`, body: `Requests show up here once a hirer books one of your ${driverOnly ? "drivers" : fleet.many}.` }
          : { title: `Nothing in ${bookingFilterLabel(filter).toLowerCase()}`, body: `${word} show up here once they match this filter.`, filtered: true }
      }
      foot={`${showing(rows.length, counts?.[filter], noun)}. Requests expire after 12 hours if you don't answer.`}
    >
      <BookingRows rows={rows} label={word} />
    </ListPage>
  );
}
