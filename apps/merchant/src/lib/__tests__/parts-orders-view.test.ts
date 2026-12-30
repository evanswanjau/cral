import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { CustomerCard, OrderLines, OrderMast, OrderMoneyCard, ProblemCard, RefundPicks } from "../../components/parts-orders/OrderParts.js";
import { OrderRows } from "../../components/parts-orders/OrderRows.js";
import { DeliveryFees } from "../../components/parts/DeliveryFees.js";
import { ApiClientError } from "../api.js";
import type { Outlet } from "../outlets-api.js";
import type { ShopOrder, ShopOrderStatus } from "../parts-products-api.js";
import {
  ORDER_EMPTY,
  ORDER_FILTERS,
  REFUND_UNSURE,
  apiWords,
  deliveryFeeBody,
  feeDraft,
  feeWords,
  lineKeep,
  nextStep,
  notReceivedOnly,
  orderActions,
  orderMoney,
  orderStatus,
  refundAttempt,
  refundNotes,
  refundOutcome,
  rowMoney,
  sendBy,
  zoneFee,
} from "../parts-orders-view.js";

/**
 * Phase 7 M7b, a parts shop's store orders and delivery fees on v2:
 * money only from API fields and only where the status says it counts
 * (never on a refunded order or line, no keep figure on an open problem),
 * a refund that asks first with one Idempotency-Key per attempt bound to
 * the picked items, fee amounts sent as shown (blank never means free),
 * and no unbacked claim.
 */

const ALL: ShopOrderStatus[] = ["paid", "in_progress", "ready", "completed", "problem", "refunded", "cancelled"];
const kes = (amount: number) => ({ amount, currency: "KES" as const });

type Item = ShopOrder["items"][number];
const item = (over: Partial<Item> = {}): Item => ({
  id: "oit_1",
  product_id: "prd_1",
  title: "Front brake discs",
  condition: "new_aftermarket",
  unit_price: kes(405450),
  qty: 1,
  line: kes(405450),
  take_home: kes(372014),
  status: "ok",
  problem_reason: null,
  problem_note: null,
  ...over,
});

const order = (over: Partial<ShopOrder> = {}): ShopOrder => ({
  id: "ord_1",
  ref: "P-1001",
  status: "paid",
  fulfilment: "delivery",
  items_total: kes(485450),
  delivery_fee: kes(30050),
  total: kes(515500),
  take_home: kes(476114),
  delivery_county: "Kiambu",
  items: [item(), item({ id: "oit_2", product_id: "prd_2", title: "Oil filter", unit_price: kes(40000), qty: 2, line: kes(80000), take_home: kes(74000) })],
  auto_confirm_at: null,
  cancellable_from: null,
  seller_answer_by: null,
  seller_disputed: false,
  problem_note: null,
  resolution_note: null,
  shop: { id: "out_1", name: "Kirinyaga Spares" },
  customer: { first_name: "Wanjiru", phone: "+254712345678", delivery_address: "Ruaka, Gate 4" },
  paid_at: "2026-12-06T07:00:00Z",
  ready_at: null,
  completed_at: null,
  created_at: "2026-12-06T07:00:00Z",
  ...over,
});

const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
/** Merchant copy: no "%", no deposit, no commission, no "verified", no en/em dash or ellipsis, no payout-run promise. Words only. */
const expectClean = (html: string) => {
  const words = text(html);
  expect(words).not.toMatch(/%|deposit|commission|verified|payout run/i);
  expect(words).not.toMatch(/[\u2013\u2014\u2026]/);
};

const render = (el: ReactElement) =>
  renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() }, createElement(MemoryRouter, null, el)));
const noop = () => {};

