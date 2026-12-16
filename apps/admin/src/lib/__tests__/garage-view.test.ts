import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import garageRoutes from "../../../../api/src/modules/garage/routes.ts?raw";
import garageSchemas from "../../../../api/src/modules/garage/schemas.ts?raw";
import garageOrders from "../../../../api/src/modules/garage/orders.ts?raw";
import queuePage from "../../pages/garage-orders/Queue.tsx?raw";
import casePage from "../../pages/garage-orders/Case.tsx?raw";
import apiSrc from "../garage-orders-api.ts?raw";
import viewSrc from "../garage-view.ts?raw";
import orderPartsSrc from "../../components/console/review/OrderParts.tsx?raw";
import { opsMenu } from "../../components/console/ops-menu.js";
import { CaseLoadState } from "../../components/console/review/CaseParts.js";
import { FactSection, GarageKindChips, QuoteSection, SettleFields } from "../../components/console/review/OrderParts.js";
import { QueueList, type QueueListProps } from "../../components/console/review/QueueList.js";
import { ApiClientError } from "../api.js";
import type { AdminGarageOrder, AdminOrderQuote, GarageOrderStatus } from "../garage-orders-api.js";
import {
  GARAGE_FILTERS,
  GARAGE_KINDS,
  GARAGE_NOUN,
  SETTLE_FAILED_WORDS,
  SETTLE_NOTE_MAX,
  SETTLE_NOTE_MIN,
  afterSettleFailure,
  alreadySettledWords,
  canSettle,
  garageHeading,
  garageItem,
  garageJobRows,
  garageMoneyFoot,
  garageMoneyRows,
  garageMoneyState,
  garageProblem,
  garageQuoteFoot,
  garageQuoteRows,
  garageQuoteWords,
  garageQuotes,
  garageRowMoney,
  garageStatusView,
  garageStatusWords,
  garageTimeline,
  promptWords,
  settleChoices,
  settlePoint,
  settledToast,
} from "../garage-view.js";

/**
 * Phase 7 O3b: Ops garage jobs list and case on v2. Pins the filters and
 * words against the API's enum, the money labelled by status (no "keeps"
 * and no "paid" on a refunded or cancelled job), the settle sheet (no
 * figure on a refund), v1's calls, keys and Idempotency-Key, role scoping
 * unchanged, and the renders.
 */

type FrameProps = Extract<QueueListProps<string>, { filters: object }>;
// eslint-disable-next-line no-control-regex -- the test bans control bytes on purpose
const BANNED = /[\u2013\u2014\u2026\u00b7\u2212\u2192\u203a\u2190\u0000-\u0008\u000b\u000c\u000e-\u001f]/;
const flat = (src: string) => src.replace(/\s+/g, "").replace(/,([\])}])/g, "$1");
const html = (el: ReactElement) => renderToStaticMarkup(createElement(MemoryRouter, null, el) as ReactElement);
const text = (markup: string) =>
  markup
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");

const STATUSES: GarageOrderStatus[] = ["awaiting_payment", "paid", "in_progress", "ready", "completed", "problem", "cancelled", "refunded"];
const kes = (amount: number) => ({ amount, currency: "KES" });

const quote = (over: Partial<AdminOrderQuote> = {}): AdminOrderQuote => ({
  id: "qte_1",
  kind: "original",
  status: "accepted",
  lines: [
    { kind: "part", description: "Brake pads", amount: kes(400_000) },
    { kind: "labour", description: "Fitting", amount: kes(100_050) },
  ],
  total: kes(500_050),
  commission: kes(50_000),
  days_needed: 1,
  part_condition: null,
  fulfilment: null,
  note: null,
  sent_at: "2026-12-04T08:00:00.000Z",
  valid_until: "2026-12-11T08:00:00.000Z",
  expired: false,
  accepted_at: "2026-12-04T21:30:00.000Z",
  paid_at: "2026-12-05T08:00:00.000Z",
  ...over,
});

