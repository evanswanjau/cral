import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { ExtraQuoteForm } from "../../components/garage/ExtraQuoteForm.js";
import { OrderMast, OrderMoneyCard, OrderQuoteCard, ProblemCard } from "../../components/garage/OrderParts.js";
import { OrderRows } from "../../components/garage/OrderRows.js";
import { YourWorkOnThisCar } from "../../components/garage/YourWorkOnThisCar.js";
import type { GarageOrder, GarageOrderPage, OrderQuote, OrderStatus, ServiceRecordEntry } from "../garage-orders-api.js";
import {
  nairobiDate,
  nextStep,
  openExtra,
  orderActions,
  orderMoney,
  orderPageCounts,
  orderStatusView,
  orderWords,
  quoteKeep,
  quoteState,
  quoteTotalLabel,
  readyBlockedWords,
  rowMoney,
  withdrawExtraWords,
} from "../garage-jobs-view.js";
import { blankLine, quoteBody } from "../garage-view.js";

/**
 * Phase 7 M6c, the merchant's garage jobs and parts orders on v2: money
 * from the API only and gated by status (the order's `total` and
 * `take_home` are set at accept, before payment, and kept after a
 * refund), no keep line during a problem, an expired extra still blocking
 * "ready", a parts order never read as a garage's job, and no "%",
 * deposit or commission in the copy.
 */

const kes = (amount: number) => ({ amount, currency: "KES" as const });

const original = (over: Partial<OrderQuote> = {}): OrderQuote => ({
  id: "quo_01",
  kind: "original",
  status: "accepted",
  lines: [
    { kind: "part", description: "Brake pads", amount: kes(450000) },
    { kind: "labour", description: "Fitting", amount: kes(150000) },
  ],
  total: kes(600000),
  take_home: kes(540000),
  days_needed: 2,
  part_condition: null,
  fulfilment: null,
  note: null,
  sent_at: "2026-12-07T08:00:00Z",
  valid_until: "2026-12-09T08:00:00Z",
  expired: false,
  accepted_at: "2026-12-08T08:00:00Z",
  paid_at: "2026-12-08T09:00:00Z",
  ...over,
});

const extra = (over: Partial<OrderQuote> = {}): OrderQuote =>
  original({
    id: "quo_02",
    kind: "extra",
    status: "sent",
    lines: [{ kind: "part", description: "Brake disc", amount: kes(320000) }],
    total: kes(320000),
    take_home: kes(288000),
    days_needed: 1,
    sent_at: "2026-12-09T08:00:00Z",
    valid_until: "2026-12-11T08:00:00Z",
    accepted_at: null,
    paid_at: null,
    ...over,
  });

/** Non-zero money on every status, as the API sends it (set at accept, kept after a refund). */
const order = (over: Partial<GarageOrder> = {}): GarageOrder => ({
  id: "ord_01",
  ref: "G-261208-001",
  status: "in_progress",
  kind: "service",
  request_id: "qr_01",
  service_type: "mechanical",
  part_name: null,
  part_condition: null,
  fulfilment: null,
  delivery_address: null,
  description: "Squeal when braking.",
  car: { make: "Toyota", model: "Axio", year: 2015, plate: "KDA 123A" },
  outlet: { id: "out_01", name: "Mwangi Motors", address: "Ngong Road", county: "Nairobi" },
  customer_first_name: "Amina",
  quotes: [original()],
  total: kes(600000),
  take_home: kes(540000),
  amount_due: null,
  due_quote_id: null,
  paid_at: "2026-12-08T09:00:00Z",
  started_at: "2026-12-08T10:00:00Z",
  ready_at: null,
  auto_confirm_at: null,
  completed_at: null,
  confirmed_by: null,
  problem_raised_at: null,
  problem_note: null,
  resolution_note: null,
  created_at: "2026-12-08T08:00:00Z",
  ...over,
});

