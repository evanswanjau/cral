import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import partsSchemas from "../../../../api/src/modules/parts-products/schemas.ts?raw";
import partsProductsService from "../../../../api/src/modules/parts-products/service.ts?raw";
import casePage from "../../pages/parts/Case.tsx?raw";
import reportsPage from "../../pages/parts/Reports.tsx?raw";
import reviewsPage from "../../pages/parts/ReviewsAdmin.tsx?raw";
import partsItemsSrc from "../../components/console/review/PartsItems.tsx?raw";
import modalsSrc from "../../components/console/review/modals.tsx?raw";
import reviewCasesSrc from "../review-cases.ts?raw";
import { ApiClientError } from "../api.js";
import type { AdminPartsReview, PartsCase, PartsReport } from "../parts-api.js";
import { PRODUCT_STATUS_VIEW } from "../queue-view.js";
import { canConfirm, failureOutcome } from "../review-view.js";
import { StatusChip } from "../../components/console/review/CaseParts.js";
import { ReportItem, ReviewItem } from "../../components/console/review/PartsItems.js";
import {
  PARTS_TRUST_THRESHOLD,
  firstPageLine,
  partApproveBlockers,
  partCanSendBack,
  partCanTakeDown,
  partCategoryWords,
  partCheckBody,
  partDecidedWords,
  partDecisionsOpen,
  partFitments,
  partPausedWords,
  partStatusView,
  partTrustPoints,
  partTrustWords,
  ratingWords,
  reportArgs,
  reportCanTakeDown,
  reportHandledWords,
  reportNoteRequired,
  reviewCanRemove,
} from "../review-cases.js";

/**
 * Phase 7 O2c2: the parts case, reports and reviews. Each rule is v1's,
 * moved into `review-cases.ts`; these pin it, the arguments the pages
 * send, Approve asking first, the reviews page's removal failure showing,
 * and the props-only report and review items. The sheets portal into
 * `document.body` (no DOM here), so their rule is the pure `canConfirm`.
 */

// eslint-disable-next-line no-control-regex -- the test bans control bytes on purpose
const BANNED = /[\u2013\u2014\u2026\u00b7\u2212\u0000-\u0008\u000b\u000c\u000e-\u001f]/;
const html = (el: ReactElement) =>
  renderToStaticMarkup(createElement(MemoryRouter, null, el) as ReactElement);
const text = (markup: string) =>
  markup
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
const tagsWith = (markup: string, attrs: Record<string, string>) =>
  (markup.match(/<[a-z0-9]+\b[^>]*>/g) ?? []).filter((tag) =>
    Object.entries(attrs).every(([k, v]) => tag.includes(`${k}="${v}"`)),
  );
/** The button whose visible words are `words`. */
const button = (markup: string, words: string) =>
  (markup.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? []).filter((b) => text(b) === words);
const isDisabled = (tag: string) => /^<button [^>]*\sdisabled=""/.test(tag);

type Checklist = PartsCase["checklist"];
const checklist = (over: Partial<Checklist> = {}): Checklist => ({
  items: [],
  checked: 4,
  total: 4,
  flagged: 0,
  outstanding: 0,
  complete: true,
  suggested_note: { changes: "", reject: "" },
  ...over,
});
type Merchant = PartsCase["merchant"];
const merchant = (over: Partial<Merchant> = {}): Merchant => ({
  id: "mer_1",
  name: "Gikomba Spares",
  approved: true,
  parts_approved_products: 7,
  parts_taken_down: 0,
  parts_paused: null,
  ...over,
});
const photo = {
  id: "pph_1",
  original_name: "pads.jpg",
  content_type: "image/jpeg",
  created_at: "2026-12-01T08:00:00Z",
};

