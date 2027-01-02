import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { INBOX_QUEUES } from "@cral/types/src/ops-access";
import { QueueList, type QueueListProps } from "../../components/console/review/QueueList.js";
import * as DriversQueue from "../../pages/drivers/Queue.js";
import * as OutletsQueue from "../../pages/outlets/Queue.js";
import * as PartsQueue from "../../pages/parts/Queue.js";
import * as SalesQueue from "../../pages/sales/Queue.js";
import * as VehiclesQueue from "../../pages/vehicles/Queue.js";
import * as RentersPage from "../../pages/Renters.js";
import type { DriverQueueRow } from "../drivers-api.js";
import type { PartsQueueRow } from "../parts-api.js";
import type { RenterQueueRow } from "../renters-api.js";
import type { SaleQueueRow } from "../sales-api.js";
import type { QueueRow } from "../vehicles-api.js";
import { renterFilterFrom } from "../renters-filter.js";
import {
  DRIVER_FILTERS,
  NOUNS,
  OUTLET_FILTERS,
  PART_FILTERS,
  PRODUCT_STATUS_VIEW,
  RENTER_FILTER_OPTIONS,
  RENTER_STATUS_VIEW,
  SALE_FILTERS,
  SALE_STATUS_VIEW,
  VEHICLE_BUCKET_LABEL,
  bucketFrom,
  countLine,
  driverItem,
  emptyView,
  joinPages,
  nextCursor,
  overdueView,
  partItem,
  renterItem,
  reviewNext,
  saleItem,
  showMoreView,
  vehicleItem,
  vehicleStatusView,
  type QueueItem,
} from "../queue-view.js";

/**
 * Phase 7 O2b: the Review lists' rules, the shared frame's markup, and
 * the exports v1 pages still import from the Queue files.
 */

type FrameProps = Extract<QueueListProps<string>, { filters: object }>;
const NOW = new Date("2026-12-10T12:00:00.000Z");
const BANNED = /[\u2013\u2014\u2026\u00b7\u2212]/;

/** Visible text: tags out, entities decoded. */
const text = (markup: string) =>
  markup
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

/** Every opening tag that has all the given attributes, in any order. */
const tagsWith = (markup: string, attrs: Record<string, string>) =>
  (markup.match(/<[a-z]+\b[^>]*>/g) ?? []).filter((tag) => Object.entries(attrs).every(([k, v]) => tag.includes(`${k}="${v}"`)));

describe("cursor pages", () => {
  it("follows next_cursor only while has_more", () => {
    expect(nextCursor({ has_more: true, next_cursor: "c2" })).toBe("c2");
    expect(nextCursor({ has_more: false, next_cursor: "c2" })).toBeUndefined();
    expect(nextCursor({ has_more: true, next_cursor: null })).toBeUndefined();
  });

  it("joins pages in order", () => {
    expect(joinPages([{ data: [1, 2] }, { data: [3] }])).toEqual([1, 2, 3]);
    expect(joinPages(undefined)).toEqual([]);
  });

  it("hides Show more with nothing more, turns it off offline and while loading", () => {
    expect(showMoreView({ hasMore: false, online: true, loading: false }).show).toBe(false);
    expect(showMoreView({ hasMore: true, online: true, loading: false })).toEqual({ show: true, disabled: false, note: null });
    expect(showMoreView({ hasMore: true, online: true, loading: true }).disabled).toBe(true);
    const offline = showMoreView({ hasMore: true, online: false, loading: false });
    expect(offline.disabled).toBe(true);
    expect(offline.note).toContain("offline");
  });
});