const partOrder = (over: Partial<GarageOrder> = {}): GarageOrder =>
  order({
    kind: "part",
    ref: "P-261208-001",
    service_type: null,
    part_name: "Front brake pads",
    part_condition: "genuine",
    fulfilment: "delivered",
    delivery_address: "Ngong Road, Kilimani",
    description: "For the front axle.",
    status: "paid",
    quotes: [
      original({
        lines: [
          { kind: "part", description: "Brake pads", amount: kes(400000) },
          { kind: "delivery", description: "Delivery", amount: kes(30000) },
        ],
        total: kes(430000),
        take_home: kes(390000),
        days_needed: 1,
        part_condition: "genuine",
        fulfilment: "delivered",
      }),
    ],
    total: kes(430000),
    take_home: kes(390000),
    ...over,
  });

const ALL: OrderStatus[] = ["awaiting_payment", "paid", "in_progress", "ready", "completed", "problem", "cancelled", "refunded"];
const NO_KEEP: OrderStatus[] = ["awaiting_payment", "cancelled", "refunded", "problem"];

/** Words only: tags stripped, then the entities renderToStaticMarkup writes decoded (&amp; last). */
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
/** Merchant copy: no "%", no deposit, no commission, no en/em dash or ellipsis. Words only (tags carry class names). */
const expectClean = (html: string) => {
  const words = text(html);
  expect(words).not.toMatch(/%|deposit|commission/i);
  expect(words).not.toMatch(/[–—…]/);
};
/** A parts order reads as a dealer's order, never a garage's job. */
const expectPartsWords = (html: string) => expect(text(html)).not.toMatch(/garage|\bjobs?\b/i);

const render = (el: ReactElement, client = new QueryClient()) =>
  renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(MemoryRouter, null, el)));
const noop = () => {};

/** The whole order page's parts, as the page mounts them. */
const page = (o: GarageOrder) =>
  render(createElement(OrderMast, { o })) +
  o.quotes.map((q) => render(createElement(OrderQuoteCard, { o, q, online: true, onWithdraw: openExtra(o)?.id === q.id ? noop : undefined }))).join("") +
  render(createElement(OrderMoneyCard, { o })) +
  render(createElement(ProblemCard, { o }));

describe("status words", () => {
  it("reads each status, a part in a dealer's words", () => {
    expect(orderStatusView(order({ status: "awaiting_payment" }))).toEqual({ tone: "review", label: "Waiting for payment" });
    expect(orderStatusView(order({ status: "paid" })).label).toBe("Paid, start the work");
    expect(orderStatusView(order({ status: "completed" }))).toEqual({ tone: "verified", label: "Done" });
    expect(orderStatusView(order({ status: "problem" }))).toEqual({ tone: "rejected", label: "Problem raised" });
    expect(orderStatusView(partOrder()).label).toBe("Paid, deliver the part");
    expect(orderStatusView(partOrder({ fulfilment: "fitted" })).label).toBe("Paid, fit the part");
    expect(orderStatusView(partOrder({ status: "ready" })).label).toBe("Delivered, waiting on customer");
    expect(orderStatusView(partOrder({ status: "problem" })).label).toBe("Customer says wrong part");
  });

  it("dates in Nairobi", () => {
    expect(nairobiDate("2026-12-09T22:30:00Z")).toBe("10 Dec 2026");
  });

  it("says an unpaid order hasn't been paid, not that the customer is paying", () => {
    expect(nextStep(order({ status: "awaiting_payment" }))).toContain("hasn't paid yet");
    expect(nextStep(order({ status: "completed" }))).toBe("Confirmed. What you keep is paid in a payout run.");
  });
});

