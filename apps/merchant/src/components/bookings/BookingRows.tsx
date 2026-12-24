import { formatKes } from "@cral/ui/v2";
import { ListTable, StatusPill, type ListColumn } from "@/components/list/ListTable";
import { Badge } from "@/components/ui/badge";
import type { BookingSummary } from "../../lib/bookings-api.js";
import { bookingStatus, dateSpan, rowSubject } from "../../lib/booking-view.js";

/**
 * The merchant's bookings as the list table, props only so they render in
 * a node test. Money is the API's net "You keep" in shillings; a quote
 * request has no price yet, so it says so instead of a zero.
 */
const unpriced = (b: BookingSummary) => b.status === "quote_requested";
const pill = (b: BookingSummary) => <StatusPill {...bookingStatus(b.status)} />;

const COLUMNS: ListColumn<BookingSummary>[] = [
  {
    id: "hirer",
    header: "Hirer",
    width: 21,
    title: (b) => b.hirer_name,
    cell: (b) => (
      <>
        {b.hirer_name}
        {b.hirer_is_corporate && (
          <Badge variant="outline" className="ml-2">
            Company
          </Badge>
        )}
      </>
    ),
  },
  { id: "what", header: "Booked", width: 26, title: rowSubject, cell: rowSubject },
  { id: "dates", header: "Dates", width: 15, cell: (b) => dateSpan(b.pickup_at, b.dropoff_at) },
  { id: "ref", header: "Ref", width: 11, quiet: true, cell: (b) => b.ref },
  { id: "status", header: "Status", width: 14, cell: pill },
  { id: "keep", header: "You keep", width: 13, right: true, strong: true, cell: (b) => (unpriced(b) ? "Price it" : formatKes(b.merchant_net.amount)) },
];

export function BookingRows({ rows, label = "Bookings" }: { rows: BookingSummary[]; label?: string }): JSX.Element {
  return (
    <ListTable
      label={label}
      columns={COLUMNS}
      rows={rows}
      rowKey={(b) => b.id}
      href={(b) => `/bookings/${b.id}`}
      phone={(b) => ({
        title: b.hirer_name,
        sub: rowSubject(b),
        extra: [dateSpan(b.pickup_at, b.dropoff_at), b.ref, b.hirer_is_corporate ? "Company" : null].filter(Boolean).join(" - "),
        money: unpriced(b) ? "Price it" : formatKes(b.merchant_net.amount),
        moneyNote: unpriced(b) ? "you set the price" : "you keep",
        badge: pill(b),
      })}
    />
  );
}
