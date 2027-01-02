import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { formatKes } from "@cral/ui/v2";
import adminBookingsRoutes from "../../../../api/src/modules/admin-bookings/routes.ts?raw";
import bookingsPage from "../../pages/Bookings.tsx?raw";
import bookingDetailPage from "../../pages/BookingDetail.tsx?raw";
import bookingsApiSrc from "../bookings-api.ts?raw";
import ordersViewSrc from "../orders-view.ts?raw";
import orderPartsSrc from "../../components/console/review/OrderParts.tsx?raw";
import { ApiClientError } from "../api.js";
import type { AdminBookingDetail, AdminBookingStatus, AdminBookingSummary } from "../bookings-api.js";
import {
  BOOKING_FILTERS,
  BOOKING_NOUN,
  BOOKING_STATUS_VIEW,
  bookingClosed,
  bookingDaysWords,
  bookingHireRows,
  bookingItem,
  bookingListParams,
  splitVehicleLabel,
  bookingMoneyFoot,
  bookingMoneyRows,
  bookingNextWords,
  bookingPaymentWords,
  bookingPeopleRows,
  bookingTimeline,
  codeWords,
  loadWords,
  quoteWords,
} from "../orders-view.js";
import { emptyView } from "../queue-view.js";
import { openLinks } from "../../components/console/ops-menu.js";
import { QueueList, type QueueListProps } from "../../components/console/review/QueueList.js";
import { CaseLoadState } from "../../components/console/review/CaseParts.js";
import { FactSection } from "../../components/console/review/OrderParts.js";

/**
 * Phase 7 O3a: Ops Bookings (list and detail) on v2. Pins the status
 * words and filters against the API's enum, the list call exactly as v1
 * plus the cursor, the detail's rows (v1's fields and conditions, Nairobi
 * dates), money only from the API's fields and labelled by status (no
 * "nets" or "paid" on a booking that ended without a hire), no
 * percentage or deposit, role scoping unchanged, and the renders.
 */

type FrameProps = Extract<QueueListProps<string>, { filters: object }>;
// eslint-disable-next-line no-control-regex -- the test bans control bytes on purpose
const BANNED = /[\u2013\u2014\u2026\u00b7\u2212\u2192\u0000-\u0008\u000b\u000c\u000e-\u001f]/;
const flat = (src: string) => src.replace(/\s+/g, "").replace(/,([\])}])/g, "$1");
const html = (el: ReactElement) => renderToStaticMarkup(createElement(MemoryRouter, null, el) as ReactElement);
const text = (markup: string) =>
  markup
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");

const STATUSES: AdminBookingStatus[] = [
  "requested",
  "quote_requested",
  "quoted",
  "confirmed",
  "active",
  "completed",
  "declined",
  "expired",
  "cancelled",
];

const summary = (over: Partial<AdminBookingSummary> = {}): AdminBookingSummary => ({
  id: "bkg_1",
  ref: "H-4821",
  flagged: false,
  status: "confirmed",
  type: "self_drive",
  pickup_at: "2026-12-04T22:30:00.000Z",
  dropoff_at: "2026-12-08T07:00:00.000Z",
  gross: { amount: 1_250_050, currency: "KES" },
  hirer_name: "Wanjiru Kamau",
  merchant_name: "Kilimani Motors",
  vehicle_name: "Toyota Axio",
  registration: "KDA 123A",
  driver_name: null,
  vehicle_label: "Toyota Axio 2016",
  created_at: "2026-12-01T09:00:00.000Z",
  ...over,
});

const detail = (over: Partial<AdminBookingDetail> = {}): AdminBookingDetail => ({
  ...summary(),
  merchant_name: "Kilimani Motors",
  hirer_id: "usr_1",
  hirer_email: "wanjiru@example.com",
  hirer_phone: "+254700000001",
  hirer_documents: [
    { kind: "national_id", state: "ok" },
    { kind: "driving_licence", state: "pending" },
  ],
  hirer_id_verified: false,
  merchant_id: "mer_1",
  merchant_phone: "+254700000002",
  merchant_email: "kilimani@example.test",
  vehicle: null,
  driver: null,
  hire_car_details: null,
  linked_booking: null,
  rate_unit: "day",
  rate_quantity: 3,
  deposit: { amount: 0, currency: "KES" },
  deposit_release_at: null,
  deposit_released: false,
  cancellation_fee: null,
  refund: null,
  payout: { method: "mpesa", detail: "+254700000002", account_name: "Kilimani Motors" },
  decline_note: null,
  rating_open_until: null,
  handovers: [],
  condition_photos: [],
  notes: [],
  flag: null,
  can_resend_driver_sms: false,
  vehicle_id: "veh_1",
  driver_id: null,
  pickup_location: "Yaya Centre",
  dropoff_location: "Mombasa Road depot",
  route: null,
  cargo: null,
  quote: null,
  note_from_hirer: null,
  commission: { amount: 187_507, currency: "KES" },
  merchant_net: { amount: 1_062_543, currency: "KES" },
  payment_status: "success",
  response_due_at: null,
  decline_reason_code: null,
  cancel_reason: null,
  hold: null,
  close_reason: null,
  returned_at: null,
  ...over,
});

