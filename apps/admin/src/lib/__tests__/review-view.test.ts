import { describe, expect, it } from "vitest";
import merchantService from "../../../../api/src/modules/merchant/service.ts?raw";
import outletSchemas from "../../../../api/src/modules/outlets/schemas.ts?raw";
import saleSchemas from "../../../../api/src/modules/sale-listings/schemas.ts?raw";
import partsSchemas from "../../../../api/src/modules/parts-products/schemas.ts?raw";
import { ApiClientError } from "../api.js";
import { money, reviewTone } from "../../components/console/status.js";
import {
  PHOTO_MINIMUM,
  actionsLocked,
  canConfirm,
  canWaive,
  caseBadge,
  closeUnlessBusy,
  docStateWords,
  explainedWords,
  failureOutcome,
  photoLine,
  progressWords,
  staleLine,
  vehicleDock,
  waitingLine,
} from "../review-view.js";

/**
 * Phase 7 O2a: the review screens' rules. The API decides; these pin what
 * the screens do with its answers and its failures.
 */

const FALLBACK = "That didn't work. Try again.";

describe("explainedWords", () => {
  it("shows the API's words for an explained 4xx", () => {
    const e = new ApiClientError(422, "checklist_incomplete", "Answer every check first.");
    expect(explainedWords(e, FALLBACK)).toBe("Answer every check first.");
  });

  it("falls back on a 5xx, a network failure and unknown_error", () => {
    expect(explainedWords(new ApiClientError(500, "internal_error", "boom at line 3"), FALLBACK)).toBe(FALLBACK);
    expect(explainedWords(new ApiClientError(503, "unavailable", "upstream"), FALLBACK)).toBe(FALLBACK);
    expect(explainedWords(new TypeError("Failed to fetch"), FALLBACK)).toBe(FALLBACK);
    expect(explainedWords(new ApiClientError(400, "unknown_error", "raw text"), FALLBACK)).toBe(FALLBACK);
    expect(explainedWords("nope", FALLBACK)).toBe(FALLBACK);
  });
});

describe("failureOutcome", () => {
  it("re-reads after a 409, with the API's words", () => {
    const e = new ApiClientError(409, "vehicle_not_in_review", "This vehicle is no longer in review.");
    expect(failureOutcome(e, FALLBACK)).toEqual({ words: "This vehicle is no longer in review.", reRead: true });
  });

  it("re-reads after any failure, with the plain fallback when it isn't explained", () => {
    expect(failureOutcome(new ApiClientError(500, "internal_error", "stack"), FALLBACK)).toEqual({ words: FALLBACK, reRead: true });
    expect(failureOutcome(new TypeError("Failed to fetch"), FALLBACK)).toEqual({ words: FALLBACK, reRead: true });
  });
});

describe("actionsLocked", () => {
  it("locks every decision offline or while anything is on its way", () => {
    expect(actionsLocked({ online: true, pending: false })).toBe(false);
    expect(actionsLocked({ online: false, pending: false })).toBe(true);
    expect(actionsLocked({ online: true, pending: true })).toBe(true);
    expect(actionsLocked({ online: false, pending: true })).toBe(true);
  });
});

describe("staleLine", () => {
  it("says offline first, then a failed refresh, else nothing", () => {
    expect(staleLine({ online: false, refreshFailed: true })).toBe("You're offline. This may be out of date.");
    expect(staleLine({ online: true, refreshFailed: true })).toBe("This didn't refresh.");
    expect(staleLine({ online: true, refreshFailed: false })).toBeNull();
  });
});

describe("canConfirm", () => {
  it("needs a note where the merchant reads one", () => {
    expect(canConfirm({ pending: false, online: true, note: "  ", noteRequired: true })).toBe(false);
    expect(canConfirm({ pending: false, online: true, note: "Fix the scan", noteRequired: true })).toBe(true);
    expect(canConfirm({ pending: false, online: true, note: "", noteRequired: false })).toBe(true);
  });

  it("is off while sending and while offline, note or not", () => {
    expect(canConfirm({ pending: true, online: true, note: "Fix it", noteRequired: true })).toBe(false);
    expect(canConfirm({ pending: false, online: false, note: "Fix it", noteRequired: true })).toBe(false);
    expect(canConfirm({ pending: false, online: false, note: "", noteRequired: false })).toBe(false);
  });
});

describe("closeUnlessBusy", () => {
  it("ignores a close while the sheet's action is on its way", () => {
    let closed = 0;
    const close = () => {
      closed += 1;
    };
    closeUnlessBusy(true, close)();
    expect(closed).toBe(0);
    closeUnlessBusy(false, close)();
    expect(closed).toBe(1);
  });
});

