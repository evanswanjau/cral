import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import partsRoutes from "../../../../api/src/modules/parts-orders/routes.ts?raw";
import fulfilment from "../../../../api/src/modules/parts-orders/fulfilment.ts?raw";
import queuePage from "../../pages/parts-orders/Queue.tsx?raw";
import casePage from "../../pages/parts-orders/Case.tsx?raw";
import apiSrc from "../parts-api.ts?raw";
import viewSrc from "../parts-orders-view.ts?raw";
import orderPartsSrc from "../../components/console/review/OrderParts.tsx?raw";
import { opsMenu } from "../../components/console/ops-menu.js";
import { CaseLoadState } from "../../components/console/review/CaseParts.js";
import { FactSection, StoreItemsSection, StoreSettleFields } from "../../components/console/review/OrderParts.js";
import { QueueList, type QueueListProps } from "../../components/console/review/QueueList.js";
import { ApiClientError } from "../api.js";
import type { AdminStoreOrder, StoreOrderStatus } from "../parts-api.js";
import {
  REFUND_CAP_WORDS,
  STORE_FILTERS,
  STORE_NOTE_MAX,
  STORE_NOTE_MIN,
  STORE_NOUN,
  STORE_SETTLE_FAILED_WORDS,
  afterStoreSettleFailure,
  canSettleStore,
  itemState,
  livePick,
  pickWords,
  settleCta,
  settleFeeWords,
  settleOutcomeWords,
  settlePlan,
  sheetClosedWords,
  shopAnswer,
  storeHeading,
  storeItem,
  storeMoneyFoot,
  storeMoneyRows,
  storeMoneyState,
  storeOrderRows,
  storeProblem,
  storeRowMoney,
  storeSettledToast,
  storeStatusView,
  storeStatusWords,
  storeTimeline,
  togglePick,
  type StoreItem,
} from "../parts-orders-view.js";

/**
 * Phase 7 O3c: Ops parts orders list and case on v2. Pins the filters
 * against the API's enum, the money labelled by status (a part refund
 * and a zero delivery fee included), the settle sheet (the API's own line
 * amounts, no total), v1's calls, keys and Idempotency-Key, role scoping
 * unchanged, and the renders.
 */

type FrameProps = Extract<QueueListProps<string>, { filters: object }>;
// eslint-disable-next-line no-control-regex -- the test bans control bytes on purpose
const BANNED = /[\u2013\u2014\u2026\u00b7\u2212\u2192\u203a\u2190\u00d7\u0000-\u0008\u000b\u000c\u000e-\u001f]/;
const flat = (src: string) => src.replace(/\s+/g, "").replace(/,([\])}])/g, "$1");
const html = (el: ReactElement) => renderToStaticMarkup(createElement(MemoryRouter, null, el) as ReactElement);
const text = (markup: string) =>
  markup
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");

const STATUSES: StoreOrderStatus[] = ["paid", "in_progress", "ready", "completed", "problem", "cancelled", "refunded"];
const kes = (amount: number) => ({ amount, currency: "KES" as const });

const line = (id: string, over: Partial<StoreItem> = {}): StoreItem => ({
  id,
  title: "Brake pads",
  condition: "new_genuine",
  qty: 2,
  line: kes(400_050),
  commission: kes(40_000),
  status: "ok",
  problem_reason: null,
  problem_note: null,
  ...over,
});
const bad = (id: string, over: Partial<StoreItem> = {}) => line(id, { status: "problem", problem_reason: "wrong_part", problem_note: "Doesn't fit", ...over });
const gone = (id: string, over: Partial<StoreItem> = {}) => line(id, { status: "refunded", problem_reason: "damaged", ...over });

