import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { TodayView, needRows, type TodayViewProps } from "../../components/today/TodayView.js";
import type { DashboardNextHandover } from "../dashboard-api.js";
import { fixList, handoverAction, handoverIsToday, handoverParam, primaryAction, waitingList, whenWords, type FixInput } from "../today.js";

/**
 * Phase 7 M1, the merchant's Today: the pickup button reaches the booking's
 * own code check, only real counts become rows, one primary action, and the
 * page never renders a commission percentage or a hirer's deposit.
 */

const TODAY = "2026-12-07"; // Nairobi day; Nairobi is UTC+3.

const handover = (over: Partial<DashboardNextHandover> = {}): DashboardNextHandover => ({
  booking_id: "bkg_01JTODAY",
  ref: "H-4F2K",
  kind: "pickup",
  at: "2026-12-07T07:00:00Z",
  late: false,
  hirer_name: "Wanjiru K.",
  subject: "Toyota Axio · KDA 123A",
  has_vehicle: true,
  ...over,
});

const noFixes: FixInput = {
  needsAction: { vehicle_count: 0, vehicles: [] },
  ownerDocsOutstanding: 0,
  vehicleDocsOutstanding: 0,
  expiring: null,
  today: TODAY,
  premisesSentBack: 0,
  productsSentBack: 0,
  productsOutOfStock: 0,
  salesSentBack: 0,
  feesDue: 0,
  driversNeedAction: 0,
};
const noWaiting = { bookingRequests: 0, quoteRequests: 0, garageJobsToStart: 0, partsOrdersToSend: 0 };

describe("handoverAction", () => {
  it("a car pickup enters the pickup code on the booking", () => {
    expect(handoverAction(handover())).toEqual({ label: "Enter pickup code", to: "/bookings/bkg_01JTODAY?handover=pickup" });
  });
  it("a car with a driver is still a pickup code", () => {
    expect(handoverAction(handover({ subject: "Toyota Axio · KDA 123A · with Otieno" })).label).toBe("Enter pickup code");
  });
  it("a driver-only job just opens the job: the driver holds the code", () => {
    expect(handoverAction(handover({ has_vehicle: false }))).toEqual({ label: "Open the job", to: "/bookings/bkg_01JTODAY" });
    expect(handoverAction(handover({ has_vehicle: false, kind: "return" })).to).toBe("/bookings/bkg_01JTODAY");
  });
  it("an active hire offers the return", () => {
    expect(handoverAction(handover({ kind: "return" }))).toEqual({ label: "Mark returned", to: "/bookings/bkg_01JTODAY?handover=return" });
  });
});

describe("handoverParam", () => {
  it("opens a pickup only on a confirmed booking and a return only on an active one", () => {
    expect(handoverParam("?handover=pickup", "confirmed")).toBe("pickup");
    expect(handoverParam("?handover=return", "active")).toBe("return");
    expect(handoverParam("?handover=pickup", "active")).toBeNull();
    expect(handoverParam("?handover=return", "confirmed")).toBeNull();
    expect(handoverParam("?handover=pickup", "completed")).toBeNull();
    expect(handoverParam("?handover=pickup", "cancelled")).toBeNull();
    expect(handoverParam("", "confirmed")).toBeNull();
    expect(handoverParam("?handover=anything", "confirmed")).toBeNull();
  });
});

describe("whenWords and handoverIsToday", () => {
  it("names the Nairobi day and time", () => {
    expect(whenWords("2026-12-07T07:00:00Z", TODAY)).toEqual({ day: "Today", time: "10:00" });
    expect(whenWords("2026-12-08T06:30:00Z", TODAY)).toEqual({ day: "Tomorrow", time: "09:30" });
    // 22:00 UTC is 01:00 the next Nairobi day.
    expect(whenWords("2026-12-07T22:00:00Z", TODAY)).toEqual({ day: "Tomorrow", time: "01:00" });
    expect(whenWords("2026-12-09T09:00:00Z", TODAY).day).toBe("Wed 9 Dec");
  });
  it("is due today when it is today or late", () => {
    expect(handoverIsToday(handover(), TODAY)).toBe(true);
    expect(handoverIsToday(handover({ at: "2026-12-08T06:30:00Z" }), TODAY)).toBe(false);
    expect(handoverIsToday(handover({ at: "2026-12-05T06:30:00Z", late: true }), TODAY)).toBe(true);
  });
});

