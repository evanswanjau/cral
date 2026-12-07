import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import type { Session } from "../../../lib/auth-api.js";
import type { HandoverStatus } from "../../../lib/bookings-api.js";
import type { MySaleViewing } from "../../../lib/sales-api.js";
import { SessionList } from "../SessionList.js";
import { ViewingCardView, closedLine, needsAnswer } from "../ViewingCard.js";
import { HandoverBlock } from "../../trip/TripBlocks.js";
import { PAPER_STATE } from "../../hire/RenterPapers.js";

/** Phase 7 C6: the account area's markup where users get hurt. */

const html = (el: ReactElement) => renderToStaticMarkup(createElement(MemoryRouter, null, el));

describe("SessionList", () => {
  const sessions: Session[] = [
    { id: "ses_1", device: "Chrome on Android", approximate_location: null, last_seen_at: "2026-12-07T09:00:00.000Z", is_current: true },
    { id: "ses_2", device: "Safari on iPhone", approximate_location: "Nairobi", last_seen_at: "2026-12-06T09:00:00.000Z", is_current: false },
  ];
  it("offers Sign out for other devices only, never the one in use", () => {
    const out = html(createElement(SessionList, { sessions, revoking: null, onRevoke: () => {} }));
    expect(out.match(/>Sign out</g)).toHaveLength(1);
    expect(out).toContain("This device");
    expect(out).toContain("Nairobi");
  });
  it("says This device in plain text, not a trust badge", () => {
    expect(html(createElement(SessionList, { sessions, revoking: null, onRevoke: () => {} }))).not.toContain("cr-status");
  });
});

const viewing = (over: Partial<MySaleViewing> = {}): MySaleViewing => ({
  id: "svw_1",
  status: "requested",
  listing: { id: "sal_1", ref: "S-261207-004", title: "Toyota Fielder 2016", county: "Nakuru" },
  preferred_day: "2026-12-09",
  preferred_slot: "morning",
  message: null,
  scheduled_at: null,
  place: null,
  decline_reason: null,
  cancelled_by: null,
  cancel_reason: null,
  lapses_at: "2026-12-14T09:00:00.000Z",
  created_at: "2026-12-07T09:00:00.000Z",
  responded_at: null,
  asked_at: null,
  buyer_answer: null,
  seller_answer: null,
  seller: { name: "Jane", phone: null },
  ...over,
});

describe("ViewingCardView", () => {
  it("shows the seller's number only on a confirmed viewing", () => {
    const confirmed = html(
      createElement(ViewingCardView, {
        v: viewing({ status: "confirmed", scheduled_at: "2026-12-09T07:00:00.000Z", place: "Milimani", seller: { name: "Jane", phone: "+254722000000" } }),
      }),
    );
    expect(confirmed).toContain('href="tel:+254722000000"');
    // Even if a phone came through on a waiting request, it isn't shown.
    const waiting = html(createElement(ViewingCardView, { v: viewing({ seller: { name: "Jane", phone: "+254722000000" } }) }));
    expect(waiting).not.toContain("+254722000000");
    expect(waiting).toContain("Waiting for the seller");
  });
  it("asks Did you buy it? only once the day has passed and no final answer is in", () => {
    expect(needsAnswer(viewing({ status: "done" }))).toBe(true);
    expect(needsAnswer(viewing({ status: "done", buyer_answer: "bought" }))).toBe(false);
    expect(needsAnswer(viewing({ status: "done", seller_answer: "sold", buyer_answer: "deciding" }))).toBe(true);
    expect(needsAnswer(viewing({ status: "confirmed" }))).toBe(false);
  });
  it("says how a closed one ended", () => {
    expect(closedLine(viewing({ status: "cancelled", cancel_reason: "listing_sold" }))).toBe("The car was sold.");
    expect(closedLine(viewing({ status: "lapsed" }))).toMatch(/7 days/);
    expect(closedLine(viewing({ status: "requested" }))).toBeNull();
  });
});

describe("HandoverBlock", () => {
  const h = (over: Partial<HandoverStatus>): HandoverStatus => ({
    kind: "pickup",
    state: "otp_sent",
    code_holder: "hirer",
    masked_destination: "j***@gmail.com",
    otp_expires_at: "2026-12-07T10:00:00.000Z",
    completed_at: null,
    ...over,
  });
  it("shows where each code stands, newest of each kind, never a code", () => {
    const out = html(
      createElement(HandoverBlock, {
        handovers: [h({ kind: "return", state: "otp_sent" }), h({ state: "completed" }), h({ state: "expired" })],
      }),
    );
    expect(out).toContain("Pickup code");
    expect(out).toContain("Return code");
    expect(out).toContain("Done.");
    expect(out).not.toContain("Expired");
    expect(out.replace(/j\*\*\*@gmail\.com/g, "")).not.toMatch(/>\s*\d{4,6}\s*</);
  });
  it("renders nothing with no handover", () => expect(html(createElement(HandoverBlock, { handovers: [] }))).toBe(""));
});

describe("PAPER_STATE", () => {
  it("says Cleared only for a paper Ops cleared, and never verified", () => {
    for (const [state, s] of Object.entries(PAPER_STATE)) {
      expect(s.label).not.toMatch(/verif|inspect/i);
      if (state !== "ok") expect(s.label).not.toBe("Cleared");
    }
  });
});