const order = (over: Partial<AdminStoreOrder> = {}): AdminStoreOrder => ({
  id: "ord_1",
  ref: "P-261205-001",
  status: "problem",
  fulfilment: "delivery",
  items_total: kes(550_050),
  delivery_fee: kes(30_000),
  total: kes(580_050),
  commission: kes(55_000),
  take_home: kes(525_050),
  delivery_address: "Yaya Centre",
  delivery_county: "Nairobi",
  problem_note: "Doesn't fit",
  resolution_note: null,
  seller_disputed: false,
  seller_dispute_note: null,
  seller_answer_by: "2026-12-08T21:30:00.000Z",
  waiting_for_shop: true,
  paid_at: "2026-12-04T21:30:00.000Z",
  ready_at: "2026-12-05T10:00:00.000Z",
  completed_at: null,
  created_at: "2026-12-04T21:30:00.000Z",
  items: [bad("itm_1"), line("itm_2", { title: "Oil filter", qty: 1, line: kes(150_000), commission: kes(15_000) })],
  shop: { id: "out_1", name: "Kamau Spares", county: "Nairobi", merchant_id: "mch_1" },
  customer: { name: "Wanjiru Njeri", phone: "+254712345678" },
  ...over,
});

const inStatus = (status: StoreOrderStatus) => order({ status, items: status === "problem" ? [bad("itm_1")] : [line("itm_1")] });
const partly = (status: StoreOrderStatus) => order({ status, items: [gone("itm_1"), status === "problem" ? bad("itm_2") : line("itm_2")] });
const labels = (rows: Array<{ label: string }>) => rows.map((r) => r.label);
const valueOf = (rows: Array<{ label: string; value: string }>, label: string) => rows.find((r) => r.label === label)?.value;

describe("filters and status words", () => {
  it("keep v1's filters, keys, labels and order, all taken by the API", () => {
    expect(STORE_FILTERS.map((f) => [f.key, f.label])).toEqual([
      ["problem", "Problems"],
      ["paid", "Paid"],
      ["ready", "Handed over"],
      ["completed", "Completed"],
      ["refunded", "Refunded"],
      ["all", "All"],
    ]);
    const apiEnum = /AdminQuerySchema[\s\S]*?z\.enum\(\[([^\]]+)\]/.exec(partsRoutes)?.[1] ?? "";
    for (const f of STORE_FILTERS) expect(apiEnum).toContain(`"${f.key}"`);
  });

  it("name every status, never in the paid tone", () => {
    expect(STATUSES.map((status) => storeStatusView(order({ status })).label)).toEqual(["Paid", "Sent", "Handed over", "Completed", "Problem", "Cancelled", "Refunded"]);
    expect(storeStatusView(order({ status: "in_progress", fulfilment: "pickup" })).label).toBe("Ready to collect");
    for (const status of STATUSES) expect(storeStatusView(order({ status })).tone).not.toBe("boosted");
  });

  it("the dock has words for every status and both fulfilments", () => {
    for (const status of STATUSES) for (const fulfilment of ["delivery", "pickup"] as const) expect(storeStatusWords(order({ status, fulfilment }))).toMatch(/\.$/);
    expect(storeStatusWords(order({ status: "refunded" }))).toBe("Closed with a refund.");
  });

  it("the shop's 48 hours come from the API's flags, only on an open problem", () => {
    expect(shopAnswer(order())?.words).toBe("Waiting for the shop");
    expect(shopAnswer(order({ waiting_for_shop: false }))?.words).toBe("Shop's 48 hours are up");
    const noDeadline = order({ waiting_for_shop: false, seller_answer_by: null });
    expect(shopAnswer(noDeadline)?.words).toBe("Waiting on CRAL");
    expect(storeStatusWords(noDeadline)).toBe("Waiting on CRAL to settle it.");
    expect(shopAnswer(order({ seller_disputed: true, waiting_for_shop: false }))?.words).toBe("Shop disputes");
    for (const status of STATUSES) if (status !== "problem") expect(shopAnswer(order({ status }))).toBeNull();
    expect(storeStatusWords(order())).toContain("You can settle it sooner.");
  });
});

