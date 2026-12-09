import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { formatKes } from "@cral/ui/v2";
import { PayoutFootnote, PayoutLines, PayoutMast, PayoutQueries, PayoutTotals } from "../../components/payouts/PayoutParts.js";
import { PayoutRows, PayoutTiles } from "../../components/payouts/PayoutRows.js";
import { ApiClientError } from "../api.js";
import { apiWords } from "../parts-orders-view.js";
import type { PayoutListResult, PayoutQuery, PayoutRunDetail, PayoutRunLine, PayoutRunSummary, PayoutStatus, PayoutTile } from "../payouts-api.js";
import {
  PAYOUTS_EMPTY,
  PAYOUTS_LEDE,
  QUERY_IN_FLIGHT,
  QUERY_UNSURE,
  clean,
  codeWords,
  countWords,
  destinationWords,
  footerWords,
  footnoteWords,
  itemsWords,
  lineDates,
  lineTarget,
  monthWords,
  nairobiDate,
  nairobiDayKey,
  nairobiMonth,
  pageSummary,
  payoutNextPage,
  payoutStatus,
  plateWords,
  queryAttempt,
  queryErrorWords,
  queryStatus,
  runDate,
  runLine,
  statementIsEmpty,
  tileView,
} from "../payout-view.js";

/**
 * Phase 7 M8, a merchant's payouts on v2: display only. Every figure is
 * an API field through `formatKes` (cents kept), never a rate or a
 * deposit; a bank run never reads M-Pesa and a failed run never reads
 * scheduled; every run through the cursor; one query key per sheet open
 * and message. API strings are the real `buildSummary` / `composeFootnote`
 * output (apps/api/src/modules/payouts/service.ts).
 */

const ALL: PayoutStatus[] = ["scheduled", "processing", "paid", "failed"];
const kes = (amount: number) => ({ amount, currency: "KES" as const });
const MPESA = { method: "mpesa", detail: "+254712345678", account_name: "Wanjiru Kamau" };
const BANK = { method: "bank", detail: "0110234567890", account_name: "Kamau Motors Ltd" };

const line = (over: Partial<PayoutRunLine> = {}): PayoutRunLine => ({
  id: "prl_1",
  booking_id: "bkg_1",
  order_id: null,
  booking_ref: "CB-2811",
  hirer_name: "Brian Otieno",
  vehicle_registration: "KDA 123A",
  pickup_at: "2026-12-01T05:00:00Z",
  dropoff_at: "2026-12-04T21:30:00Z",
  gross: kes(1200050),
  commission: kes(120005),
  net: kes(1080045),
  ...over,
});

const run = (over: Partial<PayoutRunDetail> = {}): PayoutRunDetail => ({
  id: "pay_1",
  ref: "PAY-0912",
  status: "paid",
  run_date: "2026-12-07",
  gross: kes(1200050),
  commission: kes(120005),
  net: kes(1080045),
  line_count: 1,
  provider_code: "SLK4H7X2QP",
  paid_at: "2026-12-07T06:14:00Z",
  destination: MPESA,
  lines: [line()],
  footnote: "Sent to M-Pesa +254712345678 at 09:14. 1 completed hire in one run.",
  open_query_count: 0,
  ...over,
});

const summaryRun = (over: Partial<PayoutRunSummary> = {}): PayoutRunSummary => {
  const r = run();
  return {
    id: r.id,
    ref: r.ref,
    status: r.status,
    run_date: r.run_date,
    gross: r.gross,
    commission: r.commission,
    net: r.net,
    line_count: r.line_count,
    provider_code: r.provider_code,
    paid_at: r.paid_at,
    ...over,
  };
};

/** The real `buildSummary` notes (service.ts:502-522), including its own copy slips. */
const TILES: PayoutTile[] = [
  { key: "next_payout", amount: kes(1080045), note: "3 hires · Monday 14 December" },
  { key: "clearing", amount: kes(0), note: "Nothing on hire right now" },
  { key: "paid_this_month", amount: kes(5400000), note: "1 runs · after commission" },
];

const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
/** Merchant copy: no "%", no deposit, no rate, no en/em dash or ellipsis. Words only. */
const expectClean = (html: string) => {
  const words = text(html);
  expect(words).not.toMatch(/%|deposit/i);
  expect(words).not.toMatch(/\brates?\b/i);
  expect(words).not.toMatch(/[\u2013\u2014\u2026]/);
};
const render = (el: ReactElement) =>
  renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() }, createElement(MemoryRouter, null, el)));

