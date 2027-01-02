import { describe, expect, it } from "vitest";
import type { BookingStatus, HandoverStatus } from "../bookings-api.js";
import { cancelCopy, handoverLine, tripPollMs, tripStage, tripStatus } from "../trip-status.js";
import { safeNext } from "../safe-next.js";
import { timeAgo } from "../time-ago.js";

/** Phase 7 C6: the account area's words, tested where users get hurt. */

const ALL: BookingStatus[] = ["requested", "quote_requested", "quoted", "confirmed", "active", "completed", "declined", "expired", "cancelled"];
const STATES: HandoverStatus["state"][] = ["otp_sent", "otp_verified", "condition_logged", "confirmed", "completed", "expired", "failed"];

describe("tripStatus", () => {
  it("every status has a glyph tone and a word, and none is a trust claim", () => {
    for (const s of ALL) {
      const t = tripStatus(s);
      expect(["pending", "review", "verified", "rejected"]).toContain(t.tone);
      expect(t.label.length).toBeGreaterThan(0);
      expect(t.label).not.toMatch(/verif|inspect|trusted/i);
    }
  });
});

describe("handoverLine", () => {
  it("never shows a code: no digits but the masked destination's", () => {
    for (const state of STATES) {
      for (const code_holder of ["hirer", "driver"] as const) {
        const line = handoverLine({ state, code_holder, masked_destination: "j***@gmail.com" });
        expect(line.replace("j***@gmail.com", "")).not.toMatch(/\d/);
      }
    }
  });
  it("says where an emailed code went, and that the driver holds theirs", () => {
    expect(handoverLine({ state: "otp_sent", code_holder: "hirer", masked_destination: "j***@gmail.com" })).toBe(
      "Sent to j***@gmail.com. Read it to the owner.",
    );
    expect(handoverLine({ state: "otp_sent", code_holder: "hirer", masked_destination: null })).toBe("Sent to your email.");
    expect(handoverLine({ state: "otp_sent", code_holder: "driver", masked_destination: null })).toMatch(/Your driver has it/);
  });
});

describe("cancelCopy", () => {
  it("an open request or an unpaid booking has had nothing charged", () => {
    for (const s of ["requested", "quote_requested", "quoted"] as const) expect(cancelCopy(s, false, "KES 9,000")?.body).toBe("Nothing has been charged.");
    expect(cancelCopy("confirmed", false, "KES 9,000")?.body).toBe("Nothing has been charged.");
  });
  it("a paid booking names the amount going back, the booking's own total", () => {
    expect(cancelCopy("confirmed", true, "KES 9,000")?.body).toBe("KES 9,000 goes back to the number you paid with.");
  });
  it("claims nothing either way while the payment state is unknown", () => {
    const body = cancelCopy("confirmed", undefined, "KES 9,000")?.body ?? "";
    expect(body).not.toMatch(/Nothing has been charged|KES/);
  });
  it("nothing to cancel once on hire or closed", () => {
    for (const s of ["active", "completed", "declined", "expired", "cancelled"] as const) expect(cancelCopy(s, true, "KES 1")).toBeNull();
  });
  it("a quote is turned down, a request withdrawn", () => {
    expect(cancelCopy("quoted", false, "")?.action).toBe("No thanks");
    expect(cancelCopy("requested", false, "")?.action).toBe("Withdraw request");
  });
});

describe("safeNext", () => {
  it("follows a same-site path only", () => {
    expect(safeNext("/bookings/bkg_1")).toBe("/bookings/bkg_1");
    expect(safeNext("/cars/veh_1/book?from=2026-12-08&to=2026-12-10")).toBe("/cars/veh_1/book?from=2026-12-08&to=2026-12-10");
    expect(safeNext("//evil.example")).toBe("");
    expect(safeNext("/\\evil.example")).toBe("");
    expect(safeNext("https://evil.example")).toBe("");
    expect(safeNext(null)).toBe("");
  });
});

describe("timeAgo", () => {
  it("reads short", () => {
    const now = Date.parse("2026-12-07T12:00:00.000Z");
    expect(timeAgo("2026-12-07T11:59:40.000Z", now)).toBe("just now");
    expect(timeAgo("2026-12-07T11:55:00.000Z", now)).toBe("5m ago");
    expect(timeAgo("2026-12-07T09:00:00.000Z", now)).toBe("3h ago");
    expect(timeAgo("2026-12-05T12:00:00.000Z", now)).toBe("2d ago");
  });
});

