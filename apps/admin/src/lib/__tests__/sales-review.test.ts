import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { formatKes } from "@cral/ui/v2";
import saleViewingsService from "../../../../api/src/modules/sale-viewings/service.ts?raw";
import casePage from "../../pages/sales/Case.tsx?raw";
import reportsPage from "../../pages/sales/Reports.tsx?raw";
import viewingsPage from "../../pages/sales/Viewings.tsx?raw";
import salesItemsSrc from "../../components/console/review/SalesItems.tsx?raw";
import salesApiSrc from "../sales-api.ts?raw";
import reviewCasesSrc from "../review-cases.ts?raw";
import type { AdminSaleViewing, SaleCase, SaleReport } from "../sales-api.js";
import { SALE_STATUS_VIEW } from "../queue-view.js";
import { PHOTO_MINIMUM } from "../review-view.js";
import { SaleReportItem, ViewingItem } from "../../components/console/review/SalesItems.js";
import {
  VIEWING_STATUS_VIEW,
  enumWords,
  reportArgs,
  saleApproveBlockers,
  saleApprovePoints,
  saleAskingWords,
  saleCanSendBack,
  saleCheckBody,
  saleDecidedWords,
  saleDecisionsOpen,
  saleFinancedWords,
  saleReportCanAct,
  saleReportNoteRequired,
  saleStatusView,
  saleTitle,
  viewingAskedWords,
  viewingCountsLine,
  viewingOutcome,
  waitedWords,
} from "../review-cases.js";

/**
 * Phase 7 O2d: the car sales case, reports and viewings. Each rule is v1's,
 * moved into `review-cases.ts`; these pin it, the calls the pages send,
 * Approve asking first, money shown only from the API's own figures, and
 * the props-only report and viewing items. The sheets portal into
 * `document.body` (no DOM here), so the sheet rule is the pure `canConfirm`
 * (pinned in review-view.test.ts).
 */

// eslint-disable-next-line no-control-regex -- the test bans control bytes on purpose
const BANNED = /[\u2013\u2014\u2026\u00b7\u2212\u0000-\u0008\u000b\u000c\u000e-\u001f]/;
const html = (el: ReactElement) => renderToStaticMarkup(createElement(MemoryRouter, null, el) as ReactElement);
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
/** The buttons whose visible words are `words`. */
const button = (markup: string, words: string) =>
  (markup.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? []).filter((b) => text(b) === words);
const isDisabled = (tag: string) => /^<button [^>]*\sdisabled=""/.test(tag);

type Checklist = SaleCase["checklist"];
const checklist = (over: Partial<Checklist> = {}): Checklist => ({
  items: [],
  checked: 5,
  total: 5,
  flagged: 0,
  outstanding: 0,
  complete: true,
  suggested_note: { changes: "", reject: "" },
  ...over,
});
const file = (id: string, kind: "photo" | "logbook" = "photo") => ({
  id,
  kind,
  original_name: `${id}.jpg`,
  content_type: "image/jpeg",
  created_at: "2026-12-01T08:00:00Z",
});
const photos = (n: number) => Array.from({ length: n }, (_, i) => file(`slf_${i}`));
const merchant = (over: Partial<SaleCase["merchant"]> = {}): SaleCase["merchant"] => ({
  id: "mer_1",
  name: "Wanjiru Motors",
  owner_type: "company",
  approved: true,
  ...over,
});

