import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import payoutRoutes from "../../../../api/src/modules/admin-payouts/routes.ts?raw";
import payoutService from "../../../../api/src/modules/admin-payouts/service.ts?raw";
import disbursements from "../../../../api/src/lib/disbursements.ts?raw";
import idempotency from "../../../../api/src/middleware/idempotency.ts?raw";
import queuePage from "../../pages/payouts/Queue.tsx?raw";
import runPage from "../../pages/payouts/Run.tsx?raw";
import paySrc from "../payout-pay.ts?raw";
import viewSrc from "../payouts-view.ts?raw";
import partsSrc from "../../components/console/review/MoneyParts.tsx?raw";
import { opsMenu } from "../../components/console/ops-menu.js";
import { CaseLoadState } from "../../components/console/review/CaseParts.js";
import { AttemptsSection, JobsSection, PayFields } from "../../components/console/review/MoneyParts.js";
import { FactSection } from "../../components/console/review/OrderParts.js";
import { QueueList, type QueueListProps } from "../../components/console/review/QueueList.js";
import { ApiClientError } from "../api.js";
import { payPayoutRun, type PayoutAttempt, type PayoutRunDetail, type PayoutRunStatus } from "../payouts-api.js";
import {
  CHECKED_WORDS,
  PAID_WORDS,
  PAYOUT_NOUN,
  PAY_MUTATION,
  WATCH_FOR_MS,
  attemptAdded,
  attemptView,
  canSend,
  endBy,
  destinationText,
  isRetry,
  lineView,
  listKey,
  pageLink,
  payAnswer,
  payBase,
  payRefusal,
  payTitle,
  payable,
  payoutFilters,
  payoutItem,
  payoutOrder,
  readRun,
  retryWords,
  runKey,
  runRows,
  runStatusView,
  runWords,
  watchEvery,
  type PayoutLine,
} from "../payouts-view.js";

/**
 * Phase 7 O4: Ops payouts queue and run on v2. Pins v1's calls, body and
 * key, every refusal Pay can give, `sendable` against `net`, the retry
 * tick, role-scoped links and the renders. What locks Pay and when it
 * opens again is `payout-pay.test.ts`.
 */

type FrameProps = Extract<QueueListProps<string>, { filters: object }>;
// eslint-disable-next-line no-control-regex -- the test bans control bytes on purpose
const BANNED = /[^\x09\x0a\x0d\x20-\x7e]/;
const flat = (src: string) => src.replace(/\s+/g, "").replace(/,([\])}])/g, "$1");
const html = (el: ReactElement) => renderToStaticMarkup(createElement(MemoryRouter, null, el) as ReactElement);
const text = (markup: string) =>
  markup
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
const kes = (amount: number) => ({ amount, currency: "KES" });

const STATUSES: PayoutRunStatus[] = ["scheduled", "processing", "paid", "failed"];

const attempt = (over: Partial<PayoutAttempt> = {}): PayoutAttempt => ({
  id: "dsb_1",
  status: "failed",
  channel: "pesalink",
  destination: "0123456789",
  bank_name: "Equity Bank",
  bank_code: "68",
  sent: kes(1_234_500),
  provider_transaction_id: null,
  failure_reason: "Gateway timeout.",
  created_at: "2026-12-10T09:00:00.000Z",
  sent_at: "2026-12-10T09:00:01.000Z",
  settled_at: null,
  ...over,
});

const line = (over: Partial<PayoutLine> = {}): PayoutLine => ({
  id: "pol_1",
  booking_id: "bkg_1",
  booking_ref: "CB-261201-001",
  hirer_name: "Amina Otieno",
  vehicle_registration: "KDA 123A",
  pickup_at: "2026-12-01T06:00:00.000Z",
  dropoff_at: "2026-12-03T22:30:00.000Z",
  gross: kes(1_500_000),
  commission: kes(265_450),
  net: kes(1_234_550),
  ...over,
});