const job = (over: Partial<AdminGarageOrder> = {}): AdminGarageOrder => ({
  id: "ord_1",
  ref: "G-261205-001",
  status: "problem",
  kind: "service",
  request_id: "qrq_1",
  service_type: "mechanical",
  part_name: null,
  part_condition: null,
  fulfilment: null,
  delivery_address: null,
  description: "Brakes squeal",
  car: { make: "Toyota", model: "Axio", year: 2015, plate: "KDA 123A" },
  outlet: { id: "out_1", name: "Kamau Motors", address: "Kirinyaga Road", county: "Nairobi" },
  customer_first_name: "Wanjiru",
  customer_phone: "+254712345678",
  merchant_id: "mch_1",
  quotes: [quote()],
  total: kes(500_050),
  commission: kes(50_000),
  merchant_net: kes(450_050),
  amount_due: null,
  payment: { status: "success", quote_id: "qte_1", amount: kes(500_050), receipt: "TLA1B2C3D4", failure_reason: null },
  paid_at: "2026-12-05T08:00:00.000Z",
  started_at: "2026-12-05T09:00:00.000Z",
  ready_at: null,
  auto_confirm_at: null,
  completed_at: null,
  confirmed_by: null,
  cancelled_at: null,
  problem_raised_at: "2026-12-06T21:30:00.000Z",
  problem_note: "Still squeals",
  resolved_at: null,
  resolution_note: null,
  created_at: "2026-12-04T21:30:00.000Z",
  ...over,
});

const part = (over: Partial<AdminGarageOrder> = {}) =>
  job({ kind: "part", ref: "P-261205-002", service_type: null, part_name: "Side mirror", part_condition: "oem", fulfilment: "delivered", delivery_address: "Yaya Centre", ...over });

const inStatus = (status: GarageOrderStatus) =>
  job({ status, ...(status === "awaiting_payment" || status === "cancelled" ? { paid_at: null, payment: null, quotes: [quote({ paid_at: null })] } : {}) });

const labels = (rows: Array<{ label: string }>) => rows.map((r) => r.label);
const valueOf = (rows: Array<{ label: string; value: string }>, label: string) => rows.find((r) => r.label === label)?.value;

describe("filters and status words", () => {
  const apiEnum = (/ORDER_STATUSES = \[([^\]]+)\]/.exec(garageSchemas)?.[1] ?? "").match(/"([a-z_]+)"/g)?.map((s) => s.slice(1, -1));

  it("the statuses are the API's", () => {
    expect([...(apiEnum ?? [])].sort()).toEqual([...STATUSES].sort());
  });

  it("keep v1's filters and kinds, keys, labels and order", () => {
    expect(GARAGE_FILTERS.map((f) => [f.key, f.label])).toEqual([
      ["problem", "Problems"],
      ["ready", "Ready"],
      ["in_progress", "In progress"],
      ["paid", "Paid, not started"],
      ["awaiting_payment", "Awaiting payment"],
      ["completed", "Completed"],
      ["refunded", "Refunded"],
      ["all", "All"],
    ]);
    expect(GARAGE_KINDS.map((k) => [k.key, k.label])).toEqual([
      ["all", "Garage and parts"],
      ["service", "Garage"],
      ["part", "Parts"],
    ]);
    for (const f of GARAGE_FILTERS) if (f.key !== "all") expect(apiEnum).toContain(f.key);
  });

  it("name every status for a garage job", () => {
    expect(STATUSES.map((status) => garageStatusView(job({ status })).label)).toEqual([
      "Awaiting payment",
      "Paid, not started",
      "In progress",
      "Ready, awaiting confirm",
      "Completed",
      "Problem raised",
      "Cancelled",
      "Refunded",
    ]);
    for (const status of STATUSES) expect(garageStatusView(job({ status })).tone).not.toBe("boosted");
  });

  it("a parts order has its own words for a problem, ready and paid, as v1", () => {
    expect(garageStatusView(part({ status: "problem" })).label).toBe("Wrong part disputed");
    expect(garageStatusView(part({ status: "ready" })).label).toBe("Delivered, awaiting confirm");
    expect(garageStatusView(part({ status: "ready", fulfilment: "fitted" })).label).toBe("Fitted, awaiting confirm");
    expect(garageStatusView(part({ status: "paid" })).label).toBe("Paid, not handed over");
    expect(garageStatusView(part({ status: "refunded" })).label).toBe("Refunded");
  });

  it("the dock has words for every status, none saying paid or keeps on a refunded or cancelled job", () => {
    for (const status of STATUSES) for (const o of [job({ status }), part({ status })]) expect(garageStatusWords(o)).toMatch(/\.$/);
    expect(garageStatusWords(job({ status: "refunded" }))).toBe("Settled with a refund.");
    expect(garageStatusWords(job({ status: "cancelled" }))).toBe("Cancelled by the customer.");
  });
});