describe("status and where it went", () => {
  it("every status has a word and a tone", () => {
    expect(ALL.map((s) => payoutStatus(s).label)).toEqual(["Scheduled", "Processing", "Paid", "Failed"]);
    expect(ALL.map((s) => payoutStatus(s).tone)).toEqual(["pending", "review", "verified", "rejected"]);
  });

  it("names the run's own destination: a bank run never reads M-Pesa", () => {
    expect(destinationWords(MPESA)).toBe("M-Pesa +254712345678");
    expect(destinationWords(BANK)).toBe("your bank account ending 7890");
    expect(destinationWords({ ...BANK, detail: "12" })).toBe("your bank account");
    expect(destinationWords({ ...MPESA, detail: "\u2014" })).toBe("your M-Pesa number");
    for (const status of ALL) expect(runLine(run({ status, destination: BANK }), new Date("2026-12-01T00:00:00Z"))).not.toMatch(/M-Pesa/);
  });

  it("paid: the Nairobi day of paid_at; no date when it is missing", () => {
    // 22:30 UTC on the 7th is the 8th in Nairobi.
    expect(runLine(run({ paid_at: "2026-12-07T22:30:00Z" }))).toBe("Sent to M-Pesa +254712345678 on 8 December 2026.");
    expect(runLine(run({ paid_at: null }))).toBe("Sent to M-Pesa +254712345678.");
  });

  it("scheduled: the cut day, or waiting once that day has passed; never for a failed run", () => {
    const s = run({ status: "scheduled", run_date: "2026-12-14", paid_at: null, provider_code: null });
    expect(runLine(s, new Date("2026-12-10T08:00:00Z"))).toBe("Scheduled for 14 December 2026.");
    expect(runLine(s, new Date("2026-12-14T08:00:00Z"))).toBe("Scheduled for 14 December 2026.");
    expect(runLine(s, new Date("2026-12-14T21:30:00Z"))).toBe("Waiting to be sent.");
    expect(runLine(run({ status: "processing", destination: BANK }))).toBe("On its way to your bank account ending 7890.");
    expect(runLine(run({ status: "failed" }), new Date("2026-12-01T00:00:00Z"))).toBe("This payout did not go through.");
  });

  it("the transaction code, or why there is none", () => {
    expect(codeWords(run())).toEqual({ label: "Transaction code", value: "SLK4H7X2QP" });
    expect(codeWords(run({ provider_code: null })).value).toBe("Not recorded");
    expect(codeWords(run({ status: "scheduled", provider_code: null })).value).toBe("Not sent yet");
    expect(codeWords(run({ status: "processing", provider_code: null })).value).toBe("Not sent yet");
    expect(codeWords(run({ status: "failed", provider_code: null })).value).toBe("None");
  });

  it("the footnote is the API's, only on a paid run with paid_at, dashes cleaned", () => {
    expect(footnoteWords(run())).toBe("Sent to M-Pesa +254712345678 at 09:14. 1 completed hire in one run.");
    expect(footnoteWords(run({ paid_at: null, footnote: "Sent to M-Pesa +254712345678. 1 completed hire in one run." }))).toBeNull();
    expect(
      footnoteWords(run({ status: "processing", destination: MPESA, footnote: "On its way to M-Pesa +254712345678. The bank usually confirms within a few minutes." })),
    ).toBeNull();
    expect(
      footnoteWords(
        run({ status: "scheduled", footnote: "This run goes out on Monday morning. Anything returned and cleared before the night before joins it automatically." }),
      ),
    ).toBeNull();
    expect(
      footnoteWords(run({ status: "failed", footnote: "This run did not go through. CRAL support is looking into it. Raise a query below if you need an update." })),
    ).toBeNull();
    expect(footnoteWords(run({ footnote: "Sent to M-Pesa \u2014." }))).toBe("Sent to M-Pesa -.");
  });
});