describe("sale case rules", () => {
  it("opens decisions only in review (v1 and the API's DECIDABLE)", () => {
    expect(saleDecisionsOpen("pending")).toBe(true);
    expect(saleDecisionsOpen("review")).toBe(true);
    for (const s of ["action", "rejected", "live", "paused", "held", "sold", "withdrawn"] as const)
      expect(saleDecisionsOpen(s)).toBe(false);
  });

  it("lists v1's approve blockers in v1's order", () => {
    expect(
      saleApproveBlockers({ checklist: checklist(), merchant: merchant(), photos: photos(4), logbook: file("lb", "logbook") }),
    ).toEqual([]);
    expect(
      saleApproveBlockers({
        checklist: checklist({ complete: false, outstanding: 1, flagged: 2 }),
        merchant: merchant({ approved: false }),
        photos: photos(3),
        logbook: null,
      }),
    ).toEqual(["1 check to answer", "2 flagged", "account not approved", "fewer than 4 photos", "no logbook"]);
    expect(
      saleApproveBlockers({
        checklist: checklist({ complete: false, outstanding: 3 }),
        merchant: merchant(),
        photos: photos(PHOTO_MINIMUM.sale),
        logbook: file("lb", "logbook"),
      }),
    ).toEqual(["3 checks to answer"]);
  });

  it("sends back only with every check answered", () => {
    expect(saleCanSendBack({ checklist: checklist() })).toBe(true);
    expect(saleCanSendBack({ checklist: checklist({ complete: false }) })).toBe(false);
  });

  it("sends a checklist answer exactly as v1 did", () => {
    expect(saleCheckBody("plate_match", "pass")).toEqual({ item_id: "plate_match", result: "pass", note: null });
    expect(saleCheckBody("plate_match", "flag", "Different plate")).toEqual({
      item_id: "plate_match",
      result: "flag",
      note: "Different plate",
    });
  });

  it("words the title, the API's enums and the lender answer as v1 did", () => {
    expect(saleTitle({ year: 2019, make: "Toyota", model: "Fielder" })).toBe("2019 Toyota Fielder");
    expect(enumWords("foreign_used")).toBe("Foreign used");
    expect(enumWords("automatic")).toBe("Automatic");
    expect(saleFinancedWords(true)).toBe("Yes, a lender is on the logbook");
    expect(saleFinancedWords(false)).toBe("No");
  });

  it("says where a listing stands once out of review", () => {
    expect(saleDecidedWords("live", "2019 Toyota Fielder", "Wanjiru Motors")).toBe("2019 Toyota Fielder is live.");
    expect(saleDecidedWords("action", "2019 Toyota Fielder", "Wanjiru Motors")).toBe(
      "Changes sent - waiting on Wanjiru Motors.",
    );
    expect(saleDecidedWords("held", "2019 Toyota Fielder", "Wanjiru Motors")).toBe(
      "2019 Toyota Fielder is held while its sale is disputed.",
    );
    expect(saleDecidedWords("pending", "2019 Toyota Fielder", "Wanjiru Motors")).toBeNull();
  });

  it("never uses the paid boosted tone", () => {
    for (const s of Object.keys(SALE_STATUS_VIEW) as Array<keyof typeof SALE_STATUS_VIEW>)
      expect(saleStatusView(s).tone).not.toBe("boosted");
    for (const v of Object.values(VIEWING_STATUS_VIEW)) expect(v.tone).not.toBe("boosted");
  });
});

describe("money only from the API's own figures", () => {
  it("the asking price is the API's amount, formatted, never recomputed", () => {
    const l = { asking_price: { amount: 85_000_000, currency: "KES" as const }, negotiable: true };
    expect(saleAskingWords(l)).toBe(`${formatKes(85_000_000)} (negotiable)`);
    expect(saleAskingWords({ ...l, negotiable: false })).toBe(formatKes(85_000_000));
  });

  it("the approve sheet quotes that same figure and no fee or percentage", () => {
    const points = saleApprovePoints({
      asking_price: { amount: 85_000_000, currency: "KES" },
      negotiable: false,
      photos: photos(5),
      merchant: merchant(),
    });
    expect(points).toEqual([
      "Every check passed, the logbook and 5 photos are on file, and the account is approved.",
      `Buyers see it at ${formatKes(85_000_000)}.`,
      "Wanjiru Motors is told it's live.",
    ]);
    expect(points.join(" ")).not.toMatch(/%|fee|commission/i);
  });

  it("no O2d page or item computes or names a fee, commission or percentage", () => {
    for (const src of [casePage, reportsPage, viewingsPage, salesItemsSrc]) {
      expect(src).not.toMatch(/commission|percent|\bfee\b|COMMISSION_RATE/i);
      // Shillings come from the API's amount through formatKes (in review-cases), never divided here.
      expect(src).not.toMatch(/amount\s*\/\s*100/);
    }
  });
});

describe("confirm before approve (owner's call, O2 plan)", () => {
  /** The source with no whitespace, so wrapping doesn't matter. */
  const flat = (src: string) => src.replace(/\s+/g, "");
  const count = (src: string, needle: string) => flat(src).split(needle).length - 1;

  it("one approve call, inside the confirm sheet, which renders only while Approve is on offer", () => {
    expect(count(casePage, 'decideMut.mutate({action:"approve"})')).toBe(1);
    expect(flat(casePage)).toContain('modal==="approve"&&canApprove&&(<ApproveModal');
    // The dock's Approve only opens the sheet.
    expect(flat(casePage)).toContain('onClick={()=>setModal("approve")}');
  });
});