describe("money by status, from the API's fields only", () => {
  it("shows what you keep while the order counts, with the delivery fee", () => {
    for (const status of ["paid", "in_progress", "ready", "completed"] as const) {
      const m = orderMoney(order({ status }))!;
      expect(m.rows).toEqual([
        ["Customer paid", "KES 5,155"],
        ["You keep, after CRAL's service fee", "KES 4,761.14"],
        ["Delivery fee", "KES 300.50"],
      ]);
      expect(m.note).toBe("What you keep includes the whole delivery fee.");
    }
  });

  it("no delivery fee line on pickup or a free delivery", () => {
    expect(orderMoney(order({ fulfilment: "pickup", delivery_fee: kes(0) }))!.rows.map(([k]) => k)).not.toContain("Delivery fee");
    const free = orderMoney(order({ delivery_fee: kes(0) }))!;
    expect(free.rows.map(([k]) => k)).not.toContain("Delivery fee");
    expect(free.note).toBeNull();
  });

  it("a refunded order shows no figure at all", () => {
    const m = orderMoney(order({ status: "refunded" }))!;
    expect(m.rows).toEqual([]);
    expect(m.note).toBe("Refunded to the customer. Nothing from this order is paid to you.");
    expect(rowMoney(order({ status: "refunded" }))).toBeNull();
  });

  it("an open problem shows what was paid and no keep figure", () => {
    const m = orderMoney(order({ status: "problem" }))!;
    expect(m.rows).toEqual([["Customer paid", "KES 5,155"]]);
    expect(m.note).toBe("What you keep is set once the problem is settled.");
    expect(rowMoney(order({ status: "problem" }))).toBe("Paid KES 5,155, held");
    const partly = orderMoney(order({ status: "problem", items: [item({ status: "refunded" }), item({ id: "oit_2", status: "problem" })] }))!;
    expect(partly.note).toContain("Some parts were already refunded to the customer.");
  });

  it("a settled order with a refunded part says the payment is after refunds, from the API's lowered total", () => {
    const o = order({ status: "completed", total: kes(110050), take_home: kes(104050), items: [item({ status: "refunded" }), item({ id: "oit_2", line: kes(80000) })] });
    const m = orderMoney(o)!;
    expect(m.rows[0]).toEqual(["Customer paid, after refunds", "KES 1,100.50"]);
    expect(m.rows[1]).toEqual(["You keep, after CRAL's service fee", "KES 1,040.50"]);
  });

  it("a cancelled order makes no money or refund claim", () => {
    expect(orderMoney(order({ status: "cancelled" }))).toBeNull();
    expect(rowMoney(order({ status: "cancelled" }))).toBeNull();
    expect(orderStatus(order({ status: "cancelled" })).label).toBe("Cancelled");
    expect(nextStep(order({ status: "cancelled" }))).toBe("Cancelled.");
  });

  it("a line's take-home: never on a refunded line, never on a refunded, problem or cancelled order", () => {
    expect(lineKeep(order({ status: "completed" }), item())).toEqual(kes(372014));
    expect(lineKeep(order({ status: "completed" }), item({ status: "refunded" }))).toBeNull();
    for (const status of ["refunded", "problem", "cancelled"] as const) expect(lineKeep(order({ status }), item())).toBeNull();
  });

  it("rows say what you keep only while the order counts", () => {
    expect(rowMoney(order({ status: "ready" }))).toBe("You keep KES 4,761.14");
  });
});

