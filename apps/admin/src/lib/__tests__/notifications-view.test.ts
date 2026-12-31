import { describe, expect, it } from "vitest";
import { ADMIN_NOTIFICATION_KINDS } from "@cral/types/src/ops-access";
import { KIND_WORDS, badgeText, openPath, rowWords, safeHref } from "../notifications-view.js";

/** The bell and the Notifications page (2026-12-17). */

describe("safeHref", () => {
  it("opens a Portal path and nothing else", () => {
    expect(safeHref("/bookings/bkg_01JF2ZQ8V6T3R9M4K7W1X5Y0BC")).toBe("/bookings/bkg_01JF2ZQ8V6T3R9M4K7W1X5Y0BC");
    expect(safeHref("/renters?filter=pending")).toBe("/renters?filter=pending");
    expect(safeHref("//evil.example/x")).toBe("/notifications");
    expect(safeHref("https://evil.example")).toBe("/notifications");
    expect(safeHref("javascript:alert(1)")).toBe("/notifications");
  });
});

describe("words", () => {
  it("names every kind the API sends", () => {
    for (const k of ADMIN_NOTIFICATION_KINDS) expect(KIND_WORDS[k], k).toBeTruthy();
  });

  it("caps the badge and hides it at zero", () => {
    expect(badgeText(0)).toBeNull();
    expect(badgeText(7)).toBe("7");
    expect(badgeText(140)).toBe("99+");
  });

  it("opens through the mark-read route", () => {
    expect(openPath({ id: "anf_1" })).toBe("/notifications/anf_1/open");
  });

  it("says unread first, then the kind and the words", () => {
    const n = { id: "anf_1", kind: "return_overdue" as const, title: "CB-1 return overdue", body: "Due back 17 Dec, 10:00 at Westlands.", href: "/bookings/bkg_1", read_at: null, created_at: "2026-12-17T09:00:00.000Z" };
    expect(rowWords(n)).toBe("Unread. Return overdue: CB-1 return overdue. Due back 17 Dec, 10:00 at Westlands.");
    expect(rowWords({ ...n, read_at: "2026-12-17T09:05:00.000Z", body: null })).toBe("Return overdue: CB-1 return overdue.");
  });
});