describe("same calls as v1", () => {
  /** The source with no whitespace and no trailing commas, so wrapping doesn't matter. */
  const flat = (src: string) => src.replace(/\s+/g, "").replace(/,\]/g, "]");
  const calls = (src: string, name: string) => flat(src).includes(`${name}(`);
  const key = (src: string, parts: string[]) => flat(src).includes(`[${parts.join(",")}]`);

  it("the case, reports and viewings keep v1's API functions and query keys", () => {
    for (const fn of ["fetchSaleCase", "setSaleCheck", "assignSale", "decideSale", "saleFileObjectUrl"])
      expect(calls(casePage, fn)).toBe(true);
    expect(key(casePage, ['"admin"', '"sales"', "listingId"])).toBe(true);
    expect(key(casePage, ['"admin"', '"sales"', '"list"'])).toBe(true);
    expect(flat(casePage)).toContain("decideSale(listingId!,v.action,v.note)");
    expect(calls(reportsPage, "fetchSaleReports")).toBe(true);
    expect(flat(reportsPage)).toContain("resolveSaleReport(v.id,v.action,v.note)");
    expect(key(reportsPage, ['"admin"', '"sales"', '"reports"', "filter"])).toBe(true);
    expect(key(reportsPage, ['"admin"', '"sales"'])).toBe(true);
    expect(calls(viewingsPage, "fetchSaleViewings")).toBe(true);
    expect(key(viewingsPage, ['"admin"', '"sales"', '"viewings"', "filter"])).toBe(true);
  });

  it("keeps the Idempotency-Key where v1 sent one", () => {
    const decide = /export function decideSale\([\s\S]*?\n\}/.exec(salesApiSrc)?.[0] ?? "";
    const resolve = /export function resolveSaleReport\([\s\S]*?\n\}/.exec(salesApiSrc)?.[0] ?? "";
    expect(decide).toContain("idem()");
    expect(resolve).toContain("idem()");
    expect(salesApiSrc).toContain('"Idempotency-Key": `adm-');
  });

  it("resolves a report with the note only when there are words (v1)", () => {
    expect(reportArgs("dismiss", "  ")).toEqual({ action: "dismiss" });
    expect(reportArgs("pause", " Wrong photos ")).toEqual({ action: "pause", note: "Wrong photos" });
    expect(saleReportNoteRequired("dismiss")).toBe(false);
    expect(saleReportNoteRequired("pause")).toBe(true);
    expect(saleReportNoteRequired("take_down")).toBe(true);
    expect(saleReportCanAct("live")).toBe(true);
    expect(saleReportCanAct("paused")).toBe(true);
    for (const s of ["pending", "review", "action", "rejected", "held", "sold", "withdrawn"] as const)
      expect(saleReportCanAct(s)).toBe(false);
  });
});

describe("one alert per page", () => {
  it("the case uses the dock's alert, reports one region, viewings (read only) none", () => {
    expect(casePage).toMatch(/<ActionDock\b/);
    expect(casePage).not.toMatch(/role="alert"/);
    expect(reportsPage.match(/role="alert"/g) ?? []).toHaveLength(1);
    expect(viewingsPage).not.toMatch(/role="alert"/);
    expect(salesItemsSrc).not.toContain('role="alert"');
  });
});

const report = (over: Partial<SaleReport> = {}): SaleReport => ({
  id: "slr_1",
  reason: "not_this_car",
  details: "Same photos as another car.",
  status: "open",
  reporter_name: "Otieno",
  handled_by_name: null,
  handled_at: null,
  handled_note: null,
  created_at: "2026-12-05T08:00:00Z",
  listing: { id: "sal_1", ref: "S-1001", title: "2019 Toyota Fielder", status: "live", merchant_name: "Wanjiru Motors" },
  ...over,
});