describe("fixList and waitingList", () => {
  it("are empty when nothing is outstanding", () => {
    expect(fixList(noFixes)).toEqual([]);
    expect(waitingList(noWaiting)).toEqual([]);
  });
  it("keeps the reviewer's note and counts the rest", () => {
    const fixes = fixList({
      ...noFixes,
      ownerDocsOutstanding: 1,
      needsAction: {
        vehicle_count: 4,
        vehicles: [
          { id: "veh_A", registration: "KDA 123A", reviewer_note: "Logbook photo is blurred" },
          { id: "veh_B", registration: "KDB 456B", reviewer_note: null },
        ],
      },
      expiring: { vehicle_id: "veh_A", registration: "KDA 123A", kind: "comprehensive_insurance", expires_on: "2026-12-12" },
      feesDue: 2,
    });
    expect(fixes.map((f) => f.id)).toEqual(["owner-docs", "vehicle-veh_A", "vehicle-veh_B", "vehicles-more", "expiring", "fees"]);
    expect(fixes[0]!.title).toBe("1 account document missing or sent back");
    expect(fixes[1]!.title).toBe("KDA 123A - Logbook photo is blurred");
    expect(fixes[2]!.title).toBe("KDB 456B needs something from you");
    expect(fixes[3]!.title).toBe("2 more listings need something from you");
    expect(fixes[4]!.title).toBe("Insurance for KDA 123A runs out in 5 days");
    expect(fixes[5]).toMatchObject({ title: "2 fees to pay", to: "/sales/fees" });
  });
  it("lists only what is waiting", () => {
    expect(waitingList({ ...noWaiting, bookingRequests: 2, quoteRequests: 1 }).map((w) => w.title)).toEqual(["Answer 2 booking requests", "Price 1 garage request"]);
  });
});

describe("primaryAction", () => {
  const base = { handover: null, handoverToday: false, waiting: [], fixes: [], canAddVehicle: false, fleetOne: "car" };
  const requests = waitingList({ ...noWaiting, bookingRequests: 1 });
  const quotes = waitingList({ ...noWaiting, quoteRequests: 1 });
  const fixes = fixList({ ...noFixes, feesDue: 1 });
  it("answers booking requests first, even over a pickup today", () => {
    expect(primaryAction({ ...base, waiting: requests, handover: handover(), handoverToday: true })).toEqual({ kind: "link", label: "Answer 1 booking request", to: "/bookings?filter=requests" });
  });
  it("then the handover due today", () => {
    expect(primaryAction({ ...base, waiting: quotes, handover: handover(), handoverToday: true })).toEqual({ kind: "handover" });
  });
  it("then other waiting work, then the first fix", () => {
    expect(primaryAction({ ...base, waiting: quotes, handover: handover() })).toMatchObject({ label: "Price 1 garage request" });
    expect(primaryAction({ ...base, fixes })).toMatchObject({ label: "Pay: 1 fee to pay", to: "/sales/fees" });
  });
  it("a sent-back vehicle as the primary is a short label, not the reviewer's note", () => {
    const sentBack = fixList({ ...noFixes, needsAction: { vehicle_count: 1, vehicles: [{ id: "veh_A", registration: "KDA 123A", reviewer_note: "Logbook photo is blurred, please upload a sharper one" }] } });
    expect(primaryAction({ ...base, fixes: sentBack })).toEqual({ kind: "link", label: "Fix KDA 123A", to: "/vehicles/veh_A" });
  });
  it("then a first vehicle, else bookings", () => {
    expect(primaryAction({ ...base, canAddVehicle: true })).toEqual({ kind: "link", label: "Add your first car", to: "/vehicles/new" });
    expect(primaryAction(base)).toEqual({ kind: "link", label: "See bookings", to: "/bookings" });
  });
});

const render = (p: TodayViewProps) => renderToStaticMarkup(createElement(MemoryRouter, null, createElement(TodayView, p)));

