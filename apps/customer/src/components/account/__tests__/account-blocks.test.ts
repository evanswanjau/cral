import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import type { Session } from "../../../lib/auth-api.js";
import type { HandoverStatus } from "../../../lib/bookings-api.js";
import { SessionList } from "../SessionList.js";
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