const labels = (rows: Array<{ label: string }>) => rows.map((r) => r.label);
const valueOf = (rows: Array<{ label: string; value: string }>, label: string) => rows.find((r) => r.label === label)?.value;

describe("booking filters and status words", () => {
  const apiEnum = (/status:\s*z\.enum\(\[([^\]]+)\]\)/.exec(adminBookingsRoutes)?.[1] ?? "").match(/"([a-z_]+)"/g)?.map((s) => s.slice(1, -1));

  it("offer every status the API takes, plus All (\"\")", () => {
    // The Portal list (2026-12-16) filters by tab, each a group of statuses.
    expect(apiEnum).toEqual(["all", "pending", "confirmed", "on_hire", "completed", "cancelled"]);
    expect(BOOKING_FILTERS.map((f) => f.key)).toEqual(["", ...STATUSES]);
  });

  it("keep v1's labels and add Declined, Expired and Cancelled", () => {
    expect(BOOKING_FILTERS.map((f) => f.label)).toEqual([
      "All",
      "Waiting",
      "Needs a price",
      "Quote sent",
      "Confirmed",
      "On hire",
      "Completed",
      "Declined",
      "Expired",
      "Cancelled",
    ]);
  });

  it("name every status in sentence case, never the paid boosted tone", () => {
    expect(Object.keys(BOOKING_STATUS_VIEW).sort()).toEqual([...STATUSES].sort());
    for (const s of STATUSES) {
      const v = BOOKING_STATUS_VIEW[s];
      expect(v.label.charAt(0)).toBe(v.label.charAt(0).toUpperCase());
      expect(v.label.slice(1)).toBe(v.label.slice(1).toLowerCase());
      expect(v.tone).not.toBe("boosted");
    }
  });

  it("treat declined, expired and cancelled as ended without a hire", () => {
    expect(STATUSES.filter(bookingClosed)).toEqual(["declined", "expired", "cancelled"]);
  });
});

describe("the list call", () => {
  it("sends status only when a filter is picked, as v1, plus the cursor", () => {
    expect(bookingListParams("")).toEqual({});
    expect(bookingListParams("declined")).toEqual({ status: "declined" });
    expect(bookingListParams("", "cur_9")).toEqual({ cursor: "cur_9" });
    expect(bookingListParams("active", "cur_9")).toEqual({ status: "active", cursor: "cur_9" });
  });

  it("sends the search only once it is 2+ characters, trimmed", () => {
    expect(bookingListParams("", undefined, "k")).toEqual({});
    expect(bookingListParams("", undefined, "  KDL ")).toEqual({ q: "KDL" });
    expect(bookingListParams("active", "cur_9", "CB-1")).toEqual({ status: "active", q: "CB-1", cursor: "cur_9" });
  });

  it("keeps v1's key prefix, endpoint and query building", () => {
    expect(flat(bookingsPage)).toContain('key:["admin","bookings","list"]');
    expect(flat(bookingsPage)).toContain("...(after?{cursor:after}:{}),pageSize:size");
    expect(flat(bookingsApiSrc)).toContain('for(constkeyof["status","q","pickupFrom","pickupTo","requestedFrom","requestedTo","sort","dir","cursor"]asconst)');
    expect(flat(bookingsApiSrc)).toContain('if(params.pageSize)q.set("pageSize",String(params.pageSize));');
    expect(flat(bookingsApiSrc)).toContain("apiGet<AdminBookingsResponse>(`/admin/bookings${qs?`?${qs}`:\"\"}`)");
  });

  it("keeps the detail's call and key", () => {
    expect(flat(bookingDetailPage)).toContain('queryKey:["admin","bookings",id]');
    expect(flat(bookingDetailPage)).toContain("queryFn:()=>fetchBookingDetail(id!)");
    expect(flat(bookingsApiSrc)).toContain("apiGet<AdminBookingDetail>(`/admin/bookings/${id}`)");
  });

  it("empty words: All has none yet, Waiting waits on an owner", () => {
    const noun = BOOKING_NOUN;
    expect(emptyView({ filter: "", waitingFilter: "requested", filterLabel: "All", noun, allKey: "" }).body).toBe("No bookings yet.");
    expect(
      emptyView({ filter: "requested", waitingFilter: "requested", filterLabel: "Waiting", noun, allKey: "", waitingBody: "No booking requests are waiting on an owner to accept." }),
    ).toEqual({ kind: "clear", title: "Nothing waiting", body: "No booking requests are waiting on an owner to accept." });
    expect(emptyView({ filter: "expired", waitingFilter: "requested", filterLabel: "Expired", noun, allKey: "" }).body).toBe("No bookings under Expired.");
  });
});