describe("SaleReportItem", () => {
  type Props = Parameters<typeof SaleReportItem>[0];
  const item = (over: Partial<Props> = {}) =>
    html(
      createElement(
        "ul",
        null,
        createElement(SaleReportItem, {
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

  it("links the listing, says the reason, and names each action in full", () => {
    const out = item();
    expect(tagsWith(out, { href: "/sales/sal_1" })).toHaveLength(1);
    expect(text(out)).toContain("Photos aren't this car");
    expect(text(out)).toContain("S-1001, Wanjiru Motors, reported 5 Dec by Otieno");
    expect(tagsWith(out, { "aria-label": "Dismiss the report on 2019 Toyota Fielder" })).toHaveLength(1);
    expect(tagsWith(out, { "aria-label": "Pause 2019 Toyota Fielder" })).toHaveLength(1);
    expect(tagsWith(out, { "aria-label": "Take down 2019 Toyota Fielder" })).toHaveLength(1);
  });

  it("offers pause and take down only on a live or paused listing", () => {
    const out = item({ r: report({ listing: { ...report().listing, status: "withdrawn" } }) });
    expect(button(out, "Pause listing")).toHaveLength(0);
    expect(button(out, "Take down")).toHaveLength(0);
    expect(button(out, "Dismiss")).toHaveLength(1);
  });

  it("turns every action off while locked", () => {
    const out = item({ off: true });
    const all = [...button(out, "Dismiss"), ...button(out, "Pause listing"), ...button(out, "Take down")];
    expect(all).toHaveLength(3);
    for (const b of all) expect(isDisabled(b)).toBe(true);
  });

  it("needs a note to pause or take down, not to dismiss", () => {
    const pause = item({ acting: "pause" });
    expect(text(pause)).toContain("What the merchant reads (required)");
    expect(isDisabled(button(pause, "Pause listing")[0]!)).toBe(true);
    const down = item({ acting: "take_down" });
    expect(isDisabled(button(down, "Take down listing")[0]!)).toBe(true);
    const dismiss = item({ acting: "dismiss" });
    expect(text(dismiss)).toContain("Internal note (optional)");
    expect(isDisabled(button(dismiss, "Dismiss report")[0]!)).toBe(false);
    expect(isDisabled(button(item({ acting: "dismiss", online: false }), "Dismiss report")[0]!)).toBe(true);
  });

  it("says how a handled report ended, with no actions", () => {
    const out = item({ r: report({ status: "actioned", handled_by_name: "Jane", handled_note: "Fixed photos" }) });
    expect(text(out)).toContain("Acted on by Jane: Fixed photos");
    expect(button(out, "Dismiss")).toHaveLength(0);
  });
});

const viewing = (over: Partial<AdminSaleViewing> = {}): AdminSaleViewing => ({
  id: "svw_1",
  status: "requested",
  listing: { id: "sal_1", ref: "S-1001", title: "2019 Toyota Fielder", county: "Nairobi" },
  preferred_day: "2026-12-12",
  preferred_slot: "morning",
  scheduled_at: null,
  place: null,
  decline_reason: null,
  cancelled_by: null,
  cancel_reason: null,
  created_at: "2026-12-10T06:00:00Z",
  responded_at: null,
  seller: { name: "Wanjiru Motors", phone: null },
  buyer: { name: "Otieno", phone: null },
  ...over,
});

describe("viewing requests", () => {
  const now = Date.parse("2026-12-11T09:00:00Z");

  it("words a wait as v1 did", () => {
    expect(waitedWords("2026-12-11T04:00:00Z", now)).toBe("5h");
    expect(waitedWords("2026-12-10T06:00:00Z", now)).toBe("1d 3h");
  });

  it("says where each request stands, in v1's words", () => {
    expect(viewingOutcome(viewing(), now)).toBe("Waiting 1d 3h for the seller");
    expect(viewingOutcome(viewing({ status: "confirmed", scheduled_at: "2026-12-12T07:30:00Z", place: "Sarit" }), now)).toBe(
      "Meeting 12 Dec, 10:30 at Sarit",
    );
    expect(viewingOutcome(viewing({ status: "declined", decline_reason: "Sold privately" }), now)).toBe(
      "Declined: Sold privately",
    );
    expect(viewingOutcome(viewing({ status: "cancelled", cancelled_by: "buyer", cancel_reason: "changed_mind" }), now)).toBe(
      "Cancelled by the buyer (changed mind)",
    );
    expect(
      viewingOutcome(viewing({ status: "cancelled", cancelled_by: "system", cancel_reason: "listing_sold" }), now),
    ).toBe("Closed automatically (listing sold)");
    expect(
      viewingOutcome(viewing({ status: "cancelled", cancelled_by: "system", cancel_reason: "listing_taken_down" }), now),
    ).toBe("Closed automatically (listing taken down)");
    expect(viewingOutcome(viewing({ status: "lapsed" }), now)).toBeNull();
  });

  it("shows names only, never a phone, and the API's own counts", () => {
    expect(viewingAskedWords(viewing())).toBe(
      "S-1001, seller Wanjiru Motors, buyer Otieno, asked 10 Dec, 09:00 for 12 Dec 2026, morning",
    );
    const out = html(createElement("ul", null, createElement(ViewingItem, { v: viewing(), now })));
    expect(tagsWith(out, { href: "/sales/sal_1" })).toHaveLength(1);
    expect(out).not.toContain("tel:");
    expect(out.match(/<button\b/g) ?? []).toHaveLength(0);
    expect(text(out)).toContain("Waiting");
    expect(viewingCountsLine({ requested: 6, waiting_over_24h: 2, confirmed: 4 })).toBe(
      "6 waiting, 2 over a day, 4 confirmed",
    );
  });

  it("the lede's 7 days is the API's lapse", () => {
    const api = Number(/export const LAPSE_DAYS = (\d+);/.exec(saleViewingsService)?.[1]);
    expect(api).toBe(7);
    expect(viewingsPage).toContain("closes after 7 days");
  });
});

describe("copy", () => {
  it("uses no long dash, ellipsis, middle dot, minus sign or control byte in the O2d files", () => {
    for (const src of [casePage, reportsPage, viewingsPage, salesItemsSrc, reviewCasesSrc]) {
      expect(src).not.toMatch(BANNED);
    }
  });

  it("never says the logbook matched: a person compares it by eye", () => {
    expect(casePage).not.toMatch(/logbook (matches|verified|checked)/i);
  });
});