describe("status, clock and moves", () => {
  it("names every status by fulfilment; sent is never 'getting it ready'", () => {
    for (const s of ALL) expect(orderStatus(order({ status: s })).label).toBeTruthy();
    expect(orderStatus(order({ status: "paid" })).label).toBe("To send");
    expect(orderStatus(order({ status: "paid", fulfilment: "pickup" })).label).toBe("To get ready");
    expect(orderStatus(order({ status: "in_progress" })).label).toBe("Sent");
    expect(orderStatus(order({ status: "in_progress", fulfilment: "pickup" })).label).toBe("Ready to collect");
    expect(orderStatus(order({ status: "ready", fulfilment: "pickup" })).label).toBe("Collected");
    expect(orderStatus(order({ status: "completed" })).tone).toBe("verified");
    for (const s of ALL) expect(orderStatus(order({ status: s })).label).not.toMatch(/getting it ready/i);
  });

  it("send by the cancel time, in Nairobi; after it, the customer can cancel now", () => {
    const o = order({ cancellable_from: "2026-12-09T07:00:00Z" });
    expect(sendBy(o, new Date("2026-12-08T07:00:00Z"))).toBe("Send it by 9 Dec, 10:00. After that the customer can cancel.");
    expect(sendBy({ ...o, fulfilment: "pickup" }, new Date("2026-12-08T07:00:00Z"))).toBe("Get it ready by 9 Dec, 10:00. After that the customer can cancel.");
    expect(sendBy(o, new Date("2026-12-09T08:00:00Z"))).toBe("The customer can cancel this now. Send it.");
    expect(sendBy({ ...o, fulfilment: "pickup" }, new Date("2026-12-09T08:00:00Z"))).toBe("The customer can cancel this now. Get it ready.");
    expect(sendBy({ ...o, status: "in_progress" }, new Date("2026-12-09T08:00:00Z"))).toBeNull();
  });

  it("next steps from the API's clocks", () => {
    expect(nextStep(order({ status: "ready", auto_confirm_at: "2026-12-12T07:00:00Z" }))).toContain("until 12 Dec, 10:00");
    const problem = order({ status: "problem", seller_answer_by: "2026-12-10T07:00:00Z" });
    expect(nextStep(problem, new Date("2026-12-09T07:00:00Z"))).toContain("by 10 Dec, 10:00. After that CRAL decides.");
    expect(nextStep(problem, new Date("2026-12-11T07:00:00Z"))).toContain("Your 48 hours to answer have passed");
    expect(nextStep({ ...problem, seller_disputed: true })).toBe("You told CRAL why you disagree. CRAL support decides and you'll get a notification.");
  });

  it("mirrors the API's moves; refund and dispute go once the shop has disputed", () => {
    expect(orderActions(order())).toMatchObject({ sent: "Mark it sent", handedOver: "Mark it delivered", refundable: [], dispute: false });
    expect(orderActions(order({ fulfilment: "pickup" }))).toMatchObject({ sent: "Ready to collect", handedOver: "Mark it collected" });
    expect(orderActions(order({ status: "in_progress" }))).toMatchObject({ sent: null, handedOver: "Mark it delivered" });
    const problem = order({ status: "problem", items: [item({ status: "problem", problem_reason: "damaged" }), item({ id: "oit_2" })] });
    expect(orderActions(problem).refundable.map((i) => i.id)).toEqual(["oit_1"]);
    expect(orderActions(problem).dispute).toBe(true);
    expect(orderActions({ ...problem, seller_disputed: true })).toMatchObject({ refundable: [], dispute: false });
    for (const s of ["ready", "completed", "refunded", "cancelled"] as const) expect(orderActions(order({ status: s }))).toMatchObject({ sent: null, handedOver: null, dispute: false });
  });

  it("the list filters and empty words", () => {
    expect(ORDER_FILTERS.find((f) => f.key === "to_send")!.label).toBe("To hand over");
    for (const f of ORDER_FILTERS) expect(ORDER_EMPTY[f.key].title).toBeTruthy();
  });
});

describe("refund: one key per attempt, bound to the picked items", () => {
  let n = 0;
  const mint = () => `k${++n}`;

  it("the same items in any order keep the key; other items or a reopened sheet get a new one", () => {
    const first = refundAttempt(["oit_2", "oit_1"], null, mint);
    expect(first.ids).toEqual(["oit_1", "oit_2"]);
    expect(refundAttempt(["oit_1", "oit_2"], first, mint)).toBe(first);
    const other = refundAttempt(["oit_1"], first, mint);
    expect(other.key).not.toBe(first.key);
    const reopened = refundAttempt(["oit_1", "oit_2"], null, mint);
    expect(reopened.key).not.toBe(first.key);
  });

  it("the delivery fee goes back only when every item is then refunded, on a delivery with a fee", () => {
    const o = order({ status: "problem", items: [item({ status: "refunded" }), item({ id: "oit_2", status: "problem" })] });
    expect(refundNotes(o, ["oit_2"])).toContain("Every part on this order is then refunded, so the delivery fee goes back too.");
    expect(refundNotes({ ...o, fulfilment: "pickup", delivery_fee: kes(0) }, ["oit_2"])).toContain("Every part on this order is then refunded, so nothing from it is paid to you.");
    const two = order({ status: "problem", items: [item({ status: "problem" }), item({ id: "oit_2", status: "problem" })] });
    const some = refundNotes(two, ["oit_1"]);
    expect(some.join(" ")).not.toContain("delivery fee");
    expect(some).toContain("The order stays open until every reported part is settled.");
    const withOk = order({ status: "problem", items: [item({ status: "problem" }), item({ id: "oit_2" })] });
    expect(refundNotes(withOk, ["oit_1"]).join(" ")).not.toMatch(/delivery fee|stays open/);
    expect(refundNotes(withOk, ["oit_1"])[0]).toBe("What you keep drops by these parts.");
  });

  it("after a failed refund the re-read decides: landed, moved on, or still open", () => {
    expect(refundOutcome(order({ status: "completed", items: [item({ status: "refunded" }), item({ id: "oit_2" })] }), ["oit_1"])).toBe("done");
    expect(refundOutcome(order({ status: "completed", items: [item(), item({ id: "oit_2" })] }), ["oit_1"])).toBe("moved");
    expect(refundOutcome(order({ status: "problem", items: [item({ status: "problem" })] }), ["oit_1"])).toBe("open");
  });
});