describe("canWaive", () => {
  it("is the owner only (the API checks admin_super too)", () => {
    expect(canWaive("admin_super")).toBe(true);
    expect(canWaive("admin_finance")).toBe(false);
    expect(canWaive("admin_reviewer")).toBe(false);
    expect(canWaive("admin_sales")).toBe(false);
    expect(canWaive(null)).toBe(false);
    expect(canWaive(undefined)).toBe(false);
  });
});

describe("photo minimums", () => {
  const constant = (src: string, name: string) => Number(new RegExp(`const ${name} = (\\d+);`).exec(src)?.[1]);

  it("match the API's own constants", () => {
    expect(PHOTO_MINIMUM.vehicle).toBe(constant(merchantService, "MIN_VEHICLE_PHOTOS"));
    expect(PHOTO_MINIMUM.outlet).toBe(constant(outletSchemas, "MIN_OUTLET_PHOTOS"));
    expect(PHOTO_MINIMUM.sale).toBe(constant(saleSchemas, "MIN_SALE_PHOTOS"));
    expect(PHOTO_MINIMUM.part).toBe(constant(partsSchemas, "MIN_PRODUCT_PHOTOS"));
  });

  it("names the minimum under the photos", () => {
    expect(photoLine(2, "vehicle")).toBe("2 uploaded, 3 needed");
  });
});

describe("vehicleDock", () => {
  const blockers = { checklist_outstanding: 0, flagged: 0, documents: 0, merchant_not_approved: false };

  it("offers approve only when the API says it can", () => {
    expect(vehicleDock({ can_approve: true, approve_blockers: blockers })).toBe("approve");
  });

  it("puts flags first, then the business, then documents", () => {
    expect(vehicleDock({ can_approve: false, approve_blockers: { ...blockers, flagged: 2, merchant_not_approved: true, documents: 1 } })).toBe("flagged");
    expect(vehicleDock({ can_approve: false, approve_blockers: { ...blockers, merchant_not_approved: true, documents: 1 } })).toBe("merchant");
    expect(vehicleDock({ can_approve: false, approve_blockers: { ...blockers, documents: 1 } })).toBe("documents");
  });
});

describe("caseBadge and reviewTone", () => {
  it("says Ready to decide only while open and the API says so", () => {
    expect(caseBadge({ status: "review", can_decide: true })).toEqual({ tone: "review", label: "Ready to decide" });
    expect(caseBadge({ status: "pending", can_decide: false })).toEqual({ tone: "pending", label: "Needs review" });
    expect(caseBadge({ status: "live", can_decide: true })).toEqual({ tone: "verified", label: "Live" });
  });

  it("never uses the boosted tone", () => {
    for (const s of ["pending", "review", "action", "live", "rejected"] as const) {
      expect(reviewTone(s)).not.toBe("boosted");
    }
    expect(caseBadge({ status: "action", can_decide: false })).toEqual({ tone: "pending", label: "Changes sent" });
    expect(caseBadge({ status: "rejected", can_decide: false })).toEqual({ tone: "rejected", label: "Rejected" });
  });
});

describe("words", () => {
  it("ages a case against its SLA", () => {
    expect(waitingLine(5, 2)).toEqual({ words: "Waiting 5h", state: "ok" });
    expect(waitingLine(31, 2)).toEqual({ words: "Waiting 1d 7h, due today", state: "due" });
    expect(waitingLine(50, 2)).toEqual({ words: "Overdue, waiting 2d 2h", state: "overdue" });
  });

  it("names document states and the dock's progress plainly", () => {
    expect(docStateWords("pending", true)).toBe("Accepted");
    expect(docStateWords("rejected")).toBe("Sent back");
    expect(docStateWords("missing")).toBe("Not uploaded");
    expect(progressWords({ checked: 3, total: 4, flagged: 0 }, false)).toBe("1 check left");
    expect(progressWords({ checked: 4, total: 4, flagged: 1 }, true)).toBe("Checklist done, 1 flagged");
  });

  it("shows a zero amount as money, a missing one as a dash", () => {
    expect(money(null)).toBe("-");
    expect(money(undefined)).toBe("-");
    expect(money(0)).toMatch(/^KES 0/);
  });

  it("uses no long dash, ellipsis, middle dot or minus sign", () => {
    const banned = /[\u2013\u2014\u2026\u00b7\u2212]/;
    const words = [
      staleLine({ online: false, refreshFailed: false }),
      staleLine({ online: true, refreshFailed: true }),
      waitingLine(50, 2).words,
      photoLine(1, "sale"),
      progressWords({ checked: 4, total: 4, flagged: 0 }, true),
      ...(["ok", "pending", "expiring", "rejected", "missing"] as const).map((s) => docStateWords(s)),
    ];
    for (const w of words) expect(w).not.toMatch(banned);
  });
});