describe("countLine", () => {
  const base = { noun: NOUNS.driver, order: "oldest first" };

  it("says 'of' the API's total only while more pages exist", () => {
    expect(countLine({ ...base, shown: 100, total: 240, hasMore: true })).toBe("Showing 100 of 240 drivers, oldest first");
    expect(countLine({ ...base, shown: 240, total: 240, hasMore: false })).toBe("240 drivers, oldest first");
  });

  it("never claims a total it wasn't sent", () => {
    const words = countLine({ ...base, noun: NOUNS.vehicle, order: "newest first", shown: 25, total: null, hasMore: true });
    expect(words).toBe("Showing the first 25 cases, newest first. More to load.");
    expect(words).not.toMatch(/\bof\b/);
  });

  it("says the rows are yours under Only mine", () => {
    expect(countLine({ ...base, noun: NOUNS.vehicle, order: "newest first", shown: 3, total: null, hasMore: false, mine: true })).toBe(
      "3 cases assigned to you, newest first",
    );
  });

  it("counts the rows on screen once every page is in, and says one in the singular", () => {
    expect(countLine({ ...base, shown: 1, total: 3, hasMore: false })).toBe("1 driver, oldest first");
  });
});

describe("emptyView", () => {
  it("is Nothing waiting on the waiting filter, Nothing here elsewhere", () => {
    expect(emptyView({ filter: "open", waitingFilter: "open", filterLabel: "To review", noun: NOUNS.driver })).toEqual({
      kind: "clear",
      title: "Nothing waiting",
      body: "No drivers are waiting on a reviewer.",
    });
    const other = emptyView({ filter: "rejected", waitingFilter: "open", filterLabel: "Rejected", noun: NOUNS.driver });
    expect(other.kind).toBe("empty");
    expect(other.body).toBe("No drivers under Rejected.");
    expect(emptyView({ filter: "all", waitingFilter: "pending", filterLabel: "All", noun: NOUNS.renter }).body).toBe("No renters yet.");
    expect(emptyView({ filter: "approved", waitingFilter: "needs_review", filterLabel: "Approved", noun: NOUNS.vehicle, mine: true }).body).toBe(
      "No cases assigned to you under Approved.",
    );
  });
});

describe("filters and words", () => {
  it("keeps v1's filter keys, each labelled", () => {
    expect(DRIVER_FILTERS.map((f) => f.key)).toEqual(["open", "changes_sent", "approved", "rejected", "all"]);
    expect(OUTLET_FILTERS.map((f) => f.key)).toEqual(["open", "changes_sent", "approved", "rejected", "all"]);
    expect(PART_FILTERS.map((f) => f.key)).toEqual(["open", "changes_sent", "live", "rejected", "removed", "all"]);
    expect(SALE_FILTERS.map((f) => f.key)).toEqual(["open", "changes_sent", "live", "rejected", "closed", "all"]);
    for (const f of [...DRIVER_FILTERS, ...OUTLET_FILTERS, ...PART_FILTERS, ...SALE_FILTERS, ...RENTER_FILTER_OPTIONS]) {
      expect(f.label.length).toBeGreaterThan(0);
    }
  });

  it("keeps the Inbox's renters link opening on Pending", () => {
    const to = INBOX_QUEUES.find((q) => q.key === "renters")!.to;
    expect(renterFilterFrom(to.split("?")[1] ?? "")).toBe("pending");
    expect(RENTER_FILTER_OPTIONS.map((f) => f.key)).toContain("pending");
  });

  it("says With you only for the reader's own case, and never uses the paid tone", () => {
    expect(vehicleStatusView("review", true).label).toBe("With you");
    expect(vehicleStatusView("review", false).label).toBe("With a reviewer");
    expect(VEHICLE_BUCKET_LABEL.with_you).toBe("With a reviewer");
    const tones = [...Object.values(PRODUCT_STATUS_VIEW), ...Object.values(SALE_STATUS_VIEW), ...Object.values(RENTER_STATUS_VIEW)].map((s) => s.tone);
    expect(tones).not.toContain("boosted");
  });
});

const driver = (over: Partial<DriverQueueRow> = {}): DriverQueueRow => ({
  id: "drv_1",
  full_name: "Wanjiru Kamau",
  county: "Nairobi",
  status: "pending",
  merchant_id: "mer_1",
  merchant_name: "Acme Hire",
  merchant_approved: false,
  docs_accepted: 2,
  licence_expired: true,
  submitted_at: "2026-12-08T12:00:00.000Z",
  ...over,
});