describe("money, labelled by status", () => {
  it("every status gets its own labels", () => {
    expect(STATUSES.map((s) => [s, labels(garageMoneyRows({ ...inStatus(s), payment: null }))])).toEqual([
      ["awaiting_payment", ["Order total (not paid)", "CRAL commission once paid (Ops only)", "Garage would keep"]],
      ["paid", ["Paid by the customer", "CRAL commission (Ops only)", "Garage keeps"]],
      ["in_progress", ["Paid by the customer", "CRAL commission (Ops only)", "Garage keeps"]],
      ["ready", ["Paid by the customer", "CRAL commission (Ops only)", "Garage keeps"]],
      ["completed", ["Paid by the customer", "CRAL commission (Ops only)", "Garage keeps"]],
      ["problem", ["Paid by the customer", "CRAL commission (Ops only)", "Garage keeps if you release it"]],
      ["cancelled", ["Order total", "CRAL commission on record (Ops only)", "Garage's share on record"]],
      ["refunded", ["Order total", "CRAL commission on record (Ops only)", "Garage's share on record"]],
    ]);
    expect(labels(garageMoneyRows(part({ status: "completed", payment: null })))).toContain("Dealer keeps");
  });

  it("a refunded or cancelled job says neither keeps nor paid anywhere on the page, paid_at or not", () => {
    for (const status of ["refunded", "cancelled"] as const) {
      for (const paid_at of ["2026-12-05T08:00:00.000Z", null]) {
        for (const base of [job({ status, paid_at }), part({ status, paid_at })]) {
          const item = garageItem(base, "all");
          const words = [
            ...garageMoneyRows(base),
            ...garageJobRows(base),
            ...garageTimeline(base),
            ...garageQuotes(base).flatMap((q) => [...garageQuoteRows(q), { label: garageQuoteWords(q, status), value: garageQuoteFoot(q) ?? "" }]),
          ]
            .map((r) => `${r.label} ${r.value}`)
            .concat(item.name, garageStatusWords(base))
            .join(" | ");
          expect(words).not.toMatch(/\bpaid\b|\bkeeps?\b|\bnets?\b/i);
        }
      }
    }
  });

  it("Paid by the customer needs the API's paid_at", () => {
    for (const status of STATUSES) {
      const rows = labels(garageMoneyRows(job({ status, paid_at: null })));
      expect(rows).not.toContain("Paid by the customer");
      expect(garageMoneyState({ status, paid_at: null })).not.toBe("paid");
    }
  });

  it("every figure is the API's own, with cents", () => {
    const rows = garageMoneyRows(job({ amount_due: kes(120_000) }));
    expect(valueOf(rows, "Paid by the customer")).toBe("KES 5,000.50");
    expect(valueOf(rows, "CRAL commission (Ops only)")).toBe("KES 500");
    expect(valueOf(rows, "Garage keeps if you release it")).toBe("KES 4,500.50");
    expect(valueOf(rows, "Due now")).toBe("KES 1,200");
    expect(valueOf(rows, "Latest M-Pesa prompt")).toBe("Went through, KES 5,000.50, TLA1B2C3D4");
  });

  it("the prompt has words for every state, and why it failed", () => {
    const p = (status: string, failure_reason: string | null = null) => promptWords({ status, quote_id: null, amount: kes(100), receipt: null, failure_reason });
    expect(p("pending")).toBe("Sent, waiting for the customer, KES 1");
    expect(p("failed", "Not enough money")).toBe("Failed, KES 1, Not enough money");
    expect(p("cancelled")).toBe("Cancelled, KES 1");
    expect(p("expired")).toBe("Expired, KES 1");
  });

  it("a closed job says what its figures are", () => {
    expect(garageMoneyFoot("refunded")).toBe("These figures are from before the refund. What was sent back isn't shown here.");
    expect(garageMoneyFoot("cancelled")).toContain("A payment that arrived after it closed is due back to the customer");
    for (const s of STATUSES) if (s !== "refunded" && s !== "cancelled") expect(garageMoneyFoot(s)).toBeUndefined();
  });

  it("the list's figure follows the status", () => {
    expect(STATUSES.map((s) => garageRowMoney(inStatus(s)))).toEqual([
      "KES 5,000.50, not paid",
      "Paid KES 5,000.50",
      "Paid KES 5,000.50",
      "Paid KES 5,000.50",
      "Paid KES 5,000.50",
      "Paid KES 5,000.50",
      "Order total KES 5,000.50",
      "Order total KES 5,000.50",
    ]);
  });

  it("sums nothing, and never reads a rate, a percentage or a deposit", () => {
    for (const src of [viewSrc, casePage, queuePage, orderPartsSrc]) {
      expect(src).not.toMatch(/\.deposit|deposit_|COMMISSION_RATE|\.reduce\(|\.amount\s*[-+*/]|\/\s*100\b|\d%/);
    }
  });
});

describe("rows and the case's facts", () => {
  it("a row is named in full: ref, work, where, car, who, when, money, status", () => {
    const item = garageItem(job(), "problem");
    expect(item.to).toBe("/garage-orders/ord_1");
    expect(item.name).toBe("G-261205-001 Mechanical repair, Kamau Motors, Nairobi, KDA 123A, Wanjiru, Raised 7 Dec 2026, Paid KES 5,000.50, Problem raised");
  });

  it("Raised only on the problem filter, else Opened, as v1", () => {
    expect(garageItem(job(), "all").side).toBe("Opened 5 Dec 2026");
    expect(garageItem(job({ problem_raised_at: null }), "problem").side).toBe("Opened 5 Dec 2026");
    expect(garageItem(part({ outlet: null, car: null, customer_first_name: null }), "all").sub).toBe("Dealer");
  });

  it("the heading and job facts keep v1's fields", () => {
    expect(garageHeading(job())).toBe("Mechanical repair, 2015 Toyota Axio");
    expect(garageHeading(part({ car: null }))).toBe("Part: Side mirror");
    expect(labels(garageJobRows(job()))).toEqual(["Customer", "Car", "Garage", "What the customer asked for"]);
    expect(valueOf(garageJobRows(part()), "The part")).toBe("OEM, delivered to Yaya Centre");
    expect(valueOf(garageJobRows(part({ fulfilment: "fitted" })), "The part")).toBe("OEM, fitted at the dealer");
    const bare = garageJobRows(job({ customer_first_name: null, customer_phone: null, car: null, outlet: null, description: null }));
    expect(bare).toEqual([
      { label: "Customer", value: "Not given, no phone on file" },
      { label: "Car", value: "Not on file" },
      { label: "Garage", value: "Not on file" },
    ]);
  });

  it("the problem while it waits, and how it was settled after", () => {
    const p = garageProblem(job());
    expect(p?.title).toBe("The customer raised a problem");
    expect(p?.rows).toEqual([
      { label: "The customer said", value: "Still squeals" },
      { label: "Raised", value: "7 Dec 2026, 00:30" },
    ]);
    expect(p?.foot).toContain("The money stays with CRAL until you settle it.");
    expect(garageProblem(part())?.title).toBe("The customer says it's the wrong part");
    expect(garageProblem(job({ status: "refunded", resolution_note: "Work not done" }))).toEqual({
      title: "Problem and how it was settled",
      rows: [
        { label: "The customer said", value: "Still squeals" },
        { label: "Ops note", value: "Work not done" },
      ],
    });
    expect(garageProblem(job({ status: "completed", problem_note: null }))).toBeNull();
  });

  it("shows v1's quotes, with lines and the API's total", () => {
    const all = (["sent", "accepted", "declined", "withdrawn", "superseded"] as const).map((status) => quote({ id: status, status, paid_at: null }));
    expect(garageQuotes({ quotes: all }).map((q) => q.id)).toEqual(["sent", "accepted"]);
    expect(garageQuoteRows(quote())).toEqual([
      { label: "Part: Brake pads", value: "KES 4,000" },
      { label: "Labour: Fitting", value: "KES 1,000.50" },
      { label: "Total, 1 day", value: "KES 5,000.50" },
    ]);
    expect(garageQuoteFoot(quote())).toBe("CRAL commission on this quote (Ops only): KES 500");
    expect(garageQuoteFoot(quote({ commission: null }))).toBeUndefined();
  });

  it("an open extra waits on the customer only while the job is in progress", () => {
    const sent = quote({ kind: "extra", status: "sent", paid_at: null });
    expect(garageQuoteWords(sent, "in_progress")).toBe("Sent, waiting on the customer");
    expect(garageQuoteWords({ ...sent, expired: true }, "in_progress")).toBe("Sent, now expired");
    expect(garageQuoteWords(sent, "problem")).toBe("Sent, never answered");
    const accepted = quote({ kind: "extra", paid_at: null });
    expect(garageQuoteWords(accepted, "in_progress")).toBe("Accepted, no payment yet");
    expect(garageQuoteWords(accepted, "refunded")).toBe("Accepted, not paid into this job");
    expect(garageQuoteWords(quote({ paid_at: null }), "awaiting_payment")).toBe("Accepted, no payment yet");
    expect(garageQuoteWords(quote(), "completed")).toBe("Payment received 5 Dec 2026, 11:00");
  });

  it("the timeline has only what happened, in Nairobi, each label once", () => {
    const rows = garageTimeline(job({ status: "completed", ready_at: "2026-12-05T10:00:00.000Z", resolved_at: "2026-12-08T08:00:00.000Z", completed_at: "2026-12-08T08:00:00.000Z", confirmed_by: "ops" }));
    expect(labels(rows)).toEqual(["Quote accepted", "Payment received", "Garage started", "Garage marked ready", "Problem raised", "Settled by Ops", "Completed, released by Ops"]);
    expect(valueOf(rows, "Quote accepted")).toBe("5 Dec 2026, 00:30");
    expect(new Set(labels(rows)).size).toBe(rows.length);
    expect(labels(garageTimeline(job({ status: "ready", auto_confirm_at: "2026-12-08T10:00:00.000Z" })))).toContain("Confirms itself if the customer says nothing");
    expect(labels(garageTimeline(job({ completed_at: "2026-12-08T08:00:00.000Z", confirmed_by: "auto" })))).toContain("Completed by itself, 72 h after ready");
  });
});

describe("the settle sheet", () => {
  const fields = (over: Partial<Parameters<typeof SettleFields>[0]> = {}) =>
    html(createElement(SettleFields, { order: job(), outcome: null, note: "", busy: false, onOutcome: () => {}, onNote: () => {}, ...over }));
  const radios = (out: string) => out.match(/<input[^>]*type="radio"[^>]*>/g) ?? [];

  it("release names the API's merchant_net; refund names no figure at all", () => {
    expect(settlePoint(job(), "release")).toBe("The job completes and the garage is paid KES 4,500.50 in its next payout run.");
    expect(settlePoint(part(), "release")).toContain("the dealer is paid KES 4,500.50");
    for (const o of [job(), part()]) {
      const words = settlePoint(o, "refund");
      expect(words).not.toMatch(/KES|\d|in all|total|every payment/i);
      expect(words).toContain("Any already sent back isn't sent again.");
    }
  });

  it("starts with nothing picked: two labelled radios in a fieldset, and a labelled note", () => {
    const out = fields();
    expect(out).toMatch(/<fieldset[^>]*><legend[^>]*>How is it settled\?<\/legend>/);
    expect(radios(out)).toHaveLength(2);
    for (const r of radios(out)) expect(r).not.toMatch(/\schecked=""/);
    expect(text(out)).toContain("Release to the garage");
    expect(text(out)).toContain("Refund the customer");
    expect(text(out)).toContain("How it was settled. The customer and the garage both read this.");
    const textarea = /<textarea[^>]*>/.exec(out)?.[0] ?? "";
    const noteId = /\sid="([^"]+)"/.exec(textarea)?.[1];
    expect(out).toContain(`for="${noteId}"`);
    expect(textarea).toContain(`maxLength="${SETTLE_NOTE_MAX}"`);
    expect(out).not.toContain("KES");
    expect(out).not.toMatch(BANNED);
  });

  it("the picked outcome is checked and says what it does", () => {
    const release = fields({ outcome: "release" });
    expect(radios(release).find((r) => r.includes('value="release"'))).toMatch(/\schecked=""/);
    expect(radios(release).find((r) => r.includes('value="refund"'))).not.toMatch(/\schecked=""/);
    expect(text(release)).toContain("is paid KES 4,500.50");
    const refund = fields({ outcome: "refund", note: "Work not done" });
    expect(radios(refund).find((r) => r.includes('value="refund"'))).toMatch(/\schecked=""/);
    expect(text(refund)).not.toContain("KES");
    expect(text(refund)).toContain("Work not done");
  });

  it("is off while it is being sent", () => {
    const out = fields({ outcome: "refund", busy: true });
    expect(/<fieldset[^>]*>/.exec(out)?.[0]).toMatch(/\sdisabled=""/);
    expect(/<textarea[^>]*>/.exec(out)?.[0]).toMatch(/\sdisabled=""/);
  });

  it("settles only with an outcome, a 5-character note, online and not busy", () => {
    const ok = { busy: false, online: true, outcome: "release", note: "Agreed" } as const;
    expect(canSettle(ok)).toBe(true);
    expect(canSettle({ ...ok, outcome: null })).toBe(false);
    expect(canSettle({ ...ok, note: " four " })).toBe(false);
    expect(canSettle({ ...ok, note: "fives" })).toBe(true);
    expect(canSettle({ ...ok, online: false })).toBe(false);
    expect(canSettle({ ...ok, busy: true })).toBe(false);
  });

  it("the note's limits are the API's", () => {
    expect(flat(garageSchemas)).toContain(`note:z.string().trim().min(${SETTLE_NOTE_MIN},"Sayhowitwassettled.").max(${SETTLE_NOTE_MAX})`);
    expect(flat(garageSchemas)).toContain('outcome:z.enum(["release","refund"])');
    expect(settleChoices(job()).map((c) => [c.key, c.label, c.cta])).toEqual([
      ["release", "Release to the garage", "Release the money"],
      ["refund", "Refund the customer", "Send the refund"],
    ]);
    expect(settleChoices(part())[0]?.label).toBe("Release to the dealer");
  });

  it("the refund words match the API: a payment already sent back is skipped", () => {
    expect(garageOrders).toContain("skippedPayments.push");
  });

  it("after a failure: settled only when the job is known to have left problem", () => {
    expect(afterSettleFailure(null)).toEqual({ settled: false });
    expect(afterSettleFailure("problem")).toEqual({ settled: false });
    expect(afterSettleFailure("completed")).toEqual({ settled: true, words: "Already settled: released." });
    expect(afterSettleFailure("refunded")).toEqual({ settled: true, words: "Already settled: refunded." });
    expect(alreadySettledWords("cancelled")).toBe("Already settled.");
  });

  it("opens on the first radio, or the one already picked, and the note is required", () => {
    const focused = (out: string) => radios(out).filter((r) => r.includes("data-autofocus")).map((r) => /value="(\w+)"/.exec(r)?.[1]);
    expect(focused(fields())).toEqual(["release"]);
    expect(focused(fields({ outcome: "refund" }))).toEqual(["refund"]);
    expect(/<textarea[^>]*>/.exec(fields())?.[0]).toContain('aria-required="true"');
  });

  it("the toasts claim no amount and no money sent", () => {
    expect(settledToast("completed")).toBe("Settled and released.");
    expect(settledToast("refunded")).toBe("Settled as a refund.");
    expect(SETTLE_FAILED_WORDS).not.toMatch(/fail|didn't go through/);
  });
});