type StageInput = Parameters<typeof tripStage>[0];
const stageOf = (over: Partial<StageInput>, paid = false) =>
  tripStage({ status: "confirmed", documents: { cleared: true, items: [] }, handovers: [], ...over }, paid);

describe("tripStage", () => {
  it("a request waits on the owner; an old paid one shows its receipt", () => {
    expect(stageOf({ status: "requested" }).now).toBe("wait");
    expect(stageOf({ status: "requested" }, true).now).toBe("pay");
  });
  it("no Pay until CRAL clears the papers, but a paid booking keeps its receipt", () => {
    const notCleared = { documents: { cleared: false, items: [] } };
    expect(stageOf({ ...notCleared }).now).toBe("papers");
    expect(stageOf({ ...notCleared, status: "active" }).now).toBe("papers");
    expect(stageOf({ ...notCleared }, true).now).toBe("pay");
    expect(stageOf({}).now).toBe("pay");
  });
  it("papers are shown while the owner decides, only if not cleared", () => {
    expect(stageOf({ status: "requested", documents: { cleared: false, items: [] } }).papersWhileOpen).toBe(true);
    expect(stageOf({ status: "quoted", documents: { cleared: true, items: [] } }).papersWhileOpen).toBe(false);
    expect(stageOf({ status: "confirmed", documents: { cleared: false, items: [] } }).papersWhileOpen).toBe(false);
  });
  it("quotes are their own card", () => {
    expect(stageOf({ status: "quote_requested" }).now).toBe("quote");
    expect(stageOf({ status: "quoted" }).now).toBe("quote");
  });
  it("the driver code card only for a confirmed job whose code the driver holds", () => {
    const h = (state: HandoverStatus["state"], code_holder: "driver" | "hirer"): HandoverStatus => ({
      kind: "pickup",
      state,
      code_holder,
      masked_destination: null,
      otp_expires_at: null,
      completed_at: null,
    });
    expect(stageOf({ handovers: [h("otp_sent", "driver")] }).driverCode).toBe(true);
    expect(stageOf({ handovers: [h("failed", "driver")] }).driverCode).toBe(true);
    expect(stageOf({ handovers: [h("otp_sent", "hirer")] }).driverCode).toBe(false);
    expect(stageOf({ handovers: [h("completed", "driver")] }).driverCode).toBe(false);
    expect(stageOf({ status: "active", handovers: [h("otp_sent", "driver")] }).driverCode).toBe(false);
  });
});

describe("tripPollMs", () => {
  const base = { status: "confirmed" as BookingStatus, documents: { cleared: true, items: [] }, vehicle: null, driver: null, handovers: [] };
  it("asks again while someone else must answer, and stops when nothing is pending", () => {
    expect(tripPollMs({ ...base, status: "requested" })).toBe(8000);
    expect(tripPollMs({ ...base, status: "quoted" })).toBe(8000);
    expect(tripPollMs({ ...base, documents: { cleared: false, items: [] } })).toBe(30000);
    expect(tripPollMs({ ...base, driver: { id: "drv_1", display_name: "Peter K.", merchant_name: "Moti" } })).toBe(10000);
    expect(tripPollMs({ ...base, status: "completed" })).toBe(false);
    expect(tripPollMs(undefined)).toBe(false);
  });
  it("asks again once the time to pay is up, and while money is on its way back", () => {
    const now = Date.parse("2027-01-07T12:00:00Z");
    const hold = (due_at: string) => ({ ...base, hold: { step: "pay" as const, due_at } });
    expect(tripPollMs(hold("2027-01-07T12:01:00Z"), now)).toBe(false);
    expect(tripPollMs(hold("2027-01-07T12:00:00Z"), now)).toBe(15000);
    expect(tripPollMs({ ...base, status: "expired", money_back: "checking" }, now)).toBe(30000);
    expect(tripPollMs({ ...base, status: "expired", money_back: "sent" }, now)).toBe(false);
  });
});