/** net and sendable differ by 50 cents: Co-op takes whole shillings. */
const run = (over: Partial<PayoutRunDetail> = {}): PayoutRunDetail => ({
  id: "por_1",
  ref: "PO-0042",
  status: "scheduled",
  run_date: "2026-12-07",
  merchant: { id: "mer_1", name: "Wanjiku Motors" },
  net: kes(1_234_550),
  sendable: kes(1_234_500),
  destination: { method: "bank", detail: "0123456789", account_name: "Wanjiku Motors Ltd" },
  hires: 2,
  provider_code: null,
  paid_at: null,
  created_at: "2026-12-07T03:00:00.000Z",
  last_attempt: null,
  lines: [line()],
  attempts: [],
  can_pay: true,
  ...over,
});
const failedRun = (over: Partial<PayoutRunDetail> = {}) => run({ status: "failed", attempts: [attempt()], last_attempt: attempt(), ...over });
const two = attempt({ id: "dsb_2" });

const apiError = (status: number, code: string) => new ApiClientError(status, code, "raw server text");

describe("list rules", () => {
  it("v1's filters, with the API's counts on the two that wait", () => {
    const f = payoutFilters({ scheduled: 2, failed: 1, processing: 0, paid: 9 });
    expect(f).toEqual([
      { key: "open", label: "Needs action", count: 3 },
      { key: "processing", label: "Sending" },
      { key: "paid", label: "Paid" },
      { key: "all", label: "All" },
    ]);
    expect(payoutFilters(undefined).every((x) => x.count === undefined)).toBe(true);
  });

  it("names the API's order for each filter", () => {
    expect((["open", "processing", "paid", "all"] as const).map(payoutOrder)).toEqual(["oldest first", "oldest first", "newest first", "newest first"]);
    expect(flat(payoutService)).toContain('constdirection=query.dir??(oldestFirst?"asc":"desc");');
  });

  it("a row shows what Pay would send, never net", () => {
    const item = payoutItem(run());
    expect(item.meta).toBe("KES 12,345");
    expect(item.name).not.toContain("12,345.50");
    expect(item).toMatchObject({ to: "/payouts/por_1", reg: "PO-0042", side: "Payout day 7 Dec 2026", sideNote: "2 jobs" });
  });

  it("only a paid run is badged Paid", () => {
    for (const s of STATUSES) expect(/paid/i.test(runStatusView(s).label)).toBe(s === "paid");
  });
});