describe("the table's vehicle cell", () => {
  it("puts the registration, or the driver words, on a second line", () => {
    expect(splitVehicleLabel("Toyota Axio 2019 (KDA 1EY4YN)")).toEqual({ name: "Toyota Axio 2019", detail: "KDA 1EY4YN" });
    expect(splitVehicleLabel("Toyota Axio 2019 (KDA 1EY4YN) with driver Juma")).toEqual({ name: "Toyota Axio 2019", detail: "KDA 1EY4YN, with driver Juma" });
    expect(splitVehicleLabel("Driver Juma (renter's own car)")).toEqual({ name: "Driver Juma", detail: "renter's own car" });
    expect(splitVehicleLabel("(vehicle no longer on file)")).toEqual({ name: "(vehicle no longer on file)", detail: null });
  });
});

describe("booking rows", () => {
  it("name the ref, car, renter, owner, Nairobi days and status in the link", () => {
    const item = bookingItem(summary());
    expect(item.to).toBe("/bookings/bkg_1");
    expect(item.reg).toBe("H-4821");
    expect(item.name).toBe("H-4821 Toyota Axio 2016, Renter Wanjiru Kamau, Owner Kilimani Motors, 5 Dec to 8 Dec, Confirmed");
  });

  it("use Nairobi days, not the browser's zone", () => {
    expect(bookingDaysWords({ pickup_at: "2026-12-04T21:00:00.000Z", dropoff_at: "2026-12-07T20:59:00.000Z" })).toBe("5 Dec to 7 Dec");
  });

  it("carry no money, percentage or deposit", () => {
    const name = bookingItem(summary()).name;
    expect(name).not.toMatch(/KES|%|deposit/i);
  });
});

describe("booking detail rows", () => {
  it("show v1's fields, drop-off only on a route, quote and load only when sent", () => {
    expect(labels(bookingHireRows(detail()))).toEqual(["Status", "Dates", "Pickup location"]);
    const truck = detail({
      route: { from: "Nairobi", from_county: "Nairobi", to: "Mombasa", to_county: "Mombasa" },
      cargo: { description: "Cement", kg: 2460 },
      quote: { amount: { amount: 4_500_050, currency: "KES" }, note: "Fuel included", quoted_at: "2026-12-01T09:00:00.000Z", expires_at: "2026-12-02T09:00:00.000Z" },
      note_from_hirer: "Two drops",
      response_due_at: "2026-12-01T12:00:00.000Z",
      decline_reason_code: "not_available",
      cancel_reason: "Plans changed",
      returned_at: "2026-12-08T08:15:00.000Z",
    });
    const rows = bookingHireRows(truck);
    expect(labels(rows)).toEqual([
      "Status",
      "Dates",
      "Pickup location",
      "Drop-off location",
      "Owner's quote",
      "Load",
      "Renter's note",
      "Response due",
      "Decline reason",
      "Cancel reason",
      "Returned",
    ]);
    expect(valueOf(rows, "Dates")).toBe("5 Dec 2026 to 8 Dec 2026");
    expect(valueOf(rows, "Owner's quote")).toBe(`${formatKes(4_500_050)}, "Fuel included", held until 2 Dec 2026, 12:00`);
    expect(valueOf(rows, "Load")).toBe("Cement, about 2.5 t");
    expect(valueOf(rows, "Decline reason")).toBe("Not available");
    expect(valueOf(rows, "Returned")).toBe("8 Dec 2026, 11:15");
  });

  it("keep v1's load and quote words for odd inputs", () => {
    expect(loadWords({ description: "Sand", kg: null })).toBe("Sand");
    expect(loadWords({ description: "Steel", kg: 1000 })).toBe("Steel, about 1 t");
    expect(quoteWords({ amount: { amount: 0, currency: "KES" }, note: null, quoted_at: "x", expires_at: null })).toBe("KES 0");
    expect(codeWords("vehicle_unavailable")).toBe("Vehicle unavailable");
  });

  it("say Renter ID verified only from the API's hirer_id_verified", () => {
    expect(valueOf(bookingPeopleRows(detail()), "Renter ID verified")).toBe("Not yet");
    expect(valueOf(bookingPeopleRows(detail({ hirer_id_verified: true })), "Renter ID verified")).toBe("Yes, both documents accepted");
  });
});