describe("money, labelled by status", () => {
  it("every status gets its own labels", () => {
    const fee = "Delivery fee, in that total";
    expect(STATUSES.map((s) => [s, labels(storeMoneyRows(inStatus(s)))])).toEqual([
      ["paid", ["Paid by the customer", fee, "CRAL commission (Ops only)", "Shop's share"]],
      ["in_progress", ["Paid by the customer", fee, "CRAL commission (Ops only)", "Shop's share"]],
      ["ready", ["Paid by the customer", fee, "CRAL commission (Ops only)", "Shop's share"]],
      ["completed", ["Paid by the customer", fee, "CRAL commission (Ops only)", "Shop keeps"]],
      ["problem", ["Paid by the customer", fee, "CRAL commission (Ops only)", "Shop's share if you release every part"]],
      ["cancelled", ["Order total", fee, "CRAL commission on record (Ops only)", "Shop's share on record"]],
      ["refunded", ["Order total", fee, "CRAL commission on record (Ops only)", "Shop's share on record"]],
    ]);
  });

  it("a part refund: paid stays true while it waits, and reads after refunds once completed", () => {
    expect(labels(storeMoneyRows(partly("problem")))).toEqual([
      "Paid by the customer",
      "Delivery fee, in that total",
      "CRAL commission before refunds (Ops only)",
      "Shop's share before refunds",
    ]);
    expect(storeMoneyFoot(partly("problem"))).toContain("still count the parts already refunded");
    expect(labels(storeMoneyRows(partly("completed")))).toEqual(["Order total after refunds", "Delivery fee, in that total", "CRAL commission (Ops only)", "Shop keeps"]);
    expect(storeRowMoney(partly("completed"))).toBe("KES 5,800.50 after refunds");
    expect(storeMoneyFoot(partly("completed"))).toContain("Refunded parts are off these figures.");
  });

  it("a delivery fee shows only when there is one", () => {
    for (const status of STATUSES) expect(labels(storeMoneyRows(order({ status, fulfilment: "pickup", delivery_fee: kes(0) })))).not.toContain("Delivery fee, in that total");
    expect(valueOf(storeMoneyRows(order()), "Delivery fee, in that total")).toBe("KES 300");
  });

  it("a refunded or cancelled order says neither keeps nor paid anywhere on the page", () => {
    for (const status of ["refunded", "cancelled"] as const) {
      const o = order({ status, items: [gone("itm_1")], resolution_note: "Wrong part sent" });
      const words = [...storeMoneyRows(o), ...storeOrderRows(o), ...storeTimeline(o), ...(storeProblem(o)?.rows ?? [])]
        .map((r) => `${r.label} ${r.value}`)
        .concat(storeItem(o).name, storeStatusWords(o), storeMoneyFoot(o) ?? "")
        .join(" | ");
      expect(words).not.toMatch(/\bpaid\b|\bkeeps?\b|\bnets?\b/i);
      expect(storeRowMoney(o)).toBe("Order total KES 5,800.50");
    }
  });

  it("Paid by the customer needs the API's paid_at", () => {
    for (const status of STATUSES) {
      expect(storeMoneyState(order({ status, paid_at: null }))).toBe("closed");
      expect(labels(storeMoneyRows(order({ status, paid_at: null })))).not.toContain("Paid by the customer");
    }
  });

  it("every figure is the API's own, with cents", () => {
    const rows = storeMoneyRows(order());
    expect(valueOf(rows, "Paid by the customer")).toBe("KES 5,800.50");
    expect(valueOf(rows, "CRAL commission (Ops only)")).toBe("KES 550");
    expect(valueOf(rows, "Shop's share if you release every part")).toBe("KES 5,250.50");
  });

  it("sums nothing, and never reads a rate, a percentage or a deposit", () => {
    for (const src of [viewSrc, casePage, queuePage, orderPartsSrc]) {
      expect(src).not.toMatch(/\.deposit|deposit_|COMMISSION_RATE|\.reduce\(|\.amount\s*[-+*/]|\/\s*100\b|\d%/);
    }
  });
});

describe("rows and the case's facts", () => {
  it("a row is named in full: ref, parts, shop, when, the shop's answer, money, status", () => {
    const item = storeItem(order());
    expect(item.to).toBe("/parts-orders/ord_1");
    expect(item.name).toBe("P-261205-001 2 x Brake pads, 1 x Oil filter, Kamau Spares, Ordered 5 Dec 2026, Waiting for the shop, Paid KES 5,800.50, Problem");
    expect(storeItem(order({ shop: null, status: "paid" })).sub).toBe("Shop not on file");
  });

  it("the facts keep v1's fields", () => {
    expect(storeHeading(order())).toBe("Parts from Kamau Spares");
    expect(storeHeading(order({ shop: null }))).toBe("Parts order");
    expect(storeOrderRows(order()).map((r) => r.value)).toEqual(["Wanjiru Njeri, +254712345678", "Kamau Spares, Nairobi", "Delivery to Nairobi"]);
    expect(storeOrderRows(order({ shop: null, fulfilment: "pickup", customer: { name: null, phone: null } })).map((r) => r.value)).toEqual([
      "Not on file",
      "Not on file",
      "Collected at the shop",
    ]);
    expect(storeTimeline(order({ ready_at: null })).map((r) => r.label)).toEqual(["Order placed", "Payment received"]);
    expect(storeTimeline(order({ status: "completed", completed_at: "2026-12-08T21:30:00.000Z" })).pop()).toEqual({ label: "Completed", value: "9 Dec 2026, 00:30" });
  });

  it("the problem while it waits (the deadline in Nairobi), and how it was settled after", () => {
    const p = storeProblem(order());
    expect(p?.rows).toEqual([
      { label: "The customer said", value: "Doesn't fit" },
      { label: "The shop can refund or dispute until", value: "9 Dec 2026, 00:30" },
    ]);
    const disputed = storeProblem(order({ seller_disputed: true, seller_dispute_note: "It was right", waiting_for_shop: false }));
    expect(labels(disputed?.rows ?? [])).toEqual(["The customer said", "The shop said"]);
    const settled = storeProblem(order({ status: "completed", resolution_note: "Released", waiting_for_shop: false, seller_answer_by: null }));
    expect(settled).toEqual({
      title: "Problem and how it was settled",
      rows: [
        { label: "The customer said", value: "Doesn't fit" },
        { label: "Ops note", value: "Released" },
      ],
    });
    expect(storeProblem(order({ status: "ready", problem_note: null, waiting_for_shop: false }))).toBeNull();
  });

  it("a line says what is wrong with it", () => {
    expect(itemState(bad("i"))).toBe('Problem: Wrong part, "Doesn\'t fit"');
    expect(itemState(bad("i", { problem_reason: null, problem_note: null }))).toBe("Problem: Reported");
    expect(itemState(gone("i"))).toBe("Refunded");
    expect(itemState(line("i"))).toBeNull();
  });
});

describe("what settling does", () => {
  const ids = (xs: StoreItem[]) => xs.map((i) => i.id);

  it("splits the lines as the API does, and leaves the rest alone", () => {
    const plan = settlePlan([bad("a"), bad("b"), gone("c"), line("d")], ["b", "d"]);
    expect([ids(plan.refund), ids(plan.release), ids(plan.already), plan.all]).toEqual([["b"], ["a"], ["c"], false]);
  });

  it("the delivery fee goes back only when every part ends refunded, earlier refunds included", () => {
    const fee = kes(30_000);
    const words = (items: StoreItem[], picked: string[], f = fee) => settleFeeWords(settlePlan(items, picked), f);
    expect(words([bad("a"), bad("b")], ["a", "b"])).toBe("Every part is refunded, so the delivery fee (KES 300) is due back too.");
    expect(words([bad("a"), gone("b")], ["a"])).toContain("is due back too");
    expect(words([bad("a"), bad("b")], ["a"])).toBe("The delivery fee isn't refunded: that happens only when every part is.");
    expect(words([bad("a"), line("b")], ["a"])).toContain("isn't refunded");
    expect(words([bad("a"), gone("b")], [])).toContain("isn't refunded");
    expect(words([bad("a")], [])).toBeNull();
    // A pickup order has no fee to speak of.
    expect(words([bad("a")], ["a"], kes(0))).toBeNull();
    expect(words([bad("a"), bad("b")], ["a"], kes(0))).toBeNull();
  });

  it("that is the API's rule", () => {
    const f = flat(fulfilment);
    expect(f).toContain('if(refunded.length===items.length){constfee=awaitrecordRefund(trx,o,o.delivery_fee_amount,"fee_refunded"');
    expect(f).toContain("if(amount<=0)returnnull;");
    expect(f).toContain("consttoRefund=open.filter((i)=>input.refund_item_ids.includes(i.id));");
    // Ops's own release, not the shop: the order completes and is payable.
    expect(f).toContain('update({status:"ok",resolved_at:now,updated_at:now})');
  });

  it("says what becomes of the order, with no figure and no money sent", () => {
    const words = (items: StoreItem[], picked: string[]) => settleOutcomeWords(settlePlan(items, picked));
    expect(words([bad("a")], ["a"])).toBe("The order closes as refunded and the shop isn't paid for it.");
    expect(words([bad("a"), line("b")], [])).toBe("The order completes and joins the shop's next payout run.");
    expect(words([bad("a"), line("b")], ["a"])).toContain("without the refunded parts");
    expect(words([bad("a"), gone("b")], [])).toContain("without the refunded parts");
    for (const w of [REFUND_CAP_WORDS, storeSettledToast("completed"), storeSettledToast("refunded"), settleCta(0), settleCta(2)]) {
      expect(w).not.toMatch(/KES|\bsent\b|has been refunded/i);
    }
  });

  it("ticks toggle in order, and a part the shop refunded meanwhile drops out", () => {
    expect(togglePick(togglePick([], "b"), "a")).toEqual(["b", "a"]);
    expect(togglePick(["b", "a"], "b")).toEqual(["a"]);
    expect(livePick([bad("a"), bad("b"), gone("c"), line("d")], ["c", "b", "d", "a", "gone"])).toEqual(["b", "a"]);
    expect([pickWords(0), pickWords(1), pickWords(2)]).toEqual([
      "No parts ticked: settling releases every reported part to the shop.",
      "1 part ticked to refund.",
      "2 parts ticked to refund.",
    ]);
    expect([settleCta(0), settleCta(1), settleCta(2)]).toEqual(["Release to the shop and settle", "Refund 1 part and settle", "Refund 2 parts and settle"]);
  });

  it("settles only with a 3-character note, online and not busy; the limits are the API's", () => {
    const ok = { busy: false, online: true, note: "Yes" };
    expect(canSettleStore(ok)).toBe(true);
    expect(canSettleStore({ ...ok, note: "  no " })).toBe(false);
    expect(canSettleStore({ ...ok, online: false })).toBe(false);
    expect(canSettleStore({ ...ok, busy: true })).toBe(false);
    expect(flat(partsRoutes)).toContain(`note:z.string().trim().min(${STORE_NOTE_MIN}).max(${STORE_NOTE_MAX})`);
  });

  it("after a failure: settled only when the order is known to have left problem", () => {
    expect(afterStoreSettleFailure(null)).toEqual({ settled: false });
    expect(afterStoreSettleFailure("problem")).toEqual({ settled: false });
    expect(afterStoreSettleFailure("completed")).toEqual({ settled: true, words: "Already settled: the order is completed." });
    expect(afterStoreSettleFailure("refunded")).toEqual({ settled: true, words: "Already settled: the order closed as refunded." });
    expect(afterStoreSettleFailure("cancelled")).toEqual({ settled: true, words: "Already settled." });
    expect(STORE_SETTLE_FAILED_WORDS).toContain("the order");
    expect(STORE_SETTLE_FAILED_WORDS).not.toMatch(/\bjob\b|fail/);
  });

  it("an open sheet closes when a read finds the order settled, and only then", () => {
    const at = (status: StoreOrderStatus | null, over: { open?: boolean; pending?: boolean } = {}) => sheetClosedWords({ open: true, pending: false, status, ...over });
    expect(at("completed")).toBe("Already settled: the order is completed.");
    expect(at("refunded")).toBe("Already settled: the order closed as refunded.");
    expect(at("problem")).toBeNull();
    expect(at(null)).toBeNull();
    // Closed, or a settle on its way: its own answer decides.
    expect(at("refunded", { open: false })).toBeNull();
    expect(at("completed", { pending: true })).toBeNull();
  });
});

describe("the settle sheet", () => {
  const two = [bad("a"), bad("b", { title: "Oil filter", qty: 1, line: kes(150_000) })];
  const fields = (over: Partial<Parameters<typeof StoreSettleFields>[0]> = {}) =>
    html(createElement(StoreSettleFields, { order: order({ items: two }), picked: ["a"], note: "", busy: false, onNote: () => {}, ...over }));

  it("lists each line with its own amount, and states no total", () => {
    const out = text(fields());
    expect(out).toMatch(/Refund to the customer 2 x Brake pads KES 4,000\.50 Release to the shop 1 x Oil filter KES 1,500 /);
    expect(out).toContain(REFUND_CAP_WORDS);
    expect(out.match(/KES/g)).toHaveLength(2);
    const both = text(fields({ picked: ["a", "b"] }));
    // The two lines and the fee: never their sum (5,500.50, or 5,800.50 with the fee).
    expect(both.match(/KES [\d,.]*\d/g)).toEqual(["KES 4,000.50", "KES 1,500", "KES 300"]);
  });

  it("a pickup order says nothing about a delivery fee", () => {
    expect(text(fields({ order: order({ items: two, delivery_fee: kes(0) }), picked: ["a", "b"] }))).not.toMatch(/delivery fee/i);
  });

  it("nothing ticked is a release, with no refund words", () => {
    const out = text(fields({ picked: [] }));
    expect(out).toContain("Refund to the customer None. No part is ticked.");
    expect(out).not.toContain(REFUND_CAP_WORDS);
    expect(out).toContain("joins the shop's next payout run");
  });

  it("a stale tick and an earlier refund: the refunded part is left as it is", () => {
    const out = text(fields({ order: order({ items: [gone("a"), bad("b", { title: "Oil filter" })] }), picked: ["a"] }));
    expect(out).toContain("Refund to the customer None.");
    expect(out).toContain("Already refunded, left as it is: 2 x Brake pads.");
  });

  it("the note is labelled, required and off while it is being sent; the sheet opens on the first list", () => {
    const out = fields();
    const textarea = /<textarea[^>]*>/.exec(out)?.[0] ?? "";
    const noteId = /\sid="([^"]+)"/.exec(textarea)?.[1];
    expect(out).toContain(`for="${noteId}"`);
    expect(textarea).toContain('aria-required="true"');
    expect(textarea).toContain(`maxLength="${STORE_NOTE_MAX}"`);
    expect(textarea).not.toMatch(/\sdisabled=""/);
    expect(/<textarea[^>]*>/.exec(fields({ busy: true }))?.[0]).toMatch(/\sdisabled=""/);
    expect(out.match(/data-autofocus/g)).toHaveLength(1);
    expect(out).toMatch(/<h3[^>]*tabindex="-1"[^>]*data-autofocus/i);
    expect(out).not.toMatch(BANNED);
  });
});