describe("same calls, body and key as v1", () => {
  const f = flat(casePage);

  it("the settle call, its body and one Idempotency-Key per attempt", () => {
    expect(flat(apiSrc)).toContain('returnapiPost<AdminGarageOrder>(`/admin/garage-orders/${id}/resolve`,input,{headers:{"Idempotency-Key":`adm-${crypto.randomUUID()}`}});');
    expect(f.match(/resolveGarageOrder\(/g)).toHaveLength(1);
    expect(f).not.toMatch(/Idempotency-Key"|randomUUID|retry:/);
    expect(flat(orderPartsSrc)).toContain("if(outcome)onConfirm({outcome,note:note.trim()});");
  });

  it("the list: v1's call, cursor and key, plus pages, under the prefix the case re-reads", () => {
    const q = flat(queuePage);
    // The Portal list (2026-12-16): the same key prefix, on the table's cursor paging.
    expect(q).toContain('key:["admin","garage-orders","list"]');
    expect(q).toContain('defaultTab:"problem"');
    expect(q).toContain("...(after?{cursor:after}:{}),pageSize:size");
    expect(f).toContain('invalidateQueries({queryKey:["admin","garage-orders","list"]})');
    const a = flat(apiSrc);
    expect(a).toContain('if(p.status&&p.status!=="all")q.set("status",p.status);if(p.kind&&p.kind!=="all")q.set("kind",p.kind);');
    expect(a).toContain("apiGet<AdminGarageOrder>(`/admin/garage-orders/${id}`)");
    expect(f).toContain('constkey=["admin","garage-orders",id];');
  });

  it("Settle only on a problem, locked offline and while a settle is on its way", () => {
    expect(f).toContain('constopen=o.status==="problem";');
    expect(f).toContain("constlocked=actionsLocked({online,pending});");
    expect(f).toContain("{settling&&open&&(<SettleSheet");
  });

  it("a failed settle keeps the picked outcome and note, focuses the heading and never waits on a paused query", () => {
    const onError = /onError:async[\s\S]*?\}\}\);/.exec(f)?.[0] ?? "";
    expect(onError).toContain("setSettling(false);");
    expect(onError).toContain("afterSettleFailure(");
    expect(onError).toContain("focusHeading();");
    expect(onError).not.toMatch(/setOutcome|setNote|fetchQuery/);
  });

  it("a settle re-reads the list and the Inbox, and the h1 can take focus", () => {
    expect(f).toContain("invalidateQueries({queryKey:INBOX_QUERY_KEY})");
    expect(f).toContain("<h1ref={headingRef}tabIndex={-1}");
  });
});