describe("the run's facts", () => {
  it("the figure is sendable; net is named only when it differs", () => {
    const amount = (r: PayoutRunDetail) => runRows(r).find((x) => x.label === "Amount")?.value;
    expect(amount(run())).toBe("KES 12,345 (KES 12,345.50 on the run; only whole shillings go)");
    expect(amount(run({ net: kes(1_234_500) }))).toBe("KES 12,345");
  });

  it("a destination names the account and holder, never a bank", () => {
    expect(destinationText(run().destination)).toBe("Bank account 0123456789, Wanjiku Motors Ltd");
    expect(destinationText({ method: "mpesa", detail: "0712345678", account_name: "Amina" })).toBe("M-Pesa 0712345678, Amina");
  });

  it("a hire shows its dates, an order says so, and a missing plate never shows a dash", () => {
    expect(lineView(line())).toMatchObject({ title: "CB-261201-001, KDA 123A", detail: "Amina Otieno, 1 Dec 2026 to 4 Dec 2026", net: "KES 12,345.50" });
    const order = lineView(line({ booking_id: null, vehicle_registration: "PARTS ORDER" }));
    expect(order.title).toBe("CB-261201-001, Parts order");
    expect(order.detail).toMatch(/, order 1 Dec/);
    expect(lineView(line({ vehicle_registration: String.fromCharCode(0x2014) })).title).toBe("CB-261201-001");
    expect(lineView(line({ vehicle_registration: "DRIVER" })).title).toContain("Driver only");
  });

  it("the dock says where the run stands, and never more than the status proves", () => {
    const now = new Date("2026-12-10T10:00:00.000Z");
    expect(runWords(run(), now)).toBe("Waiting to be paid.");
    expect(runWords(run({ can_pay: false }), now)).toContain("aren't set up on this server");
    expect(runWords(failedRun(), now)).toBe("The payment failed: Gateway timeout. It may still have gone.");
    expect(runWords(failedRun({ can_pay: false }), now)).toContain("Pay is off");
    expect(runWords(run({ status: "paid", paid_at: "2026-12-10T09:00:00.000Z" }), now)).toBe("Paid 10 Dec 2026, 12:00.");
    for (const r of [run(), failedRun(), run({ status: "processing", last_attempt: attempt({ status: "pending" }) })]) {
      expect(runWords(r, now)).not.toMatch(/refused|\bsent\b|nothing (moved|left)|\bPaid\b/);
    }
  });

  it("a run stuck past a day goes to the owner, handed over or not", () => {
    const sending = run({ status: "processing", last_attempt: attempt({ status: "processing" }) });
    expect(runWords(sending, new Date("2026-12-11T08:59:00.000Z"))).toBe("Sending since 10 Dec 2026, 12:00. Waiting for the bank's answer.");
    expect(runWords(sending, new Date("2026-12-11T09:01:00.000Z"))).toContain("No answer from the bank. Tell the owner.");
    const never = run({ status: "processing", last_attempt: attempt({ status: "pending", sent_at: null }) });
    expect(runWords(never, new Date("2026-12-12T09:00:00.000Z"))).toBe("Started 10 Dec 2026, 12:00. Not shown as handed to the bank. Tell the owner.");
    expect(runWords(never, new Date("2026-12-10T09:05:00.000Z"))).toBe("Started 10 Dec 2026, 12:00. Not shown as handed to the bank.");
    expect(attemptView(never.last_attempt!).title).toBe("Started. Not shown as handed to the bank.");
    expect(attemptView(attempt({ status: "pending" })).title).toBe("Waiting for the bank's answer");
  });

  it("a run with under a shilling to send offers no Pay and says why", () => {
    const small = run({ sendable: kes(0), net: kes(50) });
    expect(payable(small)).toBe(false);
    expect(runWords(small)).toBe("This run is under one shilling, so there is nothing to send.");
    expect(payable(run())).toBe(true);
    for (const r of [run({ can_pay: false }), run({ status: "processing" }), run({ status: "paid" })]) expect(payable(r)).toBe(false);
  });

  it("a run on its way is re-read every 10 seconds, for 2 minutes", () => {
    expect(watchEvery("processing", true)).toBe(10_000);
    expect(watchEvery("processing", false)).toBe(false);
    for (const s of ["scheduled", "paid", "failed", undefined] as const) expect(watchEvery(s, true)).toBe(false);
    expect(WATCH_FOR_MS).toBe(120_000);
  });
});