describe("money, gated by status (non-zero totals on every status)", () => {
  it("shows no money card while unpaid or cancelled, though the API's total is set at accept", () => {
    expect(orderMoney(order({ status: "awaiting_payment", amount_due: kes(600000) }))).toBeNull();
    expect(orderMoney(order({ status: "cancelled" }))).toBeNull();
  });

  it("shows no figures after a refund, though the API keeps the snapshot take-home", () => {
    expect(orderMoney(order({ status: "refunded" }))).toEqual({
      paidCents: null,
      keepCents: null,
      note: "Refunded to the customer. Nothing from this job is paid to you.",
    });
  });

  it("on a problem: what was paid and that it is held, no keep line", () => {
    const m = orderMoney(order({ status: "problem" }));
    expect(m).toEqual({ paidCents: 600000, keepCents: null, note: "The payment stays with CRAL until it's settled." });
    // The API's own notice words (raiseProblem).
    expect(nextStep(order({ status: "problem" }))).toContain("CRAL is looking into it and will be in touch. The payment stays with CRAL until it's settled.");
  });

  it("shows paid so far and what you keep once paid, from the API", () => {
    for (const status of ["paid", "in_progress", "ready", "completed"] as const) {
      expect(orderMoney(order({ status }))).toMatchObject({ paidCents: 600000, keepCents: 540000 });
    }
  });

  it("rows: keep once paid, the price while unpaid, what's held on a problem, nothing else", () => {
    expect(rowMoney(order({ status: "paid" }))).toBe("You keep KES 5,400");
    expect(rowMoney(order({ status: "awaiting_payment", amount_due: kes(600000) }))).toBe("Quoted KES 6,000");
    expect(rowMoney(order({ status: "problem" }))).toBe("Paid KES 6,000, held");
    expect(rowMoney(order({ status: "cancelled" }))).toBeNull();
    expect(rowMoney(order({ status: "refunded" }))).toBeNull();
  });

  it("never shows a keep figure on an unpaid, cancelled, refunded or disputed order, in any markup", () => {
    for (const status of NO_KEEP) {
      const o = order({ status, quotes: [original({ paid_at: status === "awaiting_payment" || status === "cancelled" ? null : original().paid_at })] });
      const html = page(o) + render(createElement(OrderRows, { rows: [o] }));
      expect(text(html)).not.toMatch(/You keep|5,400/);
      expectClean(html);
    }
  });

  it("take-home on a quote only when sent (not expired) or accepted, and only while the order keeps", () => {
    const o = order();
    expect(quoteKeep(o, extra())).toBe(288000);
    expect(quoteKeep(o, extra({ status: "accepted" }))).toBe(288000);
    expect(quoteKeep(o, extra({ expired: true }))).toBeNull();
    expect(quoteKeep(o, extra({ status: "declined" }))).toBeNull();
    expect(quoteKeep(o, extra({ status: "withdrawn" }))).toBeNull();
    for (const status of NO_KEEP) expect(quoteKeep(order({ status }), original())).toBeNull();
  });

  it("labels a quote's total by what happened to it", () => {
    const o = order();
    expect(quoteTotalLabel(o, original())).toBe("Customer paid");
    expect(quoteTotalLabel(o, extra())).toBe("Customer pays");
    expect(quoteTotalLabel(o, extra({ expired: true }))).toBe("Quoted");
    expect(quoteTotalLabel(o, extra({ status: "declined" }))).toBe("Quoted");
    expect(quoteState(o, extra({ expired: true }))).toBe("Expired 11 Dec, 11:00");
    expect(quoteState(o, original())).toBe("Paid 8 Dec, 12:00");
  });

  it("reads a dead unpaid quote as closed and quoted, never live (cancel, Ops release or refund leave it sent or accepted)", () => {
    const cancelled = order({ status: "cancelled" });
    const unpaid = original({ paid_at: null });
    expect(quoteTotalLabel(cancelled, unpaid)).toBe("Quoted");
    expect(quoteState(cancelled, unpaid)).toBe("Closed, not paid");
    expect(quoteState(order({ status: "awaiting_payment" }), unpaid)).toBe("Accepted, not paid yet");
    for (const status of ["completed", "problem", "refunded"] as const) {
      expect(quoteState(order({ status }), extra())).toBe("Closed, not paid");
      expect(quoteTotalLabel(order({ status }), extra({ status: "accepted" }))).toBe("Quoted");
    }
  });

  it("keeps no take-home on an extra left open when the order closed", () => {
    expect(quoteKeep(order({ status: "completed" }), extra())).toBeNull();
    expect(quoteKeep(order({ status: "completed" }), extra({ status: "accepted" }))).toBeNull();
    expect(quoteKeep(order({ status: "completed" }), extra({ status: "accepted", paid_at: "2026-12-09T10:00:00Z" }))).toBe(288000);
    expect(quoteKeep(order({ status: "awaiting_payment" }), original({ paid_at: null }))).toBeNull();
  });

  it("puts the API's total on the slip, not a sum of the lines", () => {
    const o = order({ quotes: [original({ total: kes(610000) })] });
    expect(text(render(createElement(OrderQuoteCard, { o, q: o.quotes[0]!, online: true })))).toContain("KES 6,100");
  });
});