describe("the parts panel", () => {
  const render = (over: Partial<Parameters<typeof StoreItemsSection>[0]> = {}) =>
    html(createElement(StoreItemsSection, { items: [bad("a"), gone("b"), line("c")], picking: true, picked: [], busy: false, onToggle: () => {}, ...over }));
  const boxes = (out: string) => out.match(/<input[^>]*type="checkbox"[^>]*>/g) ?? [];

  it("only a reported part on an open problem can be ticked, and its label names it", () => {
    const out = render();
    expect(boxes(out)).toHaveLength(1);
    expect(boxes(out)[0]).not.toMatch(/\schecked=""|\sdisabled=""/);
    expect(text(/<label[\s\S]*?<\/label>/.exec(out)?.[0] ?? "")).toContain("Refund 2 x Brake pads KES 4,000.50 Problem: Wrong part");
    expect(boxes(render({ picked: ["a"] }))[0]).toMatch(/\schecked=""/);
    expect(boxes(render({ busy: true }))[0]).toMatch(/\sdisabled=""/);
    expect(boxes(render({ picking: false }))).toHaveLength(0);
    expect(render({ picking: false })).not.toContain("Tick the parts");
  });

  it("shows each line's commission in shillings for Ops, as v1", () => {
    const out = render({ items: [bad("a"), line("c")] });
    expect(text(out).match(/CRAL commission on this line \(Ops only\): KES 400/g)).toHaveLength(2);
    expect(out).not.toContain("not taken");
    const refunded = render({ items: [gone("b")] });
    expect(text(refunded)).toContain("CRAL commission on record, not taken (Ops only): KES 400");
    expect(refunded).not.toContain("commission on this line");
    expect(out).not.toMatch(BANNED);
  });
});