describe("parts case rules", () => {
  it("opens decisions only in review, and take down until taken down (v1 and the API)", () => {
    expect(partDecisionsOpen("pending")).toBe(true);
    expect(partDecisionsOpen("review")).toBe(true);
    for (const s of ["action", "rejected", "live", "paused", "removed"] as const)
      expect(partDecisionsOpen(s)).toBe(false);
    for (const s of ["pending", "review", "action", "rejected", "live", "paused"] as const)
      expect(partCanTakeDown(s)).toBe(true);
    expect(partCanTakeDown("removed")).toBe(false);
  });

  it("lists v1's approve blockers in v1's order", () => {
    expect(
      partApproveBlockers({ checklist: checklist(), merchant: merchant(), photos: [photo] }),
    ).toEqual([]);
    expect(
      partApproveBlockers({
        checklist: checklist({ complete: false, outstanding: 1, flagged: 2 }),
        merchant: merchant({
          approved: false,
          parts_paused: { at: "2026-12-01T08:00:00Z", note: null, by: null },
        }),
        photos: [],
      }),
    ).toEqual([
      "1 check to answer",
      "2 flagged",
      "account not approved",
      "seller's parts are paused",
      "no photo",
    ]);
    expect(
      partApproveBlockers({
        checklist: checklist({ complete: false, outstanding: 3 }),
        merchant: merchant(),
        photos: [photo],
      }),
    ).toEqual(["3 checks to answer"]);
  });

  it("sends back only with every check answered", () => {
    expect(partCanSendBack({ checklist: checklist() })).toBe(true);
    expect(partCanSendBack({ checklist: checklist({ complete: false }) })).toBe(false);
  });

  it("sends a checklist answer exactly as v1 did", () => {
    expect(partCheckBody("photos_match", "pass")).toEqual({
      item_id: "photos_match",
      result: "pass",
      note: null,
    });
    expect(partCheckBody("photos_match", "flag", "Blurry")).toEqual({
      item_id: "photos_match",
      result: "flag",
      note: "Blurry",
    });
  });

  it("says Paused by CRAL only from the API's ops_paused, never the paid tone", () => {
    expect(partStatusView({ status: "paused", ops_paused: true }).label).toBe("Paused by CRAL");
    expect(partStatusView({ status: "paused", ops_paused: false }).label).toBe("Paused");
    for (const s of Object.keys(PRODUCT_STATUS_VIEW) as Array<keyof typeof PRODUCT_STATUS_VIEW>) {
      expect(partStatusView({ status: s, ops_paused: false }).tone).not.toBe("boosted");
      const out = html(
        createElement(StatusChip, {
          view: partStatusView({ status: s, ops_paused: s === "paused" }),
        }),
      );
      expect(out).not.toContain("boosted");
    }
  });

  it("words the category, fitments, pause and the seller's count", () => {
    expect(partCategoryWords({ id: "c", name: "Brake pads", parent_name: "Brakes" })).toBe(
      "Brakes / Brake pads",
    );
    expect(partCategoryWords(null)).toBe("No category");
    expect(partFitments({ universal_fit: true, fitments: [] })).toEqual(["Any car (universal)"]);
    expect(
      partFitments({
        universal_fit: false,
        fitments: [
          {
            id: "f",
            make: "Toyota",
            model: "Probox",
            year_from: 2008,
            year_to: 2014,
            engine: "1NZ",
          },
        ],
      }),
    ).toEqual(["Toyota Probox 2008-2014 (1NZ)"]);
    expect(partFitments({ universal_fit: false, fitments: [] })).toEqual([]);
    expect(partPausedWords({ at: "x", note: "Fakes", by: "Jane" })).toBe(
      "This seller's parts are paused by Jane: Fakes",
    );
    expect(partPausedWords({ at: "x", note: null, by: null })).toBe(
      "This seller's parts are paused.",
    );
    expect(partTrustWords(7)).toBe("7 of 20 approved so far");
    expect(partTrustWords(20)).toBe("Past the first 20");
    expect(partTrustWords(31)).toBe("Past the first 20");
  });

  it("keeps the approve sheet's count neutral: the case can't say if this is a first approval", () => {
    expect(partTrustPoints("Gikomba Spares", 7)).toEqual([
      "Gikomba Spares: 7 of 20 approved so far. Only a product's first approval counts toward 20.",
    ]);
    const points = partTrustPoints("Gikomba Spares", 7).join(" ");
    expect(points).not.toMatch(/makes it|already counted/i);
  });

  it("at 19 says what the 20th approval changes, and only then", () => {
    const at19 = partTrustPoints("Gikomba Spares", PARTS_TRUST_THRESHOLD - 1);
    expect(at19).toHaveLength(2);
    expect(at19[1]).toBe(
      "If this is its first approval, it makes 20. At 20, this seller's new products go live without review.",
    );
    expect(partTrustPoints("Gikomba Spares", 18)).toHaveLength(1);
    expect(partTrustPoints("Gikomba Spares", 20)).toEqual([
      "Gikomba Spares: Past the first 20. Only a product's first approval counts toward 20.",
    ]);
  });

  it("matches the API's rule that 20 approvals list new products at once", () => {
    expect(partsProductsService).toMatch(/parts_approved_products >= PARTS_TRUST_THRESHOLD/);
  });

  it("counts toward the API's own trust threshold", () => {
    const api = Number(/const PARTS_TRUST_THRESHOLD = (\d+);/.exec(partsSchemas)?.[1]);
    expect(PARTS_TRUST_THRESHOLD).toBe(api);
  });

  it("says where a decided product stands", () => {
    expect(partDecidedWords("live", "Brake pads", "Gikomba Spares")).toBe("Brake pads is on sale.");
    expect(partDecidedWords("action", "Brake pads", "Gikomba Spares")).toBe(
      "Changes sent - waiting on Gikomba Spares.",
    );
    expect(partDecidedWords("removed", "Brake pads", "Gikomba Spares")).toBe(
      "Brake pads was taken down.",
    );
    expect(partDecidedWords("pending", "Brake pads", "Gikomba Spares")).toBeNull();
  });
});

