import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { payTips } from "../../../lib/pay-tips.js";
import { PayStage, type PayStageProps } from "../PayStage.js";

/**
 * Phase 7 C4, Review focus 3: a driver booking pays on the same screen as
 * a car. A prompt that times out still offers Try again, and paid stamps
 * the ref and says what happens with a driver.
 */

const driverBooking = {
  status: "confirmed" as const,
  vehicle: null,
  driver: { display_name: "Peter Otieno", merchant_name: "Lakeside Drivers" },
};

const base: PayStageProps = {
  view: "ready",
  amountCents: 250_000,
  bookingRef: "CB-261212-011",
  summary: "KES 2,500 for Driver Peter Otieno",
  kicker: "Paid. You're booked.",
  receipt: null,
  tips: payTips(driverBooking as never),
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

describe("payTips", () => {
  it("a driver alone: who is coming and the code they read out, no plate to match", () => {
    const tips = payTips(driverBooking as never);
    expect(tips).toEqual([
      "Your driver is Peter Otieno, from Lakeside Drivers.",
      "Your driver reads you a 4-digit code. Enter it on this page to start.",
    ]);
    expect(tips.join(" ")).not.toMatch(/plate/i);
  });
  it("nothing while the owner hasn't said yes", () => {
    expect(payTips({ ...driverBooking, status: "requested" } as never)).toEqual([]);
  });
  it("a car: match the plate", () => {
    const tips = payTips({ status: "confirmed", vehicle: { category: "car", registration: "KDA 123A" }, driver: null } as never);
    expect(tips[0]).toContain("KDA 123A");
  });
});

describe("PayStage for a driver booking", () => {
  it("timed out offers Try again on the same booking", () => {
    const out = html({ view: "timed-out" });
    expect(out).toContain("Try again");
    expect(out).toContain("KES 2,500");
  });
  it("paid stamps the ref and shows the driver's next steps", () => {
    const out = html({ view: "paid", receipt: "NLJ7RT61SV" });
    expect(out).toContain("cr-plate is-stamped");
    expect(out).toContain("Your driver is Peter Otieno");
    expect(out).toContain("4-digit code");
  });
});
