import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ApiClientError } from "../../../lib/api.js";
import type { HireQuote } from "../../../lib/hire-quote.js";
import { HireSlip, canRequest, slipState } from "../HireSlip.js";

/** Phase 7 C3: the slip shows the API's total, and a stale or refused price is never booked against. */

const kes = (amount: number) => ({ amount, currency: "KES" as const });
// The API's total on purpose differs from the lines' sum: the slip must show the API's.
const quote: HireQuote = {
  quoted: false,
  lines: [{ id: "hire", unit: "day", quantity: 3, rate: kes(650_000), amount: kes(1_950_000), separate: false }],
  total: kes(1_950_100),
};
const q = (over: Partial<Parameters<typeof slipState>[0]>) =>
  slipState({ enabled: true, data: undefined, error: null, isPlaceholderData: false, isFetching: false, ...over });

describe("HireSlip", () => {
  it("shows the API's total, not a sum of its own", () => {
    const out = renderToStaticMarkup(createElement(HireSlip, { state: q({ data: quote }), onRetry: () => undefined }));
    expect(out).toContain('<span class="cr-visually-hidden">KES 19,501</span>');
  });
  it("marks a stale figure busy and blocks the request", () => {
    const s = q({ data: quote, isPlaceholderData: true });
    expect(canRequest(s)).toBe(false);
    expect(renderToStaticMarkup(createElement(HireSlip, { state: s, onRetry: () => undefined }))).toContain('aria-busy="true"');
  });
  it("a refused quote shows the API's words and blocks the request", () => {
    const s = q({ error: new ApiClientError(422, "below_minimum_hire", "This car is hired for a minimum of 3 days.") });
    expect(s).toEqual({ kind: "refused", message: "This car is hired for a minimum of 3 days." });
    expect(canRequest(s)).toBe(false);
  });
  it("a price that didn't load still lets the request go", () => {
    expect(canRequest(q({ error: new TypeError("Failed to fetch") }))).toBe(true);
    expect(canRequest(q({ error: new ApiClientError(429, "rate_limited", "Slow down") }))).toBe(true);
  });
  it("nothing to price, or still loading, blocks the request", () => {
    expect(canRequest(slipState({ enabled: false, data: undefined, error: null, isPlaceholderData: false, isFetching: false }))).toBe(false);
    expect(canRequest(q({ isFetching: true }))).toBe(false);
  });
});