describe("lines: bookings and orders", () => {
  it("opens a booking, a garage order, a parts store order; not an archived booking or an unknown ref", () => {
    expect(lineTarget(line())).toBe("/bookings/bkg_1");
    expect(lineTarget(line({ booking_id: null, order_id: "ord_1", booking_ref: "G-261205-004", vehicle_registration: "KCZ 555B" }))).toBe("/garage/orders/ord_1");
    expect(lineTarget(line({ booking_id: null, order_id: "ord_2", booking_ref: "P-261205-001", vehicle_registration: "PARTS ORDER" }))).toBe("/parts-orders/ord_2");
    expect(lineTarget(line({ booking_id: null, order_id: "ord_3", booking_ref: "P-261205-002", vehicle_registration: "NO PLATE" }))).toBe("/garage/orders/ord_3");
    expect(lineTarget(line({ booking_id: null }))).toBeNull();
    expect(lineTarget(line({ booking_id: null, order_id: "ord_4", booking_ref: "X-1" }))).toBeNull();
  });

  it("plate markers in plain words, dashes cleaned", () => {
    expect(plateWords("DRIVER")).toBe("Driver job");
    expect(plateWords("PARTS ORDER")).toBe("Parts order");
    expect(plateWords("NO PLATE")).toBe("No plate");
    expect(plateWords("\u2014")).toBe("No plate");
    expect(plateWords("KDA 123A")).toBe("KDA 123A");
  });

  it("dates in Nairobi: a booking pick-up to return, an order paid and completed", () => {
    // 21:30 UTC on the 4th is the 5th in Nairobi.
    expect(lineDates(line())).toBe("1 Dec to 5 Dec");
    expect(lineDates(line({ booking_id: null, order_id: "ord_1" }))).toBe("Paid 1 Dec, completed 5 Dec");
  });

  it("counts what the run holds, by kind", () => {
    expect(countWords([line()])).toBe("1 booking");
    expect(countWords([line(), line()])).toBe("2 bookings");
    expect(countWords([line({ order_id: "ord_1" }), line({ order_id: "ord_2" })])).toBe("2 orders");
    expect(countWords([line(), line({ order_id: "ord_1" })])).toBe("2 items");
    expect(itemsWords(1)).toBe("1 item");
  });
});

describe("tiles, footer, pages", () => {
  it("tiles show the API's amounts with cents and its notes as sent", () => {
    expect(TILES.map(tileView)).toEqual([
      { key: "next_payout", label: "Next payout", amount: "KES 10,800.45", note: "3 hires · Monday 14 December" },
      { key: "clearing", label: "Clearing", amount: "KES 0", note: "Nothing on hire right now" },
      { key: "paid_this_month", label: "Paid this month", amount: "KES 54,000", note: "1 runs · after commission" },
    ]);
    expect(tileView({ key: "clearing", amount: kes(0), note: "2 vehicles still out on hire" }).note).toBe("2 vehicles still out on hire");
    expect(formatKes(123456)).toBe("KES 1,234.56");
  });

  it("the footer is run_count and net_total from page one, all time", () => {
    expect(footerWords({ run_count: 12, net_total: kes(4800050) })).toBe("12 payout runs, KES 48,000.50 net across all of them, paid or not");
    expect(footerWords({ run_count: 1, net_total: kes(100) })).toBe("1 payout run, KES 1 net, paid or not");
    const page = (n: number): PayoutListResult => ({
      data: [summaryRun({ id: `pay_${n}` })],
      next_cursor: null,
      has_more: false,
      summary: { tiles: TILES, run_count: n, net_total: kes(n), destination: MPESA, next_run_date: null },
    });
    expect(pageSummary([page(30), page(5)])?.run_count).toBe(30);
    expect(pageSummary(undefined)).toBeUndefined();
  });

  it("pages continue only while the API says there is more", () => {
    expect(payoutNextPage({ has_more: true, next_cursor: "c1" })).toBe("c1");
    expect(payoutNextPage({ has_more: false, next_cursor: "c1" })).toBeUndefined();
    expect(payoutNextPage({ has_more: true, next_cursor: null })).toBeUndefined();
  });

  it("the statement month is Nairobi's, at a UTC month end", () => {
    expect(nairobiMonth(new Date("2026-11-30T20:59:00Z"))).toBe("2026-11");
    expect(nairobiMonth(new Date("2026-11-30T21:00:00Z"))).toBe("2026-12");
    expect(nairobiMonth(new Date("2026-12-31T23:59:00Z"))).toBe("2027-01");
    expect(monthWords("2026-12")).toBe("December 2026");
  });

  it("days in Nairobi across midnight", () => {
    expect(nairobiDayKey("2026-12-08T20:59:59Z")).toBe("2026-12-08");
    expect(nairobiDayKey("2026-12-08T21:00:00Z")).toBe("2026-12-09");
    expect(nairobiDate("2026-12-08T21:00:00Z")).toBe("9 December 2026");
    expect(runDate("2026-12-07")).toBe("7 December 2026");
  });

  it("an empty statement is told apart from one with runs (the API's header and TOTAL rows)", () => {
    const header = "Payout ref,Run date,Status,M-Pesa code,Booking ref,Hirer,Vehicle,Pick-up,Drop-off,Gross (KES),Commission (KES),Net (KES)";
    const total = "TOTAL,,,,,,,,,0.00,0.00,0.00";
    expect(statementIsEmpty(`\uFEFF${header}\r\n${total}\r\n`)).toBe(true);
    const row = "PAY-0912,2026-12-07,paid,SLK4H7X2QP,CB-2811,Brian Otieno,KDA 123A,2026-12-01,2026-12-04,12000.50,1200.05,10800.45";
    expect(statementIsEmpty(`\uFEFF${header}\r\n${row}\r\n${total}\r\n`)).toBe(false);
  });
});