describe("the hold (HS5)", () => {
  const due = "2027-01-07T15:40:00.000Z";
  it("says what the dates wait on, and until when", () => {
    const papers = detail({ hold: { step: "papers", due_at: due } });
    const pay = detail({ hold: { step: "pay", due_at: due } });
    expect(bookingNextWords(papers)).toMatch(/^Papers to clear by .*18:40, or the dates are released$/);
    expect(bookingNextWords(pay)).toMatch(/^Renter to pay by .*18:40, or the dates are released$/);
    expect(labels(bookingHireRows(papers))).toContain("Papers due");
    expect(labels(bookingHireRows(pay))).toContain("Payment due");
    expect(labels(bookingHireRows(detail()))).not.toContain("Payment due");
  });
  it("says why it was released, and when another renter took the dates", () => {
    const end = (over: Partial<AdminBookingDetail>) => bookingTimeline(detail(over)).at(-1);
    expect(end({ status: "expired", close_reason: "not_paid", response_due_at: due })).toMatchObject({ label: "Released, not paid in time", at: null });
    expect(end({ status: "expired", close_reason: "papers_not_cleared" })?.label).toBe("Released, papers not cleared in time");
    expect(end({ status: "expired" })?.label).toBe("Expired, no answer in time");
    expect(end({ status: "declined", decline_reason_code: "dates_taken" })).toMatchObject({
      label: "Declined, dates taken",
      note: "Another renter paid for these dates first",
    });
    expect(codeWords("dates_taken")).toBe("Another renter paid for these dates first");
  });
});