describe("confirm before approve (owner's call, O2 plan)", () => {
  it("parts: one approve call, inside the confirm sheet", () => {
    expect(casePage.match(/decideMut\.mutate\(\{ action: "approve" \}\)/g) ?? []).toHaveLength(1);
    expect(casePage).toMatch(/<ApproveModal\b/);
  });
});

describe("same calls as v1", () => {
  /** The source with no whitespace and no trailing commas, so wrapping doesn't matter. */
  const flat = (src: string) => src.replace(/\s+/g, "").replace(/,\]/g, "]");
  /** A call to `name`, not its exact text. */
  const calls = (src: string, name: string) => flat(src).includes(`${name}(`);
  /** A query key with these parts, in order, however it is wrapped. */
  const key = (src: string, parts: string[]) => flat(src).includes(`[${parts.join(",")}]`);

  it("the case, reports and reviews keep v1's API functions and query keys", () => {
    for (const fn of [
      "fetchPartsCase",
      "setPartsCheck",
      "assignPartsCase",
      "decidePartsCase",
      "takeDownProduct",
      "pauseSellerParts",
      "resumeSellerParts",
      "partsPhotoObjectUrl",
    ]) {
      expect(calls(casePage, fn)).toBe(true);
    }
    expect(key(casePage, ['"admin"', '"parts"', "productId"])).toBe(true);
    expect(key(casePage, ['"admin"', '"parts"', '"list"'])).toBe(true);
    expect(calls(reportsPage, "fetchPartsReports")).toBe(true);
    expect(calls(reportsPage, "resolvePartsReport")).toBe(true);
    expect(key(reportsPage, ['"admin"', '"parts"', '"reports"', "filter"])).toBe(true);
    // Reviews call the endpoints directly, as v1 did: the list with its
    // status and limit, the removal with a `note` body.
    expect(reviewsPage).toMatch(/\/admin\/parts\/reviews\?status=\$\{status\}&limit=100/);
    expect(reviewsPage).toMatch(/\/admin\/parts\/reviews\/\$\{[^}]+\}\/remove`,\s*\{\s*note:/);
    expect(key(reviewsPage, ['"admin"', '"parts"', '"reviews"', "status"])).toBe(true);
  });

  it("resolves a report with the note only when there are words (v1)", () => {
    expect(reportArgs("dismiss", "  ")).toEqual({ action: "dismiss" });
    expect(reportArgs("take_down", " Counterfeit ")).toEqual({
      action: "take_down",
      note: "Counterfeit",
    });
    expect(reportNoteRequired("take_down")).toBe(true);
    expect(reportNoteRequired("dismiss")).toBe(false);
    expect(reportCanTakeDown("live")).toBe(true);
    expect(reportCanTakeDown("removed")).toBe(false);
  });
});

describe("a failed review removal shows (v1 said nothing)", () => {
  it("the reviews page handles the error into its one alert", () => {
    expect(reviewsPage).toContain("onError");
    expect(reviewsPage).toContain("failureOutcome");
    expect(reviewsPage.match(/role="alert"/g) ?? []).toHaveLength(1);
  });

  it("shows the API's words for an explained 409, the fallback for a 5xx, and re-reads", () => {
    const fallback = "That didn't go through. Try again.";
    const gone = failureOutcome(
      new ApiClientError(
        409,
        "review_not_visible",
        "That review is already removed, or doesn't exist.",
      ),
      fallback,
    );
    expect(gone).toEqual({
      words: "That review is already removed, or doesn't exist.",
      reRead: true,
    });
    expect(failureOutcome(new ApiClientError(502, "bad_gateway", "upstream"), fallback).words).toBe(
      fallback,
    );
  });

  it("needs a reason of three characters (v1 and the API)", () => {
    expect(reviewCanRemove("ab ")).toBe(false);
    expect(reviewCanRemove("Abuse")).toBe(true);
  });
});

describe("one alert per page", () => {
  it("the case uses the dock's alert, reports one region", () => {
    expect(casePage).toMatch(/<ActionDock\b/);
    expect(casePage).not.toMatch(/role="alert"/);
    expect(reportsPage.match(/role="alert"/g) ?? []).toHaveLength(1);
    expect(partsItemsSrc).not.toContain('role="alert"');
  });
});

const report = (over: Partial<PartsReport> = {}): PartsReport => ({
  id: "prr_1",
  reason: "counterfeit",
  details: "Box looks fake.",
  status: "open",
  reporter_name: "Wanjiku",
  handled_by_name: null,
  handled_at: null,
  handled_note: null,
  created_at: "2026-12-05T08:00:00Z",
  product: {
    id: "ppr_1",
    title: "Brake pads",
    status: "live",
    merchant_id: "mer_1",
    merchant_name: "Gikomba Spares",
  },
  ...over,
});

describe("ReportItem", () => {
  type Props = Parameters<typeof ReportItem>[0];
  const item = (over: Partial<Props> = {}) =>
    html(
      createElement(
        "ul",
        null,
        createElement(ReportItem, {
          r: report(),
          acting: null,
          off: false,
          pending: false,
          online: true,
          onOpen: () => {},
          onCancel: () => {},
          onSend: () => {},
          ...over,
        }),
      ),
    );

  it("links the product, says the reason, and names each action in full", () => {
    const out = item();
    expect(tagsWith(out, { href: "/parts/ppr_1" })).toHaveLength(1);
    expect(text(out)).toContain("Looks counterfeit");
    expect(text(out)).toContain("Gikomba Spares, reported 5 Dec by Wanjiku");
    expect(tagsWith(out, { "aria-label": "Dismiss the report on Brake pads" })).toHaveLength(1);
    expect(tagsWith(out, { "aria-label": "Take down Brake pads" })).toHaveLength(1);
  });

  it("offers no take down once the product is taken down", () => {
    const out = item({ r: report({ product: { ...report().product, status: "removed" } }) });
    expect(button(out, "Take down")).toHaveLength(0);
    expect(button(out, "Dismiss")).toHaveLength(1);
  });

  it("turns both actions off while locked", () => {
    const out = item({ off: true });
    for (const b of [...button(out, "Dismiss"), ...button(out, "Take down")])
      expect(isDisabled(b)).toBe(true);
  });

  it("needs a note to take down, not to dismiss", () => {
    const down = item({ acting: "take_down" });
    expect(text(down)).toContain("What the seller reads (required)");
    expect(isDisabled(button(down, "Take down product")[0]!)).toBe(true);
    const dismiss = item({ acting: "dismiss" });
    expect(text(dismiss)).toContain("Internal note (optional)");
    expect(isDisabled(button(dismiss, "Dismiss report")[0]!)).toBe(false);
    expect(
      isDisabled(button(item({ acting: "dismiss", online: false }), "Dismiss report")[0]!),
    ).toBe(true);
  });

  it("says how a handled report ended, with no actions", () => {
    const r = report({ status: "dismissed", handled_by_name: "Jane", handled_note: "Duplicate" });
    expect(reportHandledWords(r)).toBe("Dismissed by Jane: Duplicate");
    expect(reportHandledWords(report({ status: "actioned" }))).toBe("Acted on");
    const out = item({ r });
    expect(text(out)).toContain("Dismissed by Jane: Duplicate");
    expect(button(out, "Dismiss")).toHaveLength(0);
  });
});

const review = (over: Partial<AdminPartsReview> = {}): AdminPartsReview => ({
  id: "prv_1",
  rating: 2,
  body: "Rude seller.",
  status: "visible",
  removed_note: null,
  product: { id: "ppr_1", title: "Brake pads" },
  created_at: "2026-12-05T08:00:00Z",
  ...over,
});

describe("ReviewItem", () => {
  type Props = Parameters<typeof ReviewItem>[0];
  const item = (over: Partial<Props> = {}) =>
    html(
      createElement(
        "ul",
        null,
        createElement(ReviewItem, {
          r: review(),
          removing: false,
          off: false,
          pending: false,
          online: true,
          onOpen: () => {},
          onCancel: () => {},
          onSend: () => {},
          ...over,
        }),
      ),
    );

  it("shows the rating in words and names Remove in full", () => {
    expect(ratingWords(2)).toBe("2 of 5");
    const out = item();
    expect(text(out)).toContain("2 of 5");
    expect(
      tagsWith(out, { "aria-label": "Remove as abuse: the review on Brake pads" }),
    ).toHaveLength(1);
    expect(isDisabled(button(item({ off: true }), "Remove as abuse")[0]!)).toBe(true);
  });

  it("opens a labelled reason whose Remove waits for three characters", () => {
    const out = item({ removing: true });
    expect(text(out)).toContain("Why it's removed (at least 3 characters)");
    expect(isDisabled(button(out, "Remove review")[0]!)).toBe(true);
  });

  it("offers no removal on a removed review, and shows why it went", () => {
    const out = item({ r: review({ status: "removed", removed_note: "Abuse" }) });
    expect(button(out, "Remove as abuse")).toHaveLength(0);
    expect(text(out)).toContain("Removed: Abuse");
  });
});

describe("list lines", () => {
  it("never prints a total as if every row were on screen", () => {
    const noun = { one: "report", many: "reports" };
    expect(firstPageLine({ shown: 3, total: 3, hasMore: false, noun, order: "oldest first" })).toBe(
      "3 reports, oldest first",
    );
    expect(
      firstPageLine({ shown: 100, total: 130, hasMore: true, noun, order: "oldest first" }),
    ).toBe("Showing 100 of 130 reports, oldest first");
    expect(
      firstPageLine({ shown: 100, total: null, hasMore: true, noun, order: "newest first" }),
    ).toBe("Showing the first 100 reports, newest first");
    expect(firstPageLine({ shown: 1, total: 1, hasMore: false, noun, order: "oldest first" })).toBe(
      "1 report, oldest first",
    );
  });

  it("note sheets need words before they send", () => {
    expect(canConfirm({ pending: false, online: true, note: " ", noteRequired: true })).toBe(false);
    expect(canConfirm({ pending: false, online: true, note: "Fakes", noteRequired: true })).toBe(
      true,
    );
  });
});

describe("copy", () => {
  it("uses no long dash, ellipsis, middle dot, minus sign or control byte in the O2c2 files", () => {
    for (const src of [
      casePage,
      reportsPage,
      reviewsPage,
      partsItemsSrc,
      modalsSrc,
      reviewCasesSrc,
    ]) {
      expect(src).not.toMatch(BANNED);
    }
  });

  it("shows the commission only as shillings, never a percentage", () => {
    // The commission line itself: its label, then its value, both in shillings.
    const line = /Commission \(Ops only\)<\/dt>\s*<dd>([^<]*)<\/dd>/.exec(casePage)?.[1] ?? "";
    expect(line).toMatch(/formatKes\(p\.commission\.amount\)/);
    expect(line).not.toMatch(/%|rate|percent/i);
  });
});