const vehicle = (over: Partial<QueueRow> = {}): QueueRow => ({
  id: "veh_1",
  registration: "KDA 123A",
  title: "Toyota Axio",
  type: "car",
  year: "2016",
  county: "Nairobi",
  merchant_id: "mer_1",
  merchant_name: "Acme Hire",
  status: "pending",
  bucket: "needs_review",
  docs_accepted: 1,
  docs_total: 3,
  docs_has_issue: false,
  waiting_hours: 10,
  overdue: false,
  assignee_initials: null,
  assigned_to_me: false,
  submitted_at: "2026-12-10T02:00:00.000Z",
  ...over,
});

describe("row names", () => {
  it("names a driver row in full, flags from data only", () => {
    const item = driverItem(driver(), NOW);
    expect(item.to).toBe("/drivers/drv_1");
    expect(item.name).toBe(
      "Wanjiru Kamau, Nairobi, Sent 2 days ago, Merchant Acme Hire, Licence expired, Account not approved, 2 of 3 documents accepted, Needs review",
    );
    expect(driverItem(driver({ merchant_approved: true, licence_expired: false }), NOW).flags).toEqual([]);
  });

  it("names a part with its price in shillings and no commission", () => {
    const row: PartsQueueRow = {
      id: "prt_1",
      title: "Brake pads",
      category: "Brakes",
      condition: "used",
      price: { amount: 250000, currency: "KES" },
      status: "live",
      merchant_id: "mer_1",
      merchant_name: "Spares Ltd",
      merchant_approved_products: 4,
      assignee_name: null,
      open_reports: 1,
      submitted_at: null,
    };
    const item = partItem(row, NOW);
    expect(item.name).toBe("Brake pads, Brakes, Used, Seller Spares Ltd, 4 approved so far, 1 open report, KES 2,500, On sale");
    expect(item.name).not.toMatch(/%|commission/i);
  });

  it("names a sale and a renter", () => {
    const sale: SaleQueueRow = {
      id: "sal_1",
      ref: "S-261210-001",
      title: "Mazda Demio",
      registration: "KDB 456B",
      county: "Mombasa",
      asking_price: { amount: 85000000, currency: "KES" },
      status: "held",
      merchant_id: "mer_1",
      merchant_name: "Coast Cars",
      merchant_approved: true,
      assignee_name: "Akinyi",
      open_reports: 0,
      submitted_at: "2026-12-10T11:00:00.000Z",
    };
    expect(saleItem(sale, NOW).name).toBe(
      "Mazda Demio, S-261210-001, KDB 456B, Mombasa, Sent 1 hour ago, with Akinyi, Merchant Coast Cars, KES 850,000, On hold",
    );
    const renter: RenterQueueRow = { user_id: "usr_1", name: "Otieno", email: "o@example.com", phone: null, status: "pending", uploaded_at: "2026-12-09T12:00:00.000Z", member_since: "2026-11-01T00:00:00.000Z", holding_until: null };
    expect(renterItem(renter, NOW)).toMatchObject({ to: "/renters/usr_1", name: "Otieno, o@example.com, Uploaded 1 day ago, Pending" });
  });

  it("gives a vehicle its waiting words only while it waits on a reviewer", () => {
    const open = vehicleItem(vehicle({ waiting_hours: 50, overdue: true }), 2);
    expect(open.name).toContain("KDA 123A Toyota Axio");
    expect(open.name).toContain("Overdue, waiting 2d 2h");
    expect(open.flags.map((f) => f.words)).toContain("Overdue");
    const live = vehicleItem(vehicle({ status: "live", waiting_hours: 500 }), 2);
    expect(live.name).not.toContain("waiting");
    expect(live.status.label).toBe("Approved");
  });
});

