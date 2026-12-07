import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import type { PayView } from "../../../lib/pay-state.js";
import { PayStage, displayPhone, type PayStageProps } from "../PayStage.js";

/** Phase 7 C3: every M-Pesa state on screen, and paid shows the plate. */

const base: PayStageProps = {
  view: "ready",
  amountCents: 1_950_000,
  bookingRef: "CB-261207-004",
  summary: "KES 19,500 for Toyota Prado 2020",
  kicker: "Paid. You're booked.",
  receipt: null,
  tips: [],
  phone: "254712345678",
  editingPhone: false,
  onPhone: () => undefined,
  onEditPhone: () => undefined,
  phoneError: null,
  onPay: () => undefined,
  busy: false,
  online: true,
  error: null,
  failureReason: null,
  onRetryLoad: () => undefined,
};

const html = (over: Partial<PayStageProps>) =>
  renderToStaticMarkup(createElement(MemoryRouter, null, createElement(PayStage, { ...base, ...over })));

describe("PayStage", () => {
  it("paid shows the plate", () => {
    const out = html({ view: "paid", receipt: "NLJ7RT61SV" });
    expect(out).toContain('aria-label="Booking C B - 2 6 1 2 0 7 - 0 0 4"');
    expect(out).toContain("cr-plate is-stamped");
    expect(out).toContain("M-Pesa NLJ7RT61SV");
    expect(out).toContain("Paid. You&#x27;re booked.");
    expect(out).not.toContain("Pay KES");
  });
  it("ready asks to pay the booking's own amount from the known number", () => {
    const out = html({ view: "ready" });
    expect(out).toContain("Pay KES 19,500");
    expect(out).toContain("Pay by M-Pesa from 0712 345 678");
  });
  it("timed out offers try again and another number", () => {
    const out = html({ view: "timed-out" });
    expect(out).toContain("No answer from your phone");
    expect(out).toContain("Try again");
    expect(out).toContain("Use another number");
  });
  it("failed shows the provider's words and try again", () => {
    const out = html({ view: "failed", failureReason: "Request cancelled by user" });
    expect(out).toContain("Request cancelled by user");
    expect(out).toContain("Try again");
  });
  it("sent and still waiting have no pay or resend button", () => {
    for (const view of ["sent", "waiting"] as PayView[]) {
      const out = html({ view });
      expect(out).not.toMatch(/<button/);
    }
    expect(html({ view: "waiting" })).toContain("Still waiting for your phone");
    expect(html({ view: "sent" })).toContain("Check your phone and enter your M-Pesa PIN");
  });
  it("loading and an unread payment never show a Pay button", () => {
    expect(html({ view: "loading" })).not.toContain("Pay KES");
    const unknown = html({ view: "unknown" });
    expect(unknown).not.toContain("Pay KES");
    expect(unknown).toContain("Try again");
  });
  it("offline with nothing read yet says so, not a skeleton", () => {
    expect(html({ view: "loading", online: false })).toContain("You&#x27;re offline");
  });
  it("with no known number the field is open", () => {
    const out = html({ view: "ready", phone: "", editingPhone: true });
    expect(out).toContain("M-Pesa number");
    expect(out).toContain("Pay by M-Pesa<");
  });
  it("offline disables pay and says why", () => {
    const out = html({ view: "ready", online: false });
    expect(out).toMatch(/<button[^>]*disabled=""[^>]*>.*Pay KES 19,500/);
    expect(out).toContain("You&#x27;re offline. Pay once you&#x27;re back.");
  });
  it("only the status line is live", () => {
    expect(html({ view: "waiting" }).match(/aria-live/g)).toHaveLength(1);
  });
  it("says nothing about commission or deposit in any state", () => {
    for (const view of ["ready", "sent", "waiting", "timed-out", "failed", "cancelled", "paid"] as PayView[]) {
      expect(html({ view })).not.toMatch(/commission|deposit/i);
    }
  });
  it("formats a Kenyan number for display only", () => {
    expect(displayPhone("254712345678")).toBe("0712 345 678");
    expect(displayPhone("0712345678")).toBe("0712 345 678");
    expect(displayPhone("+44 7700")).toBe("+44 7700");
  });
});