describe("queries", () => {
  it("filed reads with support; answered shows the response", () => {
    const q = { status: "filed" as const, response: null };
    expect(queryStatus(q)).toEqual({ tone: "pending", label: "With CRAL support", response: null });
    expect(queryStatus({ status: "answered", response: "Corrected \u2014 see PAY-0913." })).toEqual({
      tone: "verified",
      label: "Answered",
      response: "Corrected - see PAY-0913.",
    });
  });

  it("one key per trimmed message, kept across the sheet closing: the same words reuse it, new words get a new one", () => {
    let n = 0;
    const mint = () => `k${++n}`;
    const first = queryAttempt("  CB-2811 looks short ", null, mint);
    expect(first).toEqual({ message: "CB-2811 looks short", key: "k1" });
    expect(queryAttempt("CB-2811 looks short", first, mint)).toBe(first);
    const changed = queryAttempt("CB-2811 looks short by 200", first, mint);
    expect(changed.key).toBe("k2");
    // Closed and reopened, the page still holds the attempt: the same words keep the key.
    expect(queryAttempt(" CB-2811 looks short by 200", changed, mint)).toBe(changed);
    // After a success or on another run the page drops it: a new key.
    expect(queryAttempt("CB-2811 looks short", null, mint).key).toBe("k3");
  });

  it("the API's words only when it explained; else the retry line", () => {
    expect(apiWords(new ApiClientError(422, "validation_error", "Tell us what looks wrong."), QUERY_UNSURE)).toBe("Tell us what looks wrong.");
    expect(apiWords(new ApiClientError(502, "bad_gateway", "Upstream"), QUERY_UNSURE)).toBe(QUERY_UNSURE);
    expect(apiWords(new TypeError("Failed to fetch"), QUERY_UNSURE)).toBe(QUERY_UNSURE);
  });

  it("the query's error: the key's own 409s read as still sending", () => {
    expect(queryErrorWords(new ApiClientError(409, "idempotency_in_progress", "The original request with this Idempotency-Key is still being processed."))).toBe(
      QUERY_IN_FLIGHT,
    );
    expect(queryErrorWords(new ApiClientError(409, "idempotency_conflict", "This Idempotency-Key was already used with a different request body."))).toBe(
      QUERY_IN_FLIGHT,
    );
    expect(QUERY_IN_FLIGHT).toBe("Still sending. Try again in a moment.");
    expect(queryErrorWords(new ApiClientError(404, "payout_run_not_found", "That payout doesn't exist on your account."))).toBe(
      "That payout doesn't exist on your account.",
    );
    expect(queryErrorWords(new ApiClientError(503, "unavailable", "Down"))).toBe(QUERY_UNSURE);
  });
});