describe("errors and not received", () => {
  it("the API's words only for a refusal it explained; otherwise a plain line", () => {
    expect(apiWords(new ApiClientError(409, "order_not_in_problem", "There's no open problem on this order."))).toBe("There's no open problem on this order.");
    expect(apiWords(new ApiClientError(502, "bad_gateway", "Upstream said no"), REFUND_UNSURE)).toBe(REFUND_UNSURE);
    expect(apiWords(new ApiClientError(413, "unknown_error", "<html>Too large</html>"))).toBe("Something went wrong. Try again.");
    expect(apiWords(new TypeError("Failed to fetch"), REFUND_UNSURE)).toBe("We couldn't tell if it went through. Try again - it won't refund twice.");
  });

  it("a not-received problem never says the parts are back", () => {
    const items = [item({ status: "problem", problem_reason: "not_received" }), item({ id: "oit_2", status: "problem", problem_reason: "not_received" })];
    expect(notReceivedOnly(items)).toBe(true);
    expect(notReceivedOnly([items[0]!, item({ id: "oit_3", status: "problem", problem_reason: "damaged" })])).toBe(false);
    const o = order({ status: "problem", items });
    expect(nextStep(o, new Date("2026-12-09T07:00:00Z"))).toContain("The customer says the order didn't arrive.");
    expect(nextStep(o, new Date("2026-12-09T07:00:00Z"))).not.toContain("back with you");
    const html = render(createElement(RefundPicks, { items, picked: [], online: true, dispute: true, onPick: noop, onRefund: noop, onDispute: noop }));
    expect(text(html)).toContain("Pick the parts to refund.");
    expect(text(html)).not.toContain("back with you");
  });
});

describe("delivery fees", () => {
  it("a saved zone loads as it is: none, free, a fee with its cents", () => {
    expect(feeDraft(null)).toEqual({ mode: "no", text: "" });
    expect(feeDraft(kes(0))).toEqual({ mode: "free", text: "" });
    expect(feeDraft(kes(25050))).toEqual({ mode: "fee", text: "250.50" });
    expect([feeWords(null), feeWords(kes(0)), feeWords(kes(25050))]).toEqual(["Doesn't deliver", "Free", "KES 250.50"]);
  });

  it("an untouched zone sends what was saved, unchanged", () => {
    expect(zoneFee(feeDraft(kes(25050)), kes(25050))).toEqual({ ok: true, value: kes(25050) });
    expect(zoneFee(feeDraft(kes(0)), kes(0))).toEqual({ ok: true, value: kes(0) });
    expect(zoneFee(feeDraft(null), null)).toEqual({ ok: true, value: null });
  });

  it("free sends 0, doesn't deliver sends null, a fee keeps its cents", () => {
    expect(zoneFee({ mode: "free", text: "300" }, kes(30000))).toEqual({ ok: true, value: kes(0) });
    expect(zoneFee({ mode: "no", text: "" }, kes(30000))).toEqual({ ok: true, value: null });
    expect(zoneFee({ mode: "fee", text: "1,250.5" }, null)).toEqual({ ok: true, value: kes(125050) });
  });

  it("refuses a blank fee, a typed 0, words and over the API's max", () => {
    expect(zoneFee({ mode: "fee", text: "  " }, null)).toEqual({ ok: false, error: "Enter the fee, or pick Free delivery or Doesn't deliver." });
    expect(zoneFee({ mode: "fee", text: "0" }, kes(30000))).toEqual({ ok: false, error: "Pick Free delivery for no fee." });
    expect(zoneFee({ mode: "fee", text: "abc" }, null).ok).toBe(false);
    expect(zoneFee({ mode: "fee", text: "1000000" }, null)).toEqual({ ok: true, value: kes(100_000_000) });
    expect(zoneFee({ mode: "fee", text: "1000000.01" }, null).ok).toBe(false);
  });

  it("the body is the API's, or each zone's error", () => {
    const current = { in_county: kes(25050), elsewhere: null };
    expect(deliveryFeeBody({ in_county: feeDraft(kes(25050)), elsewhere: { mode: "free", text: "" } }, current)).toEqual({
      ok: true,
      body: { delivery_in_county: kes(25050), delivery_elsewhere: kes(0) },
    });
    const bad = deliveryFeeBody({ in_county: { mode: "fee", text: "" }, elsewhere: { mode: "fee", text: "0" } }, current);
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(Object.keys(bad.errors).sort()).toEqual(["elsewhere", "in_county"]);
  });
});