describe("the pay sheet", () => {
  const fields = (r: PayoutRunDetail, over: { ticked?: boolean; busy?: boolean; unclear?: boolean } = {}) =>
    html(createElement(PayFields, { run: r, retry: isRetry(r) || over.unclear === true, unclear: false, ticked: false, busy: false, onTick: () => {}, ...over }));

  it("names the sendable figure and the account, never net, a bank or a total", () => {
    expect(payTitle(run())).toBe("Send KES 12,345?");
    const out = text(fields(failedRun()));
    expect(out).toContain("To Bank account 0123456789, Wanjiku Motors Ltd.");
    expect(out).toContain("This is real money from CRAL's account. It can't be called back from here.");
    expect(out).not.toMatch(/12,345\.50|Equity|Pesalink|Co-op|%/);
  });

  it("a first payment has no tick", () => {
    expect(isRetry(run())).toBe(false);
    expect(fields(run())).not.toContain("checkbox");
  });

  it("a retry says it may still have gone, what to look for, and asks for the tick", () => {
    const out = fields(failedRun());
    expect(text(out)).toContain("The payment failed: Gateway timeout. It may still have gone.");
    expect(text(out)).toContain('Look in CRAL\'s bank statement for KES 12,345 and "CRAL payout PO-0042".');
    expect(text(out)).toContain(CHECKED_WORDS);
    expect(out).toContain('type="checkbox"');
    expect(fields(failedRun(), { busy: true })).toMatch(/<input[^>]*disabled=""/);
    expect(payoutService).toContain("`CRAL payout ${run.ref}`");
  });

  it("looks for the last attempt's own figure, and says so without a reason", () => {
    expect(retryWords(failedRun({ last_attempt: attempt({ sent: kes(99_900), failure_reason: null }) }), false)).toEqual([
      "The payment failed. It may still have gone.",
      'Look in CRAL\'s bank statement for KES 999 and "CRAL payout PO-0042".',
    ]);
  });

  it("after an unclear press it warns and asks for the tick, though no attempt shows", () => {
    const out = fields(run(), { unclear: true });
    expect(text(out)).toContain("We couldn't confirm the last press. It may have gone.");
    expect(text(out)).toContain('Look in CRAL\'s bank statement for KES 12,345 and "CRAL payout PO-0042".');
    expect(text(out)).not.toContain("The payment failed");
    expect(out).toContain('type="checkbox"');
  });

  it("Send is off while busy, checking, offline, not payable, or a retry is unticked", () => {
    const base = { busy: false, checking: false, online: true, run: run(), retry: false, ticked: false };
    expect(canSend(base)).toBe(true);
    for (const over of [{ busy: true }, { checking: true }, { online: false }, { run: run({ can_pay: false }) }, { run: run({ sendable: kes(0) }) }, { retry: true }]) {
      expect(canSend({ ...base, ...over })).toBe(false);
    }
    expect(canSend({ ...base, retry: true, ticked: true })).toBe(true);
    // A waiting run with an attempt behind it is still a retry.
    expect(isRetry(run({ attempts: [attempt()] }))).toBe(true);
  });

  it("the id alone, or the count alone, is a new attempt", () => {
    const base = payBase(failedRun());
    expect(attemptAdded(base, failedRun())).toBe(false);
    expect(attemptAdded(base, { attempts: [two], last_attempt: two })).toBe(true);
    expect(attemptAdded(base, { attempts: [attempt(), attempt()], last_attempt: attempt() })).toBe(true);
  });

  it("an answer speaks by its status, and never says whose no it was", () => {
    expect(payAnswer("paid")).toEqual({ note: true, words: PAID_WORDS });
    expect(payAnswer("processing").words).toBe("Payment started. Waiting for the bank's answer.");
    expect(payAnswer("failed")).toMatchObject({ note: false });
    expect(payAnswer("failed").words).toMatch(/The payment failed\. It may still have gone/);
    expect(viewSrc + partsSrc + paySrc).not.toMatch(/"[^"]*bank answered no/i);
  });
});

