import { describe, expect, it } from "vitest";
import {
  actionLanded,
  canCancelOrder,
  canReport,
  extraAsk,
  extraCanUndo,
  garagePayView,
  garagePollMs,
  PART_ORDER_LABELS,
  orderNext,
  orderTone,
  promptEndedAt,
  promptLive,
  quoteState,
  requestStatusLine,
  requestTone,
} from "../garage-status.js";
import type { GarageOrder, OrderStatus } from "../garage-api.js";

/** Phase 7 C7a: the garage pages' rules, garage and part orders alike. */

const KES = (amount: number) => ({ amount, currency: "KES" as const });
type Pay = NonNullable<GarageOrder["payment"]>;
const pay = (status: Pay["status"], quote_id = "gqt_1"): Pay => ({ status, quote_id, amount: KES(500000), receipt: null, failure_reason: null });
const due = (payment: Pay | null) => ({ amount_due: KES(500000), due_quote_id: "gqt_1", payment });

describe("garagePayView", () => {
  const now = 1_000_000;
  it("nothing due: no panel", () => expect(garagePayView({ amount_due: null, due_quote_id: null, payment: pay("success") }, { sentAt: null, now })).toBeNull());
  it("no payment yet: ready", () => expect(garagePayView(due(null), { sentAt: null, now })).toBe("ready"));
  it("a paid earlier quote doesn't count: a new extra is ready", () =>
    expect(garagePayView(due(pay("success", "gqt_0")), { sentAt: null, now })).toBe("ready"));
  it("a reload mid-prompt reads waiting, never a fresh Pay", () => expect(garagePayView(due(pay("pending")), { sentAt: null, now })).toBe("waiting"));
  it("just sent: check your phone", () => expect(garagePayView(due(pay("pending")), { sentAt: now - 1000, now })).toBe("sent"));
  it("20 s on: still waiting", () => expect(garagePayView(due(pay("pending")), { sentAt: now - 25_000, now })).toBe("waiting"));
  it("failed, cancelled, expired end the attempt", () => {
    expect(garagePayView(due(pay("failed")), { sentAt: null, now })).toBe("failed");
    expect(garagePayView(due(pay("cancelled")), { sentAt: null, now })).toBe("cancelled");
    expect(garagePayView(due(pay("expired")), { sentAt: null, now })).toBe("timed-out");
  });
  it("success on the due quote before the order catches up: waiting, not a second Pay", () =>
    expect(garagePayView(due(pay("success")), { sentAt: null, now })).toBe("waiting"));
});

describe("promptEndedAt", () => {
  it("set once when the due prompt ends, kept after", () => {
    expect(promptEndedAt({ ...due(pay("expired")) }, null, 5)).toBe(5);
    expect(promptEndedAt({ ...due(pay("failed")) }, 5, 9)).toBe(5);
  });
  it("cleared while live, or once nothing is due", () => {
    expect(promptEndedAt({ ...due(pay("pending")) }, 5, 9)).toBeNull();
    expect(promptEndedAt({ amount_due: null, due_quote_id: null, payment: pay("expired") }, 5, 9)).toBeNull();
  });
});

describe("garagePollMs", () => {
  it("10 s for two minutes after a prompt ended, so a late callback lands", () => {
    expect(garagePollMs({ ...due(pay("expired")) }, { endedAt: 0, now: 60_000 })).toBe(10_000);
    expect(garagePollMs({ ...due(pay("failed")) }, { endedAt: 0, now: 130_000 })).toBe(false);
  });
  it("polls while a prompt is live", () => expect(garagePollMs({ ...due(pay("pending")) })).toBe(4000));
  it("polls while a success is landing", () => expect(garagePollMs({ ...due(pay("success")) })).toBe(4000));
  it("stops once settled or failed", () => {
    expect(garagePollMs({ amount_due: null, due_quote_id: null, payment: pay("success") })).toBe(false);
    expect(garagePollMs({ ...due(pay("failed")) })).toBe(false);
    expect(garagePollMs(undefined)).toBe(false);
  });
});

describe("extra work", () => {
  const sent = { kind: "extra" as const, status: "sent" as const, expired: false };
  it("asks only while sent, live, and the job is in progress", () => {
    expect(extraAsk({ status: "in_progress" }, sent)).toBe(true);
    expect(extraAsk({ status: "in_progress" }, { ...sent, expired: true })).toBe(false);
    expect(extraAsk({ status: "in_progress" }, { ...sent, status: "withdrawn" })).toBe(false);
    expect(extraAsk({ status: "ready" }, sent)).toBe(false);
    expect(extraAsk({ status: "in_progress" }, { ...sent, kind: "original" })).toBe(false);
  });
  it("an agreed unpaid extra can be dropped, not while a prompt is live", () => {
    const q = { kind: "extra" as const, status: "accepted" as const, paid_at: null };
    expect(extraCanUndo({ payment: null }, q)).toBe(true);
    expect(extraCanUndo({ payment: pay("pending") }, q)).toBe(false);
    expect(extraCanUndo({ payment: null }, { ...q, paid_at: "2026-12-07T10:00:00Z" })).toBe(false);
    // This tab just sent the prompt, and the read shows it live.
    expect(extraCanUndo({ payment: null }, q, promptLive(garagePayView(due(pay("pending")), { sentAt: 1, now: 2 })))).toBe(false);
  });
});