describe("overdueView", () => {
  it("never counts a decided case, even one the API still flags overdue", () => {
    const decided = vehicle({ id: "d", status: "live", overdue: true, waiting_hours: 900 });
    expect(overdueView([decided], { hasMore: false, slaDays: 2 })).toBeNull();
    const open = vehicle({ id: "o", overdue: true, waiting_hours: 60 });
    expect(overdueView([decided, open], { hasMore: false, slaDays: 2 })).toEqual({
      words: "1 case is past the 2-day promise.",
      open: { id: "o", label: "Open the oldest" },
    });
  });

  it("counts only the rows shown, and says so while more pages exist", () => {
    const rows = [vehicle({ id: "a", overdue: true, waiting_hours: 60 }), vehicle({ id: "b", overdue: true, waiting_hours: 90 }), vehicle({ id: "c" })];
    expect(overdueView(rows, { hasMore: true, slaDays: 2 })).toEqual({
      words: "2 of the 3 cases shown are past the 2-day promise.",
      open: { id: "b", label: "Open the oldest shown" },
    });
    expect(overdueView(rows.slice(0, 1), { hasMore: false, slaDays: 2 })?.words).toBe("1 case is past the 2-day promise.");
    expect(overdueView([vehicle()], { hasMore: false, slaDays: 2 })).toBeNull();
  });
});

describe("vehicle buckets and Review next", () => {
  it("opens an unknown ?bucket= on Needs review", () => {
    expect(bucketFrom("with_you")).toBe("with_you");
    expect(bucketFrom("all")).toBe("all");
    expect(bucketFrom("nonsense")).toBe("needs_review");
    expect(bucketFrom(null)).toBe("needs_review");
  });

  it("picks the longest-waiting open case shown, never a decided one", () => {
    const rows = [
      vehicle({ id: "new", submitted_at: "2026-12-10T08:00:00.000Z" }),
      vehicle({ id: "decided", status: "live", submitted_at: "2026-11-01T08:00:00.000Z" }),
      vehicle({ id: "old", status: "review", submitted_at: "2026-12-07T08:00:00.000Z" }),
    ];
    expect(reviewNext(rows, "needs_review")?.id).toBe("old");
    expect(reviewNext(rows, "all")?.id).toBe("old");
  });

  it("offers none in a bucket of decided cases, or with no open row shown", () => {
    expect(reviewNext([vehicle()], "approved")).toBeNull();
    expect(reviewNext([vehicle()], "changes_sent")).toBeNull();
    expect(reviewNext([vehicle({ status: "rejected" })], "all")).toBeNull();
  });
});

const props = (over: Partial<FrameProps> = {}): FrameProps => ({
  online: true,
  loaded: true,
  error: false,
  refreshFailed: false,
  fetching: false,
  hasMore: false,
  loadingMore: false,
  moreFailed: false,
  onRetry: () => {},
  onShowMore: () => {},
  title: "Drivers",
  lede: "Drivers merchants list for hire.",
  filters: DRIVER_FILTERS,
  filter: "open",
  onFilter: () => {},
  waitingFilter: "open",
  noun: NOUNS.driver,
  order: "oldest first",
  items: [] as QueueItem[],
  total: null,
  ...over,
});

const render = (p: QueueListProps<string>) =>
  renderToStaticMarkup(createElement(MemoryRouter, null, createElement(QueueList<string>, p)) as ReactElement);