describe("same calls, body and key as v1", () => {
  const f = flat(casePage);
  const a = flat(apiSrc);

  it("the settle call, its body and one Idempotency-Key per attempt", () => {
    expect(a).toContain("apiPost<AdminStoreOrder>(`/admin/parts-orders/${id}/resolve`,{refund_item_ids:refundItemIds,note},idem());");
    expect(a).toContain('constidem=()=>({headers:{"Idempotency-Key":`adm-${crypto.randomUUID()}`}});');
    expect(f.match(/resolveStoreOrder\(/g)).toHaveLength(1);
    expect(f).toContain("resolveStoreOrder(id!,input.refundItemIds,input.note)");
    expect(f).not.toMatch(/Idempotency-Key"|randomUUID|retry:/);
    expect(flat(orderPartsSrc)).toContain("onConfirm({refundItemIds:picked,note:note.trim()})");
  });

  it("the list: v1's call and key, plus the cursor, under the prefix the case re-reads", () => {
    expect(flat(queuePage)).toContain('useQueuePages(["admin","parts-orders",filter],(cursor)=>fetchStoreOrders(filter,cursor))');
    expect(flat(queuePage)).toContain('useState<StoreFilter>("problem")');
    expect(a).toContain('`/admin/parts-orders?status=${status}&limit=100${cursor?`&cursor=${encodeURIComponent(cursor)}`:""}`');
    expect(f).toContain('invalidateQueries({queryKey:["admin","parts-orders"]})');
    expect(f).toContain("invalidateQueries({queryKey:INBOX_QUERY_KEY})");
    expect(f).toContain('constkey=["admin","parts-order",id];');
  });

  it("Settle only on a problem, locked offline and while a settle is on its way", () => {
    expect(f).toContain('constopen=o.status==="problem";');
    expect(f).toContain("constlocked=actionsLocked({online,pending});");
    expect(f).toContain("{settling&&open&&(<StoreSettleSheet");
    expect(f).toContain("constpicked=livePick(o.items,pick);");
  });

  it("the sheet reads the order again as it opens, by a plain call, with Confirm off until it lands", () => {
    const opens = f.slice(f.indexOf("constopenSheet=async"), f.indexOf("constclosedWords"));
    expect(opens).toContain("setChecking(true);");
    expect(opens).toContain("awaitfetchStoreOrder(id!).catch(()=>null)");
    expect(opens).toContain("if(check.current!==mine)return;");
    expect(opens).toContain("closeSheet();setActionError(SETTLE_CHECK_FAILED_WORDS);");
    expect(opens).not.toMatch(/fetchQuery|refetch\(/);
    expect(f).toContain("onClick={()=>voidopenSheet()}");
    expect(f).toContain("checking={checking}");
    expect(flat(orderPartsSrc)).toContain("canSettleStore({busy:busy||checking,online,note})");
    expect(f).toContain("sheetClosedWords({open:settling,pending,status:o?.status??null})");
  });

  it("a failed settle keeps the ticks and the note, focuses the heading and never waits on a paused query", () => {
    const onError = /onError:async[\s\S]*?\}\}\);/.exec(f)?.[0] ?? "";
    expect(onError).toContain("setSettling(false);");
    expect(onError).toContain("awaitfetchStoreOrder(id!).catch(()=>null)");
    expect(onError).toContain("afterStoreSettleFailure(");
    expect(onError).toContain("focusHeading();");
    expect(onError).not.toMatch(/setPick|setNote|fetchQuery/);
    expect(f).toContain("<h1ref={headingRef}tabIndex={-1}");
  });
});