describe("markup", () => {
  it("history rows link to each run with its net and status", () => {
    const html = render(createElement(PayoutRows, { runs: [summaryRun(), summaryRun({ id: "pay_2", ref: "PAY-0913", status: "failed", line_count: 3 })] }));
    expect(html).toContain('href="/payouts/pay_1"');
    expect(html).toContain('href="/payouts/pay_2"');
    expect(text(html)).toContain("KES 10,800.45 to you");
    expect(text(html)).toContain("7 December 2026 - 3 items");
    expect(text(html)).toContain("Failed");
    expect(text(html)).not.toMatch(/commission/i);
    expectClean(html);
  });

  it("tiles carry the API's figures, KES 0 on a zero tile", () => {
    const html = render(createElement(PayoutTiles, { tiles: TILES }));
    expect(text(html)).toContain("KES 0");
    expect(text(html)).toContain("KES 10,800.45");
    expect(text(html)).toContain("1 runs · after commission");
    expectClean(html);
  });

  it("the mast: net, where it went, the code", () => {
    const html = render(createElement(PayoutMast, { run: run({ destination: BANK, footnote: "" }) }));
    expect(text(html)).toContain("KES 10,800.45");
    expect(text(html)).toContain("Sent to your bank account ending 7890 on 7 December 2026.");
    expect(text(html)).toContain("Transaction code");
    expect(text(html)).not.toMatch(/M-Pesa|commission/i);
    expectClean(html);
  });

  it("lines link where they open; an archived booking is a plain row; each amount carries its label", () => {
    const r = run({
      lines: [
        line(),
        line({ id: "prl_2", booking_id: null, order_id: "ord_1", booking_ref: "G-261205-004", hirer_name: "Achieng \u2014 Kisumu", vehicle_registration: "\u2014" }),
        line({ id: "prl_3", booking_id: null, booking_ref: "CB-2700", vehicle_registration: "DRIVER" }),
      ],
      line_count: 3,
    });
    const html = render(createElement(PayoutLines, { run: r }));
    expect(html).toContain('href="/bookings/bkg_1"');
    expect(html).toContain('href="/garage/orders/ord_1"');
    expect(html).toMatch(/<div class="m-pay-line">[\s\S]*CB-2700/);
    expect(html).not.toContain("chevron");
    const words = text(html);
    expect(words).toContain("In this payout");
    expect(words).toContain("3 items");
    expect(words).toContain("Achieng - Kisumu");
    expect(words).toContain("No plate - Paid 1 Dec, completed 5 Dec");
    expect(words).toContain("Driver job");
    // The header (hidden from screen readers), one label per line, and the totals: never a rate.
    expect(html).toMatch(/<div class="m-pay-lines__head" aria-hidden="true">/);
    expect(words.match(/commission/gi)).toHaveLength(2 + r.lines.length);
    expect(words).toMatch(/Charged\s+KES 12,000.50\s+CRAL commission\s+KES 1,200.05\s+To you\s+KES 10,800.45/);
    expect(words).toContain("Net to you");
    expectClean(html);
  });

  it("totals are the API's three figures with cents", () => {
    const html = render(createElement(PayoutTotals, { run: run() }));
    expect(text(html)).toMatch(/Charged\s+KES 12,000.50/);
    expect(text(html)).toMatch(/CRAL commission\s+KES 1,200.05/);
    expect(text(html)).toMatch(/Net to you\s+KES 10,800.45/);
    expectClean(html);
  });

  it("the footnote shows on a paid run and not on a scheduled, failed or processing one", () => {
    expect(text(render(createElement(PayoutFootnote, { run: run() })))).toContain("1 completed hire in one run.");
    for (const status of ["scheduled", "failed", "processing"] as const) expect(render(createElement(PayoutFootnote, { run: run({ status }) }))).toBe("");
  });

  it("queries: listed, loading, failed with a retry, nothing when there are none", () => {
    const qs: PayoutQuery[] = [
      { id: "pq_1", payout_run_id: "pay_1", message: "CB-2811 looks short", status: "filed", response: null, created_at: "2026-12-08T07:00:00Z" },
    ];
    const noop = () => {};
    const listed = render(createElement(PayoutQueries, { queries: qs, loading: false, failed: false, onRetry: noop }));
    expect(text(listed)).toContain("With CRAL support");
    expect(text(listed)).toContain("Sent 8 December 2026");
    expectClean(listed);
    expect(render(createElement(PayoutQueries, { queries: [], loading: false, failed: false, onRetry: noop }))).toBe("");
    expect(text(render(createElement(PayoutQueries, { queries: undefined, loading: false, failed: true, onRetry: noop })))).toContain("Try again");
    expect(render(createElement(PayoutQueries, { queries: undefined, loading: true, failed: false, onRetry: noop }))).toContain("Your queries");
  });

  it("page copy carries no hold rule, rate or deposit", () => {
    for (const s of [PAYOUTS_LEDE, PAYOUTS_EMPTY.title, PAYOUTS_EMPTY.body, QUERY_UNSURE, QUERY_IN_FLIGHT]) {
      expect(s).not.toMatch(/%|deposit|\brates?\b|24 hours|clears|[\u2013\u2014\u2026]/i);
    }
    expect(clean("a \u2013 b \u2026")).toBe("a - b ...");
  });
});