describe("markup", () => {
  it("rows link to each order, with money only while it counts", () => {
    const html = render(createElement(OrderRows, { rows: [order(), order({ id: "ord_2", ref: "P-1002", status: "refunded" })] }));
    expect(html).toContain('href="/parts-orders/ord_1"');
    expect(text(html)).toContain("You keep KES 4,761.14");
    expect(text(html)).toContain("1 x Front brake discs, 2 x Oil filter");
    // Once in the table and once in the phone row; the refunded order has neither.
    expect(text(html).match(/You keep/g)).toHaveLength(2);
    expectClean(html);
  });

  it("the mast says when to send it", () => {
    const html = render(createElement(OrderMast, { o: order({ cancellable_from: "2026-12-09T07:00:00Z" }), now: new Date("2026-12-08T07:00:00Z") }));
    expect(text(html)).toContain("Send it by 9 Dec, 10:00.");
    expect(text(html)).toContain("You deliver with your own rider, to Kiambu");
    expectClean(html);
  });

  it("a refunded order's page shows no take-home anywhere", () => {
    const o = order({ status: "refunded", items: [item({ status: "refunded" }), item({ id: "oit_2", status: "refunded" })] });
    const html = render(createElement("div", null, createElement(OrderLines, { o }), createElement(OrderMoneyCard, { o })));
    expect(text(html)).not.toMatch(/you keep|4,761\.14|3,720\.14/i);
    expect(text(html)).toContain("Refunded to the customer. Nothing from this order is paid to you.");
    expectClean(html);
  });

  it("an open problem's page shows no keep figure", () => {
    const o = order({ status: "problem", problem_note: "Wrong size", items: [item({ status: "problem", problem_reason: "wrong_part" }), item({ id: "oit_2" })] });
    const html = render(createElement("div", null, createElement(OrderLines, { o }), createElement(OrderMoneyCard, { o }), createElement(ProblemCard, { o })));
    expect(text(html)).not.toMatch(/you keep,|You keep KES/);
    expect(text(html)).toContain("Problem: Wrong part");
    expect(text(html)).toContain("Wrong size");
    expectClean(html);
  });

  it("refund picks are full-row labels; the button is off until one is picked and offline", () => {
    const items = [item({ status: "problem" })];
    const html = render(createElement(RefundPicks, { items, picked: [], online: true, dispute: true, onPick: noop, onRefund: noop, onDispute: noop }));
    expect(html).toMatch(/<label class="m-vh-sheet__toggle">/);
    expect(html).toMatch(/<button[^>]*disabled[^>]*>.*Refund the part/);
    expect(text(html)).toContain("Tell CRAL why not");
    const off = render(createElement(RefundPicks, { items, picked: ["oit_1"], online: false, dispute: true, onPick: noop, onRefund: noop, onDispute: noop }));
    expect(off).toMatch(/<button[^>]*disabled[^>]*>.*Refund the part/);
    expectClean(html);
  });

  it("CRAL's note shows on a settled order", () => {
    const html = render(createElement(ProblemCard, { o: order({ status: "completed", resolution_note: "Refunded the pads only." }) }));
    expect(text(html)).toContain("Note from CRAL");
    expect(render(createElement(ProblemCard, { o: order({ status: "completed" }) }))).toBe("");
  });

  it("the customer's phone and address only as the API sends them", () => {
    expect(text(render(createElement(CustomerCard, { o: order() })))).toContain("+254712345678");
    const closed = render(createElement(CustomerCard, { o: order({ status: "completed", customer: { first_name: "Wanjiru", phone: null, delivery_address: null } }) }));
    expect(closed).not.toContain("tel:");
    expectClean(closed);
  });

  it("the delivery card names each zone; free and none read as such", () => {
    const outlet = { id: "out_1", county: "Nairobi", delivery_fees: { in_county: kes(0), elsewhere: null } } as unknown as Outlet;
    const html = render(createElement(DeliveryFees, { o: outlet, flash: noop, onRefresh: noop }));
    expect(text(html)).toContain("Within Nairobi");
    expect(text(html)).toContain("Free");
    expect(text(html)).toContain("Doesn't deliver");
    expectClean(html);
  });
});
