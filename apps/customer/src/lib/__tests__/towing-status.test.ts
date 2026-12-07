import { describe, expect, it } from "vitest";
import { TOW_STATUS, canAcceptTow, sortTows, towDay, towNext, towQuote, towTone } from "../towing-status.js";

/** Phase 7 C7c: a tow request's words. */

const ALL = ["requested", "quoted", "accepted", "declined", "completed", "cancelled"] as const;

describe("tow status", () => {
  it("every status has words and a next line", () => {
    for (const s of ALL) {
      expect(TOW_STATUS[s]).toBeTruthy();
      expect(towNext({ status: s })).toBeTruthy();
    }
  });
  it("tones: quote ready needs you; done is done; declined and cancelled are closed", () => {
    expect(towTone("quoted")).toBe("review");
    expect(towTone("requested")).toBe("pending");
    expect(towTone("accepted")).toBe("pending");
    expect(towTone("completed")).toBe("verified");
    expect(towTone("declined")).toBe("rejected");
    expect(towTone("cancelled")).toBe("rejected");
  });
  it("only a quoted request can be accepted", () => {
    expect(ALL.filter((s) => canAcceptTow({ status: s }))).toEqual(["quoted"]);
  });
});

describe("towQuote", () => {
  const amt = { amount: 850000, currency: "KES" as const };
  it("a figure, or agreed on the call; never a computed fare", () => {
    expect(towQuote({ status: "quoted", quoted_amount: amt })).toBe("KES 8,500");
    expect(towQuote({ status: "quoted", quoted_amount: null })).toBe("Price agreed on the call");
    expect(towQuote({ status: "accepted", quoted_amount: null })).toBe("Price agreed on the call");
  });
  it("nothing before a quote or on a closed request", () => {
    expect(towQuote({ status: "requested", quoted_amount: null })).toBeNull();
    expect(towQuote({ status: "declined", quoted_amount: null })).toBeNull();
    expect(towQuote({ status: "cancelled", quoted_amount: amt })).toBeNull();
  });
});

describe("towDay", () => {
  it("reads a full timestamp in Nairobi time", () => {
    expect(towDay("2026-12-06T22:30:00.000Z")).toBe("7 December 2026");
    expect(towDay("2026-12-06T10:00:00Z")).toBe("6 December 2026");
  });
});

describe("sortTows", () => {
  it("open first, newest first within each", () => {
    const rows = [
      { id: "a", status: "completed" as const, created_at: "2026-12-05T10:00:00Z" },
      { id: "b", status: "requested" as const, created_at: "2026-12-01T10:00:00Z" },
      { id: "c", status: "quoted" as const, created_at: "2026-12-06T10:00:00Z" },
      { id: "d", status: "cancelled" as const, created_at: "2026-12-07T10:00:00Z" },
    ];
    expect(sortTows(rows).map((r) => r.id)).toEqual(["c", "b", "d", "a"]);
  });
});