describe("booking money", () => {
  it("shows the API's own figures with cents, the commission in shillings only", () => {
    const rows = bookingMoneyRows(detail({ status: "completed" }));
    expect(rows).toEqual([
      { label: "Gross", value: formatKes(1_250_050) },
      { label: "Commission (Ops only)", value: formatKes(187_507) },
      { label: "Owner nets", value: formatKes(1_062_543) },
      { label: "Payment", value: "Paid" },
    ]);
    expect(formatKes(1_250_050)).toBe("KES 12,500.50");
  });

  // What the API writes on close (bookings/service.ts): decline, expiry and
  // an owner's cancel before pick-up zero the commission and the owner's
  // share; an owner's late cancel writes the 25% late-fee split; a renter's
  // cancel keeps the booked figures.
  const zeroed = { commission: { amount: 0, currency: "KES" }, merchant_net: { amount: 0, currency: "KES" } };
  const lateFee = { commission: { amount: 46_877, currency: "KES" }, merchant_net: { amount: 265_636, currency: "KES" } };
  const closedCases: Array<[string, Partial<AdminBookingDetail>]> = [
    ["declined, zeroed", { status: "declined", ...zeroed }],
    ["expired, zeroed", { status: "expired", payment_status: "none", ...zeroed }],
    ["owner cancel before pick-up, zeroed", { status: "cancelled", ...zeroed, cancel_reason: "Car in the garage" }],
    ["owner late cancel, late-fee split", { status: "cancelled", ...lateFee, cancel_reason: "Owner pulled out" }],
    ["renter cancel, booked figures", { status: "cancelled", cancel_reason: "Plans changed" }],
  ];

  it("labels a closed booking's figures as on record, each the API's own, no amount changed", () => {
    for (const [, over] of closedCases) {
      const b = detail(over);
      expect(bookingMoneyRows(b).slice(0, 3)).toEqual([
        { label: "Gross, as booked", value: formatKes(b.gross.amount) },
        { label: "Commission on record (Ops only)", value: formatKes(b.commission.amount) },
        { label: "Owner's share on record", value: formatKes(b.merchant_net.amount) },
      ]);
      expect(bookingMoneyFoot(b.status)).toBe("A closed booking shows what it records after closing.");
    }
    expect(bookingMoneyRows(detail(closedCases[0]![1]))[2]!.value).toBe("KES 0");
    expect(bookingMoneyRows(detail(closedCases[3]![1]))[2]!.value).toBe("KES 2,656.36");
    expect(bookingMoneyFoot("completed")).toBeUndefined();
    expect(bookingMoneyFoot("active")).toBeUndefined();
  });

  it("no nets, keep, paid or would-have words once a booking ended without a hire", () => {
    for (const [, over] of closedCases) {
      for (const payment_status of ["none", "pending", "success", "failed", "cancelled"] as const) {
        const words = bookingMoneyRows(detail({ ...over, payment_status }))
          .map((r) => `${r.label} ${r.value}`)
          .join(" | ");
        expect(words).not.toMatch(/\bnets\b|\bkeeps?\b|\bpaid\b|would have/i);
      }
    }
  });

  it("says how each closed booking ended on a payment that went through", () => {
    expect(bookingPaymentWords({ status: "cancelled", payment_status: "success" })).toBe(
      "The M-Pesa payment went through, then the booking was cancelled. Refunds aren't shown here.",
    );
    expect(bookingPaymentWords({ status: "declined", payment_status: "success" })).toBe(
      "The M-Pesa payment went through, then the booking was declined. Refunds aren't shown here.",
    );
    expect(bookingPaymentWords({ status: "expired", payment_status: "success" })).toBe(
      "The M-Pesa payment went through, then the booking expired. Refunds aren't shown here.",
    );
  });

  it("keeps v1's payment words while the booking is live", () => {
    expect(bookingPaymentWords({ status: "active", payment_status: "success" })).toBe("Paid");
    expect(bookingPaymentWords({ status: "confirmed", payment_status: "none" })).toBe("No payment rail used for this booking");
    expect(bookingPaymentWords({ status: "confirmed", payment_status: "pending" })).toBe("STK prompt sent, waiting for the M-Pesa result");
  });

  it("never prints a percentage or a deposit, and sums nothing", () => {
    for (const status of STATUSES) {
      const all = [...bookingHireRows(detail({ status })), ...bookingPeopleRows(detail({ status })), ...bookingMoneyRows(detail({ status }))];
      expect(all.map((r) => `${r.label} ${r.value}`).join(" ")).not.toMatch(/%|deposit/i);
    }
    // The Ops detail page shows the deposit on purpose (2026-12-17, owner's call): it is the one
    // place that may. The list and the shared view never touch it, and nothing computes money.
    for (const src of [ordersViewSrc, bookingsPage]) {
      expect(src).not.toMatch(/\.deposit|deposit_|COMMISSION_RATE|\.reduce\(|\/\s*100\b/);
    }
    expect(bookingDetailPage).not.toMatch(/COMMISSION_RATE|\.reduce\(|\/\s*100\b/);
    expect(bookingDetailPage).toContain("The owner never sees the deposit");
  });
});

describe("role scoping (unchanged)", () => {
  const links = (role: "admin_finance" | "admin_support" | "admin_reviewer", queues: string[]) =>
    openLinks({ role, assigned_queues: queues }).map((l) => l.to);

  it("finance sees neither Bookings nor Services", () => {
    const l = links("admin_finance", []);
    expect(l).not.toContain("/bookings");
    expect(l).not.toContain("/services");
  });

  it("support sees Bookings only with the bookings queue", () => {
    expect(links("admin_support", ["bookings"])).toContain("/bookings");
    expect(links("admin_support", [])).not.toContain("/bookings");
    expect(links("admin_reviewer", ["bookings"])).not.toContain("/bookings");
  });
});

const listProps = (over: Partial<FrameProps> = {}): FrameProps => ({
  online: true,
  loaded: true,
  error: false,
  refreshFailed: false,
  fetching: false,
  hasMore: true,
  loadingMore: false,
  moreFailed: false,
  onRetry: () => {},
  onShowMore: () => {},
  title: "Bookings",
  lede: "Every hire request, newest first.",
  filters: BOOKING_FILTERS,
  filter: "",
  onFilter: () => {},
  waitingFilter: "requested",
  waitingBody: "No booking requests are waiting on an owner to accept.",
  allKey: "",
  noun: BOOKING_NOUN,
  order: "newest first",
  items: [bookingItem(summary()), bookingItem(summary({ id: "bkg_2", ref: "H-4822", status: "cancelled" }))],
  total: null,
  ...over,
});

/** The opening tag of the button whose text starts with `label`. */
const buttonTag = (markup: string, label: string): string => {
  const at = markup.indexOf(`>${label}<`);
  if (at < 0) return "";
  const start = markup.lastIndexOf("<button", at);
  return start < 0 ? "" : markup.slice(start, markup.indexOf(">", start) + 1);
};

describe("Bookings list render", () => {
  it("draws one h1, every filter as a labelled chip, one named link per row, Show more", () => {
    const out = html(createElement(QueueList<string>, listProps()));
    expect(out.match(/<h1\b/g)).toHaveLength(1);
    expect(out).toContain('aria-label="Filter bookings"');
    expect(out.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(out.match(/aria-pressed="false"/g)).toHaveLength(BOOKING_FILTERS.length - 1);
    for (const f of ["Declined", "Expired", "Cancelled"]) expect(text(out)).toContain(f);
    expect(out.match(/href="\/bookings\/bkg_1"/g)).toHaveLength(1);
    expect(out.match(/href="\/bookings\/bkg_2"/g)).toHaveLength(1);
    expect(text(out)).toContain("Showing the first 2 bookings, newest first. More to load.");
    const more = buttonTag(out, "Show more");
    expect(more).toMatch(/^<button /);
    expect(more).not.toMatch(/\sdisabled=""/);
    expect(out).not.toMatch(BANNED);
  });

  it("turns Show more off offline, with one line", () => {
    const out = html(createElement(QueueList<string>, listProps({ online: false })));
    expect(buttonTag(out, "Show more")).toMatch(/^<button [^>]*\sdisabled=""/);
    expect(text(out)).toContain("You're offline. Show more is off until you're back.");
  });

  it("says Nothing waiting on an empty Waiting, and No bookings yet on an empty All", () => {
    const waiting = text(html(createElement(QueueList<string>, listProps({ filter: "requested", items: [], hasMore: false }))));
    expect(waiting).toContain("Nothing waiting");
    expect(waiting).toContain("No booking requests are waiting on an owner to accept.");
    const all = text(html(createElement(QueueList<string>, listProps({ items: [], hasMore: false }))));
    expect(all).toContain("No bookings yet.");
  });

  it("shows the error and offline states before anything loaded", () => {
    expect(html(createElement(QueueList<string>, listProps({ loaded: false, error: true, items: [] })))).toMatch(/Try again/);
    expect(text(html(createElement(QueueList<string>, listProps({ loaded: false, online: false, items: [] }))))).toMatch(/offline/i);
  });
});

describe("Booking detail render", () => {
  it("a 404 says it isn't on file, with a way back and one h1", () => {
    const out = html(
      createElement(CaseLoadState, {
        heading: "Booking",
        backTo: "/bookings",
        backLabel: "Back to bookings",
        missingTitle: "That isn't on file",
        missing: "No booking has this link. It may have been mistyped.",
        error: new ApiClientError(404, "booking_not_found", "No such booking."),
        isError: true,
        online: true,
        onRetry: () => {},
      }),
    );
    expect(text(out)).toContain("That isn't on file");
    expect(out.match(/href="\/bookings"/g)?.length).toBeGreaterThanOrEqual(1);
    expect(out.match(/<h1\b/g)).toHaveLength(1);
  });

  it("a fact section is an h2 over a dl, values as the rules wrote them", () => {
    const b = detail({ status: "cancelled", commission: { amount: 0, currency: "KES" }, merchant_net: { amount: 0, currency: "KES" } });
    const out = html(createElement(FactSection, { id: "money", title: "Money", rows: bookingMoneyRows(b), foot: bookingMoneyFoot(b.status) }));
    expect(out).toContain('aria-labelledby="money-h"');
    expect(out).toMatch(/<h2 id="money-h"[^>]*>Money<\/h2>/);
    expect(out.match(/<dt>/g)).toHaveLength(4);
    expect(text(out)).toContain("Owner's share on record");
    expect(text(out)).toContain("A closed booking shows what it records after closing.");
    expect(text(out)).not.toMatch(/\bpaid\b/i);
    expect(out).not.toMatch(BANNED);
  });

  it("the page reads only, with no action buttons", () => {
    expect(bookingDetailPage).not.toMatch(/useMutation|<Button\b/);  });
});

describe("copy", () => {
  it("has no banned characters or control bytes in the O3a files", () => {
    for (const src of [ordersViewSrc, orderPartsSrc, bookingsPage, bookingDetailPage]) {
      expect(src).not.toMatch(BANNED);
    }
  });
});