describe("what Pay can refuse", () => {
  it.each([
    [503, "payout_rail_unconfigured", /aren't set up on this server/],
    [409, "payout_run_not_payable", /isn't waiting to be paid any more/],
    [404, "payout_run_not_found", /isn't on file/],
    [409, "idempotency_in_progress", /still being worked on/],
    [422, "bank_details_missing", /no bank on file/],
    [422, "bank_code_unknown", /no bank code/],
    [422, "payout_phone_invalid", /isn't a Kenyan mobile number/],
    [422, "payout_amount_zero", /under one shilling/],
  ])("%i %s has its own words", (status, code, words) => {
    const r = payRefusal(apiError(status, code));
    expect(r?.words).toMatch(words);
    expect(r?.words).not.toMatch(/raw server text|\bsent\b|refused|nothing moved/);
    expect(r?.hold).toBe(code === "idempotency_in_progress");
    expect(disbursements + payoutService + idempotency).toContain(`"${code}"`);
  });

  it("covers every code the API can throw before an attempt is written", () => {
    const start = disbursements.indexOf("function routeFor");
    const end = disbursements.indexOf("export async function createRefundDisbursement");
    const codes = [...disbursements.slice(start, end).matchAll(/code: "([a-z_]+)"/g)].map((m) => m[1]!);
    expect(codes.length).toBeGreaterThanOrEqual(6);
    for (const c of codes) expect(payRefusal(apiError(422, c)), c).not.toBeNull();
  });

  it("a 403 is a refusal; anything unexplained proves nothing", () => {
    expect(payRefusal(apiError(403, "forbidden"))?.words).toContain("Your account can't pay this run");
    for (const e of [apiError(500, "internal_error"), apiError(504, "unknown_error"), apiError(409, "idempotency_conflict"), apiError(400, "constructor"), new TypeError("Failed to fetch"), null]) {
      expect(payRefusal(e)).toBeNull();
    }
  });
});

describe("the re-read always ends", () => {
  it("so does a press: an error in time, whatever it was waiting for", async () => {
    expect(await endBy(Promise.resolve(1), 45_000)).toBe(1);
    await expect(endBy(Promise.reject(new Error("x")), 45_000)).rejects.toThrow("x");
    vi.useFakeTimers();
    const hung = endBy(new Promise(() => {}), 45_000).catch((e: unknown) => payRefusal(e));
    await vi.advanceTimersByTimeAsync(45_000);
    // Proves nothing: an unclear press.
    expect(await hung).toBeNull();
    vi.useRealTimers();
  });

  it("the run, or null on a failure, an empty or foreign answer, or no answer in time", async () => {
    expect(await readRun("por_1", () => Promise.resolve(run()))).toMatchObject({ id: "por_1" });
    expect(await readRun("por_1", () => Promise.reject(new Error("x")))).toBeNull();
    expect(await readRun("por_1", () => Promise.resolve(null))).toBeNull();
    expect(await readRun("por_1", () => Promise.resolve(run({ id: "por_2" })))).toBeNull();
    vi.useFakeTimers();
    const hung = readRun("por_1", () => new Promise(() => {}));
    await vi.advanceTimersByTimeAsync(35_000);
    expect(await hung).toBeNull();
    vi.useRealTimers();
  });
});

describe("same calls, body and key as v1", () => {
  it("the pay call: its path, empty body and the caller's key, once", async () => {
    const calls: Array<[string, unknown]> = [];
    vi.stubGlobal("window", { sessionStorage: { getItem: () => null } });
    vi.stubGlobal("fetch", (url: string, init: unknown) => {
      calls.push([url, init]);
      return Promise.resolve(new Response(JSON.stringify(run()), { status: 200 }));
    });
    const answer = await payPayoutRun("por_1", "adm-1");
    vi.unstubAllGlobals();
    expect(answer.id).toBe("por_1");
    expect(calls).toHaveLength(1);
    expect(calls[0]![0]).toMatch(/\/admin\/payout-runs\/por_1\/pay$/);
    expect(calls[0]![1]).toMatchObject({ method: "POST", body: "{}", headers: { "Idempotency-Key": "adm-1" } });
    expect(flat(payoutRoutes)).toContain('"/admin/payout-runs/:id/pay",guard,requireIdempotencyKey()');
  });

  it("the query keys", () => {
    expect(runKey("por_1")).toEqual(["admin", "payout-runs", "por_1"]);
    expect(listKey("open")).toEqual(["admin", "payout-runs", "list", "open"]);
  });

  it("a press is never parked offline to go later, nor retried", () => {
    expect(PAY_MUTATION).toEqual({ networkMode: "always", retry: false });
  });
});

describe("roles", () => {
  const links = (role: "admin_finance" | "admin_support" | "admin_reviewer" | "admin_sales" | "admin_super") =>
    opsMenu({ role, assigned_queues: ["merchants", "bookings"] }).groups.flatMap((g) => g.links.map((l) => l.to));

  it("payouts are for Finance and the owner, as the API's guard", () => {
    for (const r of ["admin_finance", "admin_super"] as const) expect(links(r)).toContain("/payouts");
    for (const r of ["admin_support", "admin_reviewer", "admin_sales"] as const) expect(links(r)).not.toContain("/payouts");
    expect(flat(payoutRoutes)).toContain('requireAdmin({role:["admin_finance"]})');
  });

  it("Finance gets no link it can't open; the owner does", () => {
    const finance = { role: "admin_finance" as const, assigned_queues: ["merchants", "bookings"] };
    const owner = { role: "admin_super" as const, assigned_queues: [] };
    expect(pageLink(finance, "/merchants", "mer_1")).toBeNull();
    expect(pageLink(finance, "/bookings", "bkg_1")).toBeNull();
    expect(pageLink(undefined, "/merchants", "mer_1")).toBeNull();
    expect(pageLink(owner, "/merchants", "mer_1")).toBe("/merchants/mer_1");
    expect(pageLink(owner, "/bookings", "bkg_1")).toBe("/bookings/bkg_1");
    expect(pageLink(owner, "/bookings", null)).toBeNull();
  });
});

describe("renders", () => {
  const list = (over: Partial<FrameProps> = {}) =>
    html(
      createElement(QueueList<string>, {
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
        title: "Payouts",
        lede: "Runs.",
        filters: payoutFilters(undefined),
        filter: "open",
        onFilter: () => {},
        waitingFilter: "open",
        waitingBody: "No payouts waiting.",
        noun: PAYOUT_NOUN,
        order: "oldest first",
        items: [payoutItem(run())],
        total: null,
        ...over,
      }),
    );

  it("the list: rows, loading, empty, error, offline and 403", () => {
    expect(list()).toContain('href="/payouts/por_1"');
    expect(text(list())).toContain("Showing the first 1 payout, oldest first. More to load.");
    expect(list({ loaded: false, items: [] })).toContain('aria-label="Loading payouts"');
    expect(text(list({ items: [], hasMore: false }))).toContain("No payouts waiting.");
    expect(text(list({ loaded: false, error: true, items: [] }))).toContain("Try again");
    expect(text(list({ loaded: false, online: false, items: [] }))).toMatch(/offline/i);
    const no = text(list({ loaded: false, error: true, forbidden: true, items: [] }));
    expect(no).toContain("Your account can't open this");
    expect(no).not.toContain("Try again");
  });

  it("the run: 403, 404, error and offline", () => {
    const load = (error: unknown, online = true) =>
      html(
        createElement(CaseLoadState, {
          heading: "Payout run",
          backTo: "/payouts",
          backLabel: "Back to payouts",
          missingTitle: "That isn't on file",
          missing: "No payout run has this link.",
          errorNoun: "that payout",
          error,
          isError: true,
          online,
          onRetry: () => {},
        }),
      );
    const no = text(load(apiError(403, "forbidden")));
    expect(no).toContain("Your account can't open this");
    expect(no).not.toContain("Try again");
    expect(text(load(apiError(404, "payout_run_not_found")))).toContain("That isn't on file");
    expect(text(load(apiError(500, "internal_error")))).toContain("Couldn't load that payout");
    expect(text(load(null, false))).toMatch(/offline/i);
    expect(load(null).match(/<h1\b/g)).toHaveLength(1);
  });

  it("attempts and jobs: the API's figures, commission in shillings, a link only when allowed", () => {
    const attempts = text(html(createElement(AttemptsSection, { attempts: [attempt(), attempt({ id: "dsb_0", status: "success", failure_reason: null, provider_transaction_id: "TX9" })] })));
    expect(attempts).toContain("Failed. It may still have gone.");
    expect(attempts).toContain("Reason given: Gateway timeout.");
    expect(attempts).toContain("Reference TX9");
    expect(attempts).not.toContain("Equity");
    const jobs = (to: string | null) => html(createElement(JobsSection, { lines: [line()], linkFor: () => to }));
    expect(text(jobs(null))).toContain("KES 15,000 less CRAL commission KES 2,654.50 (Ops only)");
    expect(jobs(null)).not.toContain("href");
    expect(jobs("/bookings/bkg_1")).toContain('href="/bookings/bkg_1"');
  });

  it("no percentage and no banned character anywhere", () => {
    const out = [
      list(),
      ...[run(), failedRun()].flatMap((r) => [
        html(createElement(FactSection, { id: "payout", title: "The payout", rows: runRows(r) })),
        html(createElement(AttemptsSection, { attempts: r.attempts })),
        html(createElement(JobsSection, { lines: r.lines, linkFor: () => null })),
        html(createElement(PayFields, { run: r, retry: true, unclear: true, ticked: true, busy: false, onTick: () => {} })),
      ]),
    ].join("");
    expect(out).not.toContain("%");
    expect(out).not.toMatch(BANNED);
    for (const src of [viewSrc, paySrc, partsSrc, queuePage, runPage]) {
      expect(src).not.toMatch(BANNED);
      expect(src).not.toContain("%");
    }
  });
});
