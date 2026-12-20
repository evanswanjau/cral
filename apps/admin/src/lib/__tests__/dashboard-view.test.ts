import { describe, expect, it } from "vitest";
import type { DueHandover } from "../dashboard-api.js";
import { changeWords, dueName, dueWords, nairobiToday, runsWords, runWhen, shortDay } from "../dashboard-view.js";

/**
 * The Dashboard's rules (2026-12-17): figures as the API sent them (money
 * from integer cents), and handovers read in Nairobi time.
 */

describe("changeWords", () => {
  const c = (value: number) => ({ text: String(value), value });
  it("says up, down or the same, with plain ASCII signs", () => {
    expect(changeWords(c(5), c(2), false, "yesterday")).toEqual({ short: "+3", long: "up 3 on yesterday", dir: "up" });
    expect(changeWords(c(1), c(4), false, "last week")).toEqual({ short: "-3", long: "down 3 on last week", dir: "down" });
    expect(changeWords(c(2), c(2), false, "yesterday").long).toBe("same as yesterday");
  });

  it("states a money gap in shillings from cents", () => {
    expect(changeWords(c(150_000), c(50_000), true, "yesterday").long).toBe("up 1,000 on yesterday");
  });
});

describe("handovers", () => {
  const now = new Date("2026-12-17T09:00:00.000Z"); // 12:00 in Nairobi
  const h = (at: string, overdue: boolean, kind: "pickup" | "return" = "return"): DueHandover => ({
    booking_id: "bkg_1",
    ref: "CB-1",
    kind,
    at,
    overdue,
    renter_name: "Jane Wanjiru",
    subject: "KDL 442N",
    place: "Westlands",
  });

  it("reads today's time, tomorrow's, and how late an overdue one is", () => {
    expect(dueWords(h("2026-12-17T11:30:00.000Z", false), now)).toBe("14:30");
    expect(dueWords(h("2026-12-18T06:00:00.000Z", false), now)).toBe("Tomorrow 09:00");
    expect(dueWords(h("2026-12-17T07:00:00.000Z", true), now)).toBe("2 h late, due 10:00");
    expect(dueWords(h("2026-12-17T08:45:00.000Z", true), now)).toBe("15 min late, due 11:45");
  });

  it("names what is handed over and to whom", () => {
    expect(dueName(h("2026-12-17T11:30:00.000Z", false))).toBe("Return of KDL 442N for Jane Wanjiru");
    expect(dueName({ ...h("2026-12-17T11:30:00.000Z", false, "pickup"), subject: "" })).toBe("Pickup for Jane Wanjiru");
  });
});

describe("nairobiToday", () => {
  it("is already tomorrow in Nairobi from 21:00 UTC", () => {
    expect(nairobiToday(new Date("2026-12-17T20:59:00.000Z"))).toBe("2026-12-17");
    expect(nairobiToday(new Date("2026-12-17T21:00:00.000Z"))).toBe("2026-12-18");
  });
});

describe("payout run dates (2026-12-18 brief)", () => {
  it("shortDay reads the Nairobi day string, adding the year only when it differs", () => {
    expect(shortDay("2026-10-12", "2026-12-18")).toBe("12 Oct");
    expect(shortDay("2026-01-05", "2026-12-18")).toBe("5 Jan");
    expect(shortDay("2025-10-12", "2026-12-18")).toBe("12 Oct 2025");
  });

  it("runWhen: failed, then late (its day has passed), else when it goes out", () => {
    expect(runWhen({ status: "failed", run_date: "2026-12-20" }, "2026-12-18")).toEqual({ text: "Failed", tone: "failed" });
    expect(runWhen({ status: "scheduled", run_date: "2026-10-12" }, "2026-12-18")).toEqual({ text: "Was due 12 Oct", tone: "late" });
    expect(runWhen({ status: "scheduled", run_date: "2026-12-18" }, "2026-12-18")).toEqual({ text: "Goes out 18 Dec", tone: "plain" });
    expect(runWhen({ status: "scheduled", run_date: "2026-12-22" }, "2026-12-18")).toEqual({ text: "Goes out 22 Dec", tone: "plain" });
  });

  it("runsWords counts runs and states the net in shillings from cents", () => {
    expect(runsWords(24, 12_924_800)).toBe("24 runs, KES 129,248");
    expect(runsWords(1, 50_000)).toBe("1 run, KES 500");
  });
});