describe("order words", () => {
  const base = { kind: "service" as const, fulfilment: null, auto_confirm_at: null, confirmed_by: null };
  const part = { ...base, kind: "part" as const, fulfilment: "delivered" as const };
  const all: OrderStatus[] = ["awaiting_payment", "paid", "in_progress", "ready", "completed", "problem", "cancelled", "refunded"];

  it("a part order never says garage or job", () => {
    for (const status of all) expect(orderNext({ ...part, status })).not.toMatch(/garage|\bjob\b/i);
  });
  it("a garage job never says dealer or part", () => {
    for (const status of all) expect(orderNext({ ...base, status })).not.toMatch(/dealer|\bpart\b/i);
  });
  it("ready says when it confirms itself", () =>
    expect(orderNext({ ...base, status: "ready", auto_confirm_at: "2026-12-10T09:00:00Z" })).toMatch(/confirms itself on/));
  it("tones: waiting pending, ready review, done verified, problem rejected", () => {
    expect(orderTone({ status: "awaiting_payment" })).toBe("pending");
    expect(orderTone({ status: "ready" })).toBe("review");
    expect(orderTone({ status: "completed" })).toBe("verified");
    expect(orderTone({ status: "problem" })).toBe("rejected");
  });
  it("cancel only before paying, with no prompt live; report only in progress or ready", () => {
    expect(canCancelOrder({ status: "awaiting_payment", payment: null })).toBe(true);
    expect(canCancelOrder({ status: "awaiting_payment", payment: pay("pending") })).toBe(false);
    expect(canCancelOrder({ status: "paid", payment: null })).toBe(false);
    expect(canCancelOrder({ status: "awaiting_payment", payment: null }, promptLive("sent"))).toBe(false);
    expect(canReport({ status: "ready" })).toBe(true);
    expect(canReport({ status: "completed" })).toBe(false);
  });
  it("quote state in words", () => {
    expect(quoteState({ paid_at: null, status: "declined", expired: false, valid_until: "2026-12-08T09:00:00Z" })).toBe("You said no");
    expect(quoteState({ paid_at: null, status: "sent", expired: true, valid_until: "2026-12-08T09:00:00Z" })).toMatch(/^Expired/);
    expect(quoteState({ paid_at: null, status: "superseded", expired: false, valid_until: "2026-12-08T09:00:00Z" })).toBe("Replaced by a newer price");
  });
});

describe("request words", () => {
  const r = { status: "open" as const, kind: "part" as const, order: null, quote_count: 0, garages_asked: 1 };
  it("a parts request waits on dealers", () => expect(requestStatusLine(r)).toBe("Waiting on quotes from 1 dealer"));
  it("quotes to compare", () => expect(requestStatusLine({ ...r, kind: "service", quote_count: 2 })).toBe("2 quotes to compare"));
  it("with an order, the order's ref and state", () =>
    expect(requestStatusLine({ ...r, kind: "service", order: { id: "gor_1", ref: "G-261207-001", status: "paid" } })).toMatch(/^Job G-261207-001/));
  it("tones", () => {
    expect(requestTone(r)).toBe("pending");
    expect(requestTone({ ...r, quote_count: 1 })).toBe("review");
    expect(requestTone({ ...r, status: "cancelled" })).toBe("rejected");
    // Closed after its order was cancelled: closed, not the order's tone.
    expect(requestTone({ ...r, status: "cancelled", order: { id: "gor_1", ref: "G-1", status: "completed" } })).toBe("rejected");
  });
});

describe("actionLanded (a retry after a lost response)", () => {
  const q = (status: GarageOrder["quotes"][number]["status"]) => [{ id: "gqt_2", status } as GarageOrder["quotes"][number]];
  it("confirm landed once the order is completed", () => {
    expect(actionLanded({ kind: "confirm" }, { status: "completed", quotes: [] })).toBe(true);
    expect(actionLanded({ kind: "confirm" }, { status: "ready", quotes: [] })).toBe(false);
  });
  it("cancel landed once cancelled", () => expect(actionLanded({ kind: "cancel" }, { status: "cancelled", quotes: [] })).toBe(true));
  it("yes or no to extra work landed once the quote moved", () => {
    expect(actionLanded({ kind: "extra-yes", quoteId: "gqt_2" }, { status: "in_progress", quotes: q("accepted") })).toBe(true);
    expect(actionLanded({ kind: "extra-yes", quoteId: "gqt_2" }, { status: "in_progress", quotes: q("sent") })).toBe(false);
    expect(actionLanded({ kind: "extra-no", quoteId: "gqt_2" }, { status: "in_progress", quotes: q("declined") })).toBe(true);
  });
});

describe("a part order's labels", () => {
  it("never say garage or job", () => {
    for (const label of Object.values(PART_ORDER_LABELS)) expect(label).not.toMatch(/garage|\bjob\b/i);
  });
  it("a request's line uses them", () =>
    expect(requestStatusLine({ status: "accepted", kind: "part", order: { id: "gor_1", ref: "P-261207-001", status: "paid" }, quote_count: 1, garages_asked: 2 })).toBe(
      "Order P-261207-001 · Paid, waiting for the dealer",
    ));
});