const series = ["Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].map((axis, i) => ({ heading: `${axis} 2026`, axis, cents: i * 1_000_000, current: i === 5 }));

const fullDay: TodayViewProps = {
  heading: "Good morning, Wanjiru",
  dateLine: "Mon 7 Dec",
  money: { nextPayoutCents: 1_250_000, nextPayoutDay: "Thu 10 Dec", paidThisMonthCents: 4_800_000, paidLastMonthCents: 4_000_000 },
  months: { series, enough: true },
  hires: { onHire: 2, under: "5 live vehicles" },
  forSale: null,
  week: { count: 1, rows: [{ id: "bkg_01JWEEK", what: "Toyota Axio, KDA 123A", who: "Wanjiru K.", when: "9 - 12 Dec", status: { tone: "review", label: "Request" }, netCents: 900_000 }] },
  latest: [{ id: "ntf_1", title: "New booking request", when: "7 December 2026, 07:12", to: "/bookings/bkg_01JWEEK", unread: true }],
  reviewLine: null,
  handover: { kind: "pickup", late: false, ref: "H-4F2K", day: "Today", time: "10:00", what: "Toyota Axio · KDA 123A", who: "Wanjiru K.", action: handoverAction(handover()) },
  handoverIsPrimary: true,
  primary: null,
  waiting: waitingList({ ...noWaiting, quoteRequests: 1 }),
  fixes: fixList({ ...noFixes, ownerDocsOutstanding: 2, feesDue: 1 }),
  driverOnly: false,
};
const emptyDay: TodayViewProps = {
  ...fullDay,
  money: { nextPayoutCents: 0, nextPayoutDay: null, paidThisMonthCents: 0, paidLastMonthCents: 0 },
  months: { series, enough: false },
  hires: { onHire: 0, under: "5 live vehicles" },
  week: { count: 0, rows: [] },
  latest: [],
  handover: null,
  handoverIsPrimary: false,
  primary: { label: "See bookings", to: "/bookings" },
  waiting: [],
  fixes: [],
};

function expectSafe(html: string) {
  const text = html.replace(/<[^>]+>/g, " ");
  expect(text).not.toContain("%");
  expect(text.toLowerCase()).not.toContain("deposit");
  expect(text.toLowerCase()).not.toContain("commission");
  for (const ch of ["–", "—", "…"]) expect(text).not.toContain(ch);
}

describe("TodayView", () => {
  it("a full day: net money, the pickup code button, no % or deposit", () => {
    const html = render(fullDay);
    expectSafe(html);
    expect(html).toContain('href="/bookings/bkg_01JTODAY?handover=pickup"');
    expect(html).toContain("Enter pickup code");
    expect(html).toContain("Next payout");
    expect(html).toContain("Thu 10 Dec");
    expect(html).toContain("12,500");
    expect(html).toContain("48,000");
    expect(html).toContain("Waiting on you");
    expect(html).toContain("2 account documents missing or sent back");
  });
  it("the empty day reads calm and points somewhere", () => {
    const html = render(emptyDay);
    expectSafe(html);
    expect(html).toContain("Nothing to hand over");
    expect(html).toContain("Nothing waiting yet");
    expect(html).toContain("Nothing needs you");
    expect(html).toContain("payouts in three different months");
    expect(html).toContain("Nothing needs fixing.");
    expect(html).toContain('href="/bookings"');
    expect(html).not.toContain("Waiting on you");
    expect(html).not.toContain("?handover=");
  });
  it("a seller with no payouts gets no money block", () => {
    const html = render({ ...emptyDay, money: null, months: null, hires: null, week: null, forSale: 3 });
    expect(html).not.toContain("Next payout");
    expect(html).not.toContain("Paid out");
    expect(html).not.toContain("Nothing to hand over");
    expect(html).toContain("Cars for sale");
    expectSafe(html);
  });
  it("counts exactly the rows it lists, a due handover first", () => {
    expect(needRows(fullDay).map((r) => r.id)).toEqual(["handover", "quotes", "owner-docs", "fees"]);
    expect(needRows({ ...fullDay, handoverIsPrimary: false })).toHaveLength(3);
    expect(needRows(emptyDay)).toEqual([]);
    expect(render(fullDay)).toContain("4 to do");
  });
  it("a late pickup is flagged", () => {
    const html = render({ ...fullDay, handover: { ...fullDay.handover!, late: true, day: "Sat 5 Dec" } });
    expect(html).toContain("Late");
  });
});
