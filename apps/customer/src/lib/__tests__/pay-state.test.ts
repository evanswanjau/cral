import { describe, expect, it } from "vitest";
import { STILL_WAITING_MS, isTerminalFailure, paymentPollMs, payView } from "../pay-state.js";
import type { PaymentState } from "../payments-api.js";

/** Phase 7 C3: every M-Pesa state, read from the API, never guessed. */

const NOW = Date.parse("2026-12-07T10:00:00Z");
const state = (status: PaymentState["status"], over: Partial<PaymentState> = {}): PaymentState => ({
  status,
  amount: { amount: 1_950_000, currency: "KES" },
  phone: "254712345678",
  receipt: null,
  failure_reason: null,
  expires_at: new Date(NOW + 4 * 60_000).toISOString(),
  ...over,
});

describe("payView", () => {
  it("no read yet is loading, a failed read is unknown: never a Pay button", () => {
    expect(payView(undefined, { sentAt: null, now: NOW })).toBe("loading");
    expect(payView(undefined, { sentAt: null, now: NOW, loadFailed: true })).toBe("unknown");
  });
  it("maps each API state", () => {
    expect(payView(state("none", { expires_at: null }), { sentAt: null, now: NOW })).toBe("ready");
    expect(payView(state("success"), { sentAt: null, now: NOW })).toBe("paid");
    expect(payView(state("failed"), { sentAt: null, now: NOW })).toBe("failed");
    expect(payView(state("cancelled"), { sentAt: null, now: NOW })).toBe("cancelled");
    expect(payView(state("expired"), { sentAt: null, now: NOW })).toBe("timed-out");
  });
  it("a fresh prompt is sent, then still waiting", () => {
    expect(payView(state("pending"), { sentAt: NOW - 1000, now: NOW })).toBe("sent");
    expect(payView(state("pending"), { sentAt: NOW - STILL_WAITING_MS, now: NOW })).toBe("waiting");
  });
  it("a reload mid-prompt is still waiting, not a fresh Pay", () => {
    expect(payView(state("pending"), { sentAt: null, now: NOW })).toBe("waiting");
  });
  it("only the server's expired is timed out: past expiry by this clock is still waiting", () => {
    expect(payView(state("pending", { expires_at: new Date(NOW - 1).toISOString() }), { sentAt: NOW - 1000, now: NOW })).toBe("waiting");
  });
  it("timed out, failed and cancelled are the ones that start a new attempt", () => {
    expect(["timed-out", "failed", "cancelled"].every((v) => isTerminalFailure(v as never))).toBe(true);
    expect(isTerminalFailure("waiting")).toBe(false);
  });
});

describe("paymentPollMs", () => {
  it("polls every 3 s while pending, 10 s for two minutes after a timeout, then stops", () => {
    expect(paymentPollMs(state("pending"), NOW)).toBe(3000);
    expect(paymentPollMs(state("expired", { expires_at: new Date(NOW - 60_000).toISOString() }), NOW)).toBe(10_000);
    expect(paymentPollMs(state("expired", { expires_at: new Date(NOW - 3 * 60_000).toISOString() }), NOW)).toBe(false);
    expect(paymentPollMs(state("success"), NOW)).toBe(false);
  });
});
