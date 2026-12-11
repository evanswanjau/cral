import { describe, expect, it } from "vitest";
import {
  STORE_STATUS,
  canCancelStore,
  checkoutEndedAt,
  checkoutPayView,
  checkoutPollMs,
  checkoutScreen,
  closedWords,
  feeWords,
  problemText,
  storeActionLanded,
  storeNext,
  storeTone,
} from "../parts-checkout.js";
import type { Checkout } from "../parts-store-api.js";

/** Phase 7 C7b1: the parts checkout and store order rules. */

type Pay = NonNullable<Checkout["payment"]>;
const pay = (status: Pay["status"]): Pay => ({ status, phone: "254712345678", receipt: null, failure_reason: null });
const waiting = (payment: Pay | null) => ({ status: "awaiting_payment" as const, payment });

describe("checkoutScreen", () => {
  it("no checkout yet: the form", () => expect(checkoutScreen(undefined, false)).toBe("form"));
  it("a checkout in the address, still loading: paying, never the form", () => expect(checkoutScreen(undefined, true)).toBe("paying"));
  it("paid: done; expired or cancelled: closed", () => {
    expect(checkoutScreen({ status: "paid" }, true)).toBe("done");
    expect(checkoutScreen({ status: "expired" }, true)).toBe("closed");
    expect(checkoutScreen({ status: "cancelled" }, true)).toBe("closed");
  });
});

describe("checkoutPayView", () => {
  const now = 1_000_000;
  it("no prompt yet: ready", () => expect(checkoutPayView(waiting(null), { sentAt: null, now })).toBe("ready"));
  it("a reload mid-prompt reads waiting, never a fresh Pay", () => expect(checkoutPayView(waiting(pay("pending")), { sentAt: null, now })).toBe("waiting"));
  it("just sent: check your phone", () => expect(checkoutPayView(waiting(pay("pending")), { sentAt: now - 500, now })).toBe("sent"));
  it("success before the checkout reads paid: waiting, not a second Pay", () => expect(checkoutPayView(waiting(pay("success")), { sentAt: null, now })).toBe("waiting"));
  it("ended without money", () => {
    expect(checkoutPayView(waiting(pay("failed")), { sentAt: null, now })).toBe("failed");
    expect(checkoutPayView(waiting(pay("expired")), { sentAt: null, now })).toBe("timed-out");
  });
  it("paid or closed: no panel", () => expect(checkoutPayView({ status: "paid", payment: pay("success") }, { sentAt: null, now })).toBeNull());
});

describe("checkout polling", () => {
  it("3 s while live or landing", () => {
    expect(checkoutPollMs(waiting(pay("pending")), { endedAt: null, now: 0 })).toBe(3000);
    expect(checkoutPollMs(waiting(pay("success")), { endedAt: null, now: 0 })).toBe(3000);
  });
  it("10 s for two minutes after a prompt ended, so a late callback lands", () => {
    expect(checkoutPollMs(waiting(pay("expired")), { endedAt: 0, now: 60_000 })).toBe(10_000);
    expect(checkoutPollMs(waiting(pay("expired")), { endedAt: 0, now: 121_000 })).toBe(false);
  });
  it("a closed checkout with a live prompt keeps polling: a PIN can still land", () =>
    expect(checkoutPollMs({ status: "expired", payment: pay("pending") }, { endedAt: null, now: 0 })).toBe(3000));
  it("a closed checkout keeps reading for two minutes, so a late re-hold shows as paid", () => {
    const closed = { status: "expired" as const, payment: pay("success") };
    expect(checkoutEndedAt(closed, null, 5)).toBe(5);
    expect(checkoutPollMs(closed, { endedAt: 0, now: 60_000 })).toBe(10_000);
  });
  it("paid: no more reads", () => expect(checkoutPollMs({ status: "paid", payment: pay("success") }, { endedAt: 0, now: 1 })).toBe(false));
  it("ended-at is set once and cleared when live", () => {
    expect(checkoutEndedAt(waiting(pay("failed")), null, 7)).toBe(7);
    expect(checkoutEndedAt(waiting(pay("failed")), 7, 9)).toBe(7);
    expect(checkoutEndedAt(waiting(pay("pending")), 7, 9)).toBeNull();
  });
});

describe("words", () => {
  it("the M-Pesa limit is the API's, in shillings", () =>
    expect(problemText({ code: "checkout_over_mpesa_limit", limit: 25_000_000 }, () => "", () => "")).toContain("KES 250,000"));
  it("names the part and the shop", () => {
    expect(problemText({ code: "not_enough_stock", product_id: "p", available: 2 }, () => "Brake pads", () => "")).toBe("Only 2 of Brake pads left. Lower the quantity in your cart.");
    expect(problemText({ code: "delivery_unavailable", outlet_id: "o" }, () => "", () => "Kamau Spares")).toMatch(/^Kamau Spares doesn't deliver/);
  });
  it("delivery fees", () => {
    expect(feeWords(null)).toBe("No delivery");
    expect(feeWords({ amount: 0 })).toBe("Free delivery");
    expect(feeWords({ amount: 30_000 })).toBe("KES 300 delivery");
  });
  it("every status has words and none claims a check CRAL didn't make", () => {
    for (const w of Object.values(STORE_STATUS)) expect(w).not.toMatch(/verified|checked|vetted/i);
  });
  it("tones: done verified, refunded rejected", () => {
    expect(storeTone({ status: "completed" })).toBe("verified");
    expect(storeTone({ status: "refunded" })).toBe("rejected");
  });
  it("next says how it comes", () => {
    expect(storeNext({ status: "paid", fulfilment: "pickup", seller_disputed: false, resolution_note: null })).toMatch(/Collect/);
    expect(storeNext({ status: "paid", fulfilment: "delivery", seller_disputed: false, resolution_note: null })).toMatch(/delivers/);
  });
});

describe("store actions", () => {
  it("cancel only once the 3 days have passed, while still paid", () => {
    expect(canCancelStore({ status: "paid", cancellable_from: "2026-12-10T00:00:00Z" }, Date.parse("2026-12-09T00:00:00Z"))).toBe(false);
    expect(canCancelStore({ status: "paid", cancellable_from: "2026-12-10T00:00:00Z" }, Date.parse("2026-12-10T00:00:01Z"))).toBe(true);
    expect(canCancelStore({ status: "ready", cancellable_from: "2026-12-10T00:00:00Z" }, Date.parse("2026-12-11T00:00:00Z"))).toBe(false);
  });
  it("a retry after a lost answer reads the order", () => {
    expect(storeActionLanded("confirm", { status: "completed" })).toBe(true);
    expect(storeActionLanded("cancel", { status: "refunded" })).toBe(true);
    expect(storeActionLanded("problem", { status: "ready" })).toBe(false);
  });
});

describe("closedWords", () => {
  it("never says nothing was charged when money came", () => {
    expect(closedWords({ status: "expired", payment: pay("success") }).body).not.toMatch(/Nothing was charged/);
    expect(closedWords({ status: "expired", payment: pay("success") }).body).toMatch(/sent back/);
  });
  it("a live prompt on a closed checkout: don't enter the PIN", () => expect(closedWords({ status: "cancelled", payment: pay("pending") }).body).toMatch(/Don't enter/));
  it("expired with no money: the hold ran out, nothing charged", () => {
    const w = closedWords({ status: "expired", payment: pay("expired") });
    expect(w.title).toBe("The hold ran out");
    expect(w.body).toMatch(/Nothing was charged/);
  });
  it("cancelled is not called a hold running out", () => expect(closedWords({ status: "cancelled", payment: null }).title).toBe("This checkout was closed"));
});