describe("role scoping (unchanged)", () => {
  const links = (role: "admin_finance" | "admin_support" | "admin_reviewer" | "admin_super") =>
    opsMenu({ role, assigned_queues: [] }).groups.flatMap((g) => g.links.map((l) => l.to));

  it("support, finance and the owner see parts orders; a reviewer doesn't", () => {
    for (const role of ["admin_support", "admin_finance", "admin_super"] as const) expect(links(role)).toContain("/parts-orders");
    expect(links("admin_reviewer")).not.toContain("/parts-orders");
  });

  it("matches the API's guard, and finance settles too: the pages read no role", () => {
    expect(flat(partsRoutes)).toContain('constops=requireAdmin({role:["admin_support","admin_finance"]});');
    expect(flat(partsRoutes)).toContain('"/admin/parts-orders/:orderId/resolve",ops,requireIdempotencyKey()');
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
  title: "Parts orders",
  lede: "Orders from the parts store.",
  filters: STORE_FILTERS,
  filter: "problem",
  onFilter: () => {},
  waitingFilter: "problem",
  waitingBody: "No problems waiting. Nothing to settle.",
  noun: STORE_NOUN,
  order: "newest first",
  items: [storeItem(order()), storeItem(order({ id: "ord_2" }))],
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
  const list = (over: Partial<FrameProps> = {}) => html(createElement(QueueList<string>, listProps(over)));

  it("draws one h1, a labelled chip row, one named link per row and Show more", () => {
    const out = list();
    expect(out.match(/<h1\b/g)).toHaveLength(1);
    expect(out).toContain('aria-label="Filter parts orders"');
    expect(out.match(/href="\/parts-orders\/ord_1"/g)).toHaveLength(1);
    expect(text(out)).toContain("Showing the first 2 parts orders, newest first. More to load.");
    expect(buttonTag(out, "Show more")).not.toMatch(/\sdisabled=""/);
    expect(buttonTag(list({ online: false }), "Show more")).toMatch(/\sdisabled=""/);
    expect(out).not.toMatch(BANNED);
  });

  it("loading, empty, error and offline states", () => {
    expect(list({ loaded: false, items: [] })).toContain('aria-label="Loading parts orders"');
    expect(text(list({ items: [], hasMore: false }))).toContain("No problems waiting. Nothing to settle.");
    expect(text(list({ items: [], hasMore: false, filter: "all" }))).toContain("No parts orders yet.");
    expect(list({ loaded: false, error: true, items: [] })).toMatch(/Try again/);
    expect(text(list({ loaded: false, online: false, items: [] }))).toMatch(/offline/i);
  });
});

describe("case render", () => {
  it("a 404 says it isn't on file, with a way back and one h1", () => {
    const out = html(
      createElement(CaseLoadState, {
        heading: "Parts order",
        backTo: "/parts-orders",
        backLabel: "Back to parts orders",
        missingTitle: "That isn't on file",
        missing: "No parts order has this link. It may have been mistyped.",
        error: new ApiClientError(404, "order_not_found", "That order isn't on your account."),
        isError: true,
        online: true,
        onRetry: () => {},
      }),
    );
    expect(text(out)).toContain("That isn't on file");
    expect(text(out)).not.toContain("isn't on your account");
    expect(out).toContain('href="/parts-orders"');
    expect(out.match(/<h1\b/g)).toHaveLength(1);
  });

  it("a refunded order's money reads as a record", () => {
    const o = order({ status: "refunded", items: [gone("a")] });
    const out = html(createElement(FactSection, { id: "money", title: "Money", rows: storeMoneyRows(o), foot: storeMoneyFoot(o) }));
    expect(text(out)).toContain("Shop's share on record");
    expect(text(out)).not.toMatch(/Paid by|Shop keeps/);
    expect(out).not.toMatch(BANNED);
  });
});

describe("copy", () => {
  it("no banned characters or control bytes in the O3c files", () => {
    for (const src of [viewSrc, queuePage, casePage, orderPartsSrc]) expect(src).not.toMatch(BANNED);
  });
});