describe("QueueList", () => {
  const items = [driverItem(driver(), NOW), driverItem(driver({ id: "drv_2", full_name: "Juma Ali" }), NOW)];

  it("draws one h1, labelled pressed chips, and one named link per row", () => {
    const out = render(props({ items, total: 2 }));
    expect(out.match(/<h1\b/g)).toHaveLength(1);
    expect(tagsWith(out, { role: "group", "aria-label": "Filter drivers" })).toHaveLength(1);
    expect(tagsWith(out, { "aria-pressed": "true" })).toHaveLength(1);
    expect(tagsWith(out, { "aria-pressed": "false" })).toHaveLength(DRIVER_FILTERS.length - 1);
    const links = tagsWith(out, { href: "/drivers/drv_1" });
    expect(links).toHaveLength(1);
    expect(links[0]).toContain(`aria-label="${items[0]!.name}"`);
    expect(tagsWith(out, { href: "/drivers/drv_2" })).toHaveLength(1);
    expect(text(out)).toContain("2 drivers, oldest first");
    expect(text(out)).not.toContain("Show more");
    expect(out).not.toMatch(BANNED);
  });

  it("offers Show more with the API's total while more pages exist, off offline", () => {
    const on = render(props({ items, total: 140, hasMore: true }));
    expect(text(on)).toContain("Showing 2 of 140 drivers, oldest first");
    expect(text(on)).toContain("Show more");
    const busy = render(props({ items, total: 140, hasMore: true, fetching: true }));
    expect(tagsWith(busy, { disabled: "" }).some((t) => t.startsWith("<button") && t.includes("cr-btn--secondary"))).toBe(true);
    const off = render(props({ items, total: 140, hasMore: true, online: false }));
    expect(text(off)).toContain("You're offline. Show more is off until you're back.");
    expect(tagsWith(off, { disabled: "" }).some((t) => t.startsWith("<button"))).toBe(true);
    expect(text(off)).toContain("You're offline. This may be out of date.");
  });

  it("says when the next page failed, in one alert", () => {
    const out = render(props({ items, total: 140, hasMore: true, moreFailed: true }));
    expect(tagsWith(out, { role: "alert" })).toHaveLength(1);
    expect(text(out)).toContain("The next page didn't load.");
  });

  it("shows the loading, error, offline and empty states", () => {
    expect(tagsWith(render(props({ loaded: false })), { "aria-busy": "true" })).toHaveLength(1);
    expect(text(render(props({ loaded: false, error: true })))).toContain("Try again");
    expect(text(render(props({ loaded: false, online: false })))).toContain("You're offline");
    expect(text(render(props()))).toContain("Nothing waiting");
    expect(text(render(props({ filter: "rejected" })))).toContain("No drivers under Rejected.");
  });

  it("draws sub-page links and a chip count only when given", () => {
    const out = render(
      props({
        links: [{ to: "/parts/reviews", label: "Reviews" }],
        filters: [{ key: "open", label: "To review", count: 4 }],
      }),
    );
    expect(tagsWith(out, { href: "/parts/reviews" })).toHaveLength(1);
    expect(tagsWith(out, { "aria-label": "More in Drivers" })).toHaveLength(1);
    expect(text(out)).toContain("To review 4");
  });
});

describe("exports v1 pages still import", () => {
  it("keeps every Queue file's export until its importers move", () => {
    expect(typeof DriversQueue.Queue).toBe("function");
    // O5b: the merchant file is on v2, so nothing imports DRIVER_STATUS any more.
    expect("DRIVER_STATUS" in DriversQueue).toBe(false);
    // O2c: the outlet case is on v2, so nothing imports OUTLET_STATUS any more.
    expect("OUTLET_STATUS" in OutletsQueue).toBe(false);
    // O2c2: the parts case, reports and reviews are on v2, so nothing imports PRODUCT_STATUS any more.
    expect("PRODUCT_STATUS" in PartsQueue).toBe(false);
    // O2d2: every sales page is on v2, so nothing imports SALE_STATUS or S from sales/Queue any more.
    expect("SALE_STATUS" in SalesQueue).toBe(false);
    expect("S" in SalesQueue).toBe(false);
    // O3c: parts orders is on v2, so nothing imports S from parts/Queue any more.
    expect("S" in PartsQueue).toBe(false);
    expect(typeof OutletsQueue.Queue).toBe("function");
    expect(typeof PartsQueue.Queue).toBe("function");
    expect(typeof SalesQueue.Queue).toBe("function");
    expect(typeof VehiclesQueue.Queue).toBe("function");
    expect(typeof RentersPage.Renters).toBe("function");
  });
});