describe("role scoping (unchanged)", () => {
  const links = (role: "admin_finance" | "admin_support" | "admin_reviewer" | "admin_super") =>
    opsMenu({ role, assigned_queues: [] }).groups.flatMap((g) => g.links.map((l) => l.to));

  it("support, finance and the owner see garage jobs; a reviewer doesn't", () => {
    for (const role of ["admin_support", "admin_finance", "admin_super"] as const) expect(links(role)).toContain("/garage-orders");
    expect(links("admin_reviewer")).not.toContain("/garage-orders");
  });

  it("matches the API's guard, and finance settles too: the pages read no role", () => {
    expect(flat(garageRoutes)).toContain('constopsGuard=requireAdmin({role:["admin_support","admin_finance"]});');
    expect(flat(garageRoutes)).toContain('"/admin/garage-orders/:orderId/resolve",opsGuard,requireIdempotencyKey()');
    for (const src of [casePage, queuePage, viewSrc]) expect(src).not.toMatch(/useAuth|\.role\b|lib\/auth/);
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
  title: "Garage jobs and parts",
  lede: "Garage jobs and spare parts.",
  banner: createElement(GarageKindChips, { kind: "all", onKind: () => {} }),
  filters: GARAGE_FILTERS,
  filter: "problem",
  onFilter: () => {},
  waitingFilter: "problem",
  waitingBody: "No problems waiting. Nothing to settle.",
  noun: GARAGE_NOUN.all,
  order: "newest opened first",
  items: [garageItem(job(), "problem"), garageItem(part({ id: "ord_2" }), "problem")],
  total: null,
  ...over,
});

const buttonTag = (markup: string, label: string): string => {
  const at = markup.indexOf(`>${label}<`);
  if (at < 0) return "";
  const start = markup.lastIndexOf("<button", at);
  return start < 0 ? "" : markup.slice(start, markup.indexOf(">", start) + 1);
};

describe("list render", () => {
  it("draws one h1, both labelled chip rows, one named link per row and Show more", () => {
    const out = html(createElement(QueueList<string>, listProps()));
    expect(out.match(/<h1\b/g)).toHaveLength(1);
    expect(out).toContain('aria-label="Garage or parts"');
    expect(out).toContain('aria-label="Filter garage jobs and parts"');
    expect(out.match(/aria-pressed="true"/g)).toHaveLength(2);
    expect(out.match(/href="\/garage-orders\/ord_1"/g)).toHaveLength(1);
    expect(out.match(/href="\/garage-orders\/ord_2"/g)).toHaveLength(1);
    expect(text(out)).toContain("Showing the first 2 jobs and orders, newest opened first. More to load.");
    expect(text(out)).toContain("Wrong part disputed");
    expect(buttonTag(out, "Show more")).not.toMatch(/\sdisabled=""/);
    expect(out).not.toMatch(BANNED);
  });

  it("turns Show more off offline", () => {
    expect(buttonTag(html(createElement(QueueList<string>, listProps({ online: false }))), "Show more")).toMatch(/\sdisabled=""/);
  });

  it("empty, error and offline states", () => {
    const waiting = text(html(createElement(QueueList<string>, listProps({ items: [], hasMore: false }))));
    expect(waiting).toContain("Nothing waiting");
    expect(waiting).toContain("No problems waiting. Nothing to settle.");
    const parts = text(html(createElement(QueueList<string>, listProps({ filter: "all", noun: GARAGE_NOUN.part, items: [], hasMore: false }))));
    expect(parts).toContain("No parts orders yet.");
    expect(html(createElement(QueueList<string>, listProps({ loaded: false, error: true, items: [] })))).toMatch(/Try again/);
    expect(text(html(createElement(QueueList<string>, listProps({ loaded: false, online: false, items: [] }))))).toMatch(/offline/i);
  });
});

describe("case render", () => {
  it("a 404 says it isn't on file, with a way back and one h1", () => {
    const out = html(
      createElement(CaseLoadState, {
        heading: "Garage job",
        backTo: "/garage-orders",
        backLabel: "Back to garage jobs",
        missingTitle: "That isn't on file",
        missing: "No garage job or parts order has this link. It may have been mistyped.",
        error: new ApiClientError(404, "order_not_found", "That job isn't on your account."),
        isError: true,
        online: true,
        onRetry: () => {},
      }),
    );
    expect(text(out)).toContain("That isn't on file");
    expect(text(out)).not.toContain("isn't on your account");
    expect(out).toContain('href="/garage-orders"');
    expect(out.match(/<h1\b/g)).toHaveLength(1);
  });

  it("a refunded job's money reads as a record", () => {
    const o = job({ status: "refunded" });
    const out = html(createElement(FactSection, { id: "money", title: "Money", rows: garageMoneyRows(o), foot: garageMoneyFoot(o.status) }));
    expect(text(out)).toContain("Garage's share on record");
    expect(text(out)).not.toMatch(/Paid by|Garage keeps|would keep/);
    expect(out).not.toMatch(BANNED);
  });

  it("a quote shows its lines (two alike included), its total and its state", () => {
    const same = { kind: "labour", description: "Fitting", amount: kes(100_000) };
    const out = html(createElement(QuoteSection, { quote: quote({ lines: [same, same], total: kes(200_000) }), status: "in_progress" }));
    expect(out.match(/<dt>Labour: Fitting<\/dt>/g)).toHaveLength(2);
    expect(text(out)).toContain("Total, 1 day KES 2,000");
    expect(text(out)).toContain("Payment received 5 Dec 2026, 11:00");
    expect(out).toMatch(/<h2 id="quote-qte_1-h"/);
    expect(out).not.toMatch(BANNED);
  });
});

describe("copy", () => {
  it("no banned characters or control bytes in the O3b files", () => {
    for (const src of [viewSrc, queuePage, casePage, apiSrc, orderPartsSrc]) expect(src).not.toMatch(BANNED);
  });
});