describe("extra work and ready", () => {
  it("counts an expired sent extra as open, as the API does: Withdraw only, ready blocked", () => {
    const o = order({ quotes: [original(), extra({ expired: true })] });
    expect(openExtra(o)?.id).toBe("quo_02");
    const a = orderActions(o);
    expect(a.ready).toBeNull();
    expect(a.quoteExtra).toBe(false);
    expect(a.withdrawExtra?.id).toBe("quo_02");
    expect(a.readyBlocked).toContain("until you withdraw it");
    const html = render(createElement(OrderQuoteCard, { o, q: o.quotes[1]!, online: true, onWithdraw: noop }));
    expect(text(html)).toContain("Withdraw extra-work quote");
    expect(text(html)).not.toMatch(/Send again|You keep/);
    expectClean(html);
  });

  it("says why \"The car is ready\" is missing while an extra is open", () => {
    expect(orderActions(order({ quotes: [original(), extra()] })).readyBlocked).toBe(readyBlockedWords(extra()));
    expect(readyBlockedWords(extra())).toContain("\"The car is ready\" shows once the customer has answered");
    expect(readyBlockedWords(extra({ status: "accepted" }))).toContain("hasn't paid it yet");
    expect(withdrawExtraWords(extra({ status: "accepted" }))).toContain("they can't pay it");
    expect(withdrawExtraWords(extra())).toContain("Once withdrawn, the customer can't accept it.");
  });

  it("offers ready and a new extra once the extra is paid, declined or withdrawn", () => {
    for (const q of [extra({ status: "accepted", paid_at: "2026-12-09T10:00:00Z" }), extra({ status: "declined" }), extra({ status: "withdrawn" })]) {
      const a = orderActions(order({ quotes: [original(), q] }));
      expect(a).toMatchObject({ ready: "The car is ready", quoteExtra: true, withdrawExtra: null, readyBlocked: null });
    }
  });

  it("starts only once paid; a part is marked handed over from paid or in progress, with no extras", () => {
    expect(orderActions(order({ status: "paid" })).start).toBe(true);
    expect(orderActions(order({ status: "awaiting_payment" }))).toMatchObject({ start: false, ready: null, quoteExtra: false });
    expect(orderActions(partOrder()).ready).toBe("Mark it delivered");
    expect(orderActions(partOrder({ status: "in_progress", fulfilment: "fitted" })).ready).toBe("Mark it fitted");
    expect(orderActions(partOrder({ status: "in_progress" }))).toMatchObject({ start: false, quoteExtra: false, readyBlocked: null });
  });

  it("sends an extra with no part fields, in the same shape as before", () => {
    const out = quoteBody(
      { lines: [{ kind: "part", description: "Brake disc", shillings: "3200" }, blankLine()], days: "1", note: " Scored. ", condition: "genuine", fulfilment: "delivered" },
      "service",
      "extra",
    );
    expect(out).toEqual({ body: { lines: [{ kind: "part", description: "Brake disc", amount: 320000 }], days_needed: 1, note: "Scored." } });
    expect(quoteBody({ lines: [{ kind: "part", description: "Brake disc", shillings: "3200" }], days: "0", note: "", condition: "", fulfilment: "" }, "service", "extra")).toEqual({
      error: "Say how many more days the work takes, 1 to 60.",
      field: "days",
    });
  });
});

