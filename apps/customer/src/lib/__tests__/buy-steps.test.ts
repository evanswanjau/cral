import { describe, expect, it } from "vitest";
import { ApiClientError } from "../api.js";
import {
  MESSAGE_MAX,
  VIEWING_QUESTIONS,
  noteMax,
  readBuyDraft,
  sendableDay,
  viewingDays,
  viewingError,
  viewingMessage,
} from "../buy-steps.js";

/** Phase 7 C5: the buying steps feed the existing viewing request and lose nothing. */

describe("viewingMessage and noteMax", () => {
  it("joins the picked questions and the note on one line; empty is null", () => {
    expect(viewingMessage(["Any accidents?", "Can I bring a mechanic?"], "  Saturday is best. ")).toBe(
      "Any accidents?; Can I bring a mechanic?; Saturday is best.",
    );
    expect(viewingMessage([], "   ")).toBeNull();
  });
  it("all four questions and a note at its limit fit in 500, nothing cut", () => {
    const qs = [...VIEWING_QUESTIONS];
    const note = "x".repeat(noteMax(qs));
    expect(viewingMessage(qs, note)!.length).toBe(MESSAGE_MAX);
    expect(noteMax([])).toBe(MESSAGE_MAX);
  });
});

describe("viewingDays", () => {
  it("14 Nairobi days from today, today and tomorrow named", () => {
    // 22:30 UTC is 01:30 the next day in Nairobi.
    const days = viewingDays(new Date("2026-12-07T22:30:00.000Z"));
    expect(days).toHaveLength(14);
    expect(days[0]!.key).toBe("2026-12-08");
    expect(days[0]!.label).toMatch(/^Today, /);
    expect(days[1]!.label).toMatch(/^Tomorrow, /);
    expect(days[13]!.key).toBe("2026-12-21");
  });
  it("a day no longer offered sends as tomorrow", () => {
    const days = viewingDays(new Date("2026-12-07T09:00:00.000Z"));
    expect(sendableDay("2026-12-06", days)).toBe("2026-12-08");
    expect(sendableDay("2026-12-10", days)).toBe("2026-12-10");
  });
});

describe("readBuyDraft", () => {
  const days = viewingDays(new Date("2026-12-07T09:00:00.000Z"));
  it("keeps what is still good, drops the rest", () => {
    expect(readBuyDraft({ step: 2, questions: ["Any accidents?", "Free car?"], note: "Hi", day: "2026-12-09", slot: "evening" }, days)).toEqual({
      step: 2,
      questions: ["Any accidents?"],
      note: "Hi",
      day: "2026-12-09",
      slot: "evening",
    });
    expect(readBuyDraft({ step: 7, day: "2026-11-01", slot: "night" }, days)).toEqual({});
    expect(readBuyDraft(null, days)).toEqual({});
  });
});

describe("viewingError", () => {
  it("says each refusal plainly", () => {
    expect(viewingError(new ApiClientError(409, "viewing_already_requested", "x")).message).toBe("You've already asked to view this car.");
    expect(viewingError(new ApiClientError(404, "sale_listing_not_found", "x")).message).toBe("This car isn't for sale any more.");
    expect(viewingError(new ApiClientError(409, "own_listing", "x")).message).toBe("This is your own car.");
    expect(viewingError(new ApiClientError(422, "preferred_day_out_of_range", "x")).message).toBe("Pick another day.");
    expect(viewingError(new ApiClientError(429, "rate_limited", "x")).message).toBe("Too many requests. Try again in an hour.");
    expect(viewingError(new TypeError("fetch failed")).code).toBe("network");
    expect(viewingError(new ApiClientError(422, "something_new", "The server's words.")).message).toBe("The server's words.");
  });
});