describe("a parts order never says garage or job", () => {
  it("in its words, rows and page, on every status", () => {
    expectPartsWords(Object.values(orderWords("part")).join(" "));
    for (const status of ALL) {
      const o = partOrder({ status, problem_note: "Wrong size.", resolution_note: status === "refunded" ? "Refunded in full." : null });
      expectPartsWords(nextStep(o));
      expectPartsWords(orderMoney(o)?.note ?? "");
      const html = page(o) + render(createElement(OrderRows, { rows: [o] }));
      expectPartsWords(html);
      expectClean(html);
    }
  });

  it("reads a garage job in a garage's words", () => {
    expect(text(render(createElement(OrderMast, { o: order() })))).toContain("Job G-261208-001");
    expect(orderWords("service").back).toBe("All jobs");
  });
});

describe("copy", () => {
  it("is clean on every garage status, the extra form and your work on this car", () => {
    for (const status of ALL) {
      const o = order({ status, quotes: [original(), extra()], problem_note: "Still squeals.", resolution_note: "Released." });
      expectClean(page(o) + render(createElement(OrderRows, { rows: [o] })));
    }
    const form = render(createElement(ExtraQuoteForm, { online: false, busy: false, refusal: null, onSend: noop, onCancel: noop }));
    expect(form).toMatch(/<button[^>]*disabled[^>]*>.*Send extra-work quote/);
    expectClean(form);

    const qc = new QueryClient();
    const entry: ServiceRecordEntry = {
      order_id: "ord_00",
      ref: "G-261101-004",
      service_type: "mechanical",
      part_name: null,
      description: null,
      outlet_name: "Mwangi Motors",
      lines: [{ kind: "labour", description: "Service", amount: kes(500000) }],
      total: kes(500000),
      take_home: kes(450000),
      completed_at: "2026-11-01T10:00:00Z",
    };
    qc.setQueryData(["garage-order", "ord_01", "service-record"], { pages: [{ data: [entry], next_cursor: null, has_more: false }], pageParams: [null] });
    const work = render(createElement(YourWorkOnThisCar, { orderId: "ord_01" }), qc);
    expect(text(work)).toContain("You kept KES 4,500 after CRAL's service fee");
    expect(work).toContain('href="/garage/orders/ord_00"');
    expectClean(work);
    // No data yet: a loading line (or, where the test runtime reads as offline, the offline line), never nothing.
    expect(text(render(createElement(YourWorkOnThisCar, { orderId: "ord_09" })))).toMatch(/Loading your work on this car\.|You're offline/);
  });
});

describe("the list's cache", () => {
  it("is reached by the moves' ['garage-orders'] prefix invalidation; the page's re-read reaches its service record", async () => {
    const qc = new QueryClient();
    const p: GarageOrderPage = { data: [order()], next_cursor: null, has_more: false, counts: { to_start: 2 } };
    qc.setQueryData(["garage-orders", "active", "pages"], { pages: [p], pageParams: [undefined] });
    qc.setQueryData(["garage-orders", "active"], p);
    qc.setQueryData(["garage-order", "ord_01"], order());
    qc.setQueryData(["garage-order", "ord_01", "service-record"], { pages: [], pageParams: [] });
    await qc.invalidateQueries({ queryKey: ["garage-orders"] });
    expect(qc.getQueryState(["garage-orders", "active", "pages"])?.isInvalidated).toBe(true);
    expect(qc.getQueryState(["garage-orders", "active"])?.isInvalidated).toBe(true);
    expect(qc.getQueryState(["garage-order", "ord_01"])?.isInvalidated).toBe(false);
    await qc.invalidateQueries({ queryKey: ["garage-order", "ord_01"] });
    expect(qc.getQueryState(["garage-order", "ord_01", "service-record"])?.isInvalidated).toBe(true);
  });

  it("reads the to-start count from the first page (the whole set)", () => {
    const first: GarageOrderPage = { data: [], next_cursor: "c", has_more: true, counts: { to_start: 4 } };
    expect(orderPageCounts([first, { ...first, counts: { to_start: 0 } }])).toEqual({ to_start: 4 });
    expect(orderPageCounts(undefined)).toBeUndefined();
  });
});
