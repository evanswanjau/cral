import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import driverPage from "../../pages/drivers/Case.tsx?raw";
import outletPage from "../../pages/outlets/Case.tsx?raw";
import renterPage from "../../pages/RenterFile.tsx?raw";
import casePartsSrc from "../../components/console/review/CaseParts.tsx?raw";
import reviewCasesSrc from "../review-cases.ts?raw";
import { ApiClientError } from "../api.js";
import type { DriverCase, DriverCaseDocument } from "../drivers-api.js";
import type { OutletCase } from "../outlets-api.js";
import { DRIVER_STATUS_VIEW, OUTLET_STATUS_VIEW } from "../queue-view.js";
import { ActionDock, CaseLoadState, DocLineRow, StatusChip } from "../../components/console/review/CaseParts.js";
import {
  dayWords,
  decidedWords,
  docDecisionOff,
  docLineTone,
  docLineWords,
  driverApproveBlockers,
  driverDecisionsOpen,
  driverRateWords,
  licenceWords,
  nairobiToday,
  outletApproveBlockers,
  outletCanSendBack,
  outletCheckBody,
  outletDecisionsOpen,
  renterBadge,
  renterDocWords,
  visitBody,
  visitCanFlag,
  visitCanRecord,
  visitedLine,
} from "../review-cases.js";

/**
 * Phase 7 O2c: the driver, outlet and renter files' rules. Each is v1's
 * rule moved into `review-cases.ts`; these pin it, the payloads the pages
 * send, Approve asking first, and the one alert. The confirm sheets
 * portal into `document.body` (no DOM here), so their rule is the pure
 * `canConfirm` (`review-view.test.ts`).
 */

const BANNED = /[\u2013\u2014\u2026\u00b7\u2212]/;
const html = (el: ReactElement) => renderToStaticMarkup(createElement(MemoryRouter, null, el) as ReactElement);
const text = (markup: string) =>
  markup
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
/** Every opening tag that has all the given attributes, in any order. */
const tagsWith = (markup: string, attrs: Record<string, string>) =>
  (markup.match(/<[a-z0-9]+\b[^>]*>/g) ?? []).filter((tag) => Object.entries(attrs).every(([k, v]) => tag.includes(`${k}="${v}"`)));
/** The button whose visible words are `words`. */
const button = (markup: string, words: string) =>
  (markup.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? []).filter((b) => text(b) === words);

const doc = (over: Partial<DriverCaseDocument> = {}): DriverCaseDocument => ({
  kind: "driving_licence",
  label: "Driving licence",
  document_id: "doc_1",
  original_name: "licence.jpg",
  state: "pending",
  review_note: null,
  expires_at: null,
  from_account: false,
  ...over,
});

const driver = (over: Partial<DriverCase> = {}): Pick<DriverCase, "documents" | "merchant" | "licence_expired"> => ({
  documents: [doc({ state: "ok" }), doc({ kind: "national_id", state: "ok" }), doc({ kind: "kra_pin", state: "ok" })],
  merchant: { id: "mer_1", name: "Safari Wheels", owner_type: "company", approved: true },
  licence_expired: false,
  ...over,
});

const checklist = (over: Partial<OutletCase["checklist"]> = {}): OutletCase["checklist"] => ({
  items: [],
  checked: 6,
  total: 6,
  flagged: 0,
  outstanding: 0,
  complete: true,
  suggested_note: { changes: "", reject: "" },
  ...over,
});

const outlet = (over: Partial<OutletCase> = {}): Pick<OutletCase, "checklist" | "merchant" | "photos"> => ({
  checklist: checklist(),
  merchant: { id: "mer_1", name: "Safari Wheels", owner_type: "company", approved: true },
  photos: [
    { id: "op_1", original_name: "front.jpg", created_at: "2026-12-01T08:00:00Z" },
    { id: "op_2", original_name: "bay.jpg", created_at: "2026-12-01T08:00:00Z" },
  ],
  ...over,
});

describe("document lines", () => {
  it("says what v1 said, plus sent back and expiring in words", () => {
    expect(docLineWords(doc({ state: "missing" }))).toBe("Not uploaded");
    expect(docLineWords(doc({ state: "ok" }))).toBe("Accepted");
    expect(docLineWords(doc({ state: "pending" }))).toBe("Not yet reviewed");
    expect(docLineWords(doc({ state: "rejected", review_note: "Blurred, retake it." }))).toBe("Blurred, retake it.");
    expect(docLineWords(doc({ state: "rejected" }))).toBe("Sent back");
    expect(docLineWords(doc({ state: "expiring" }))).toBe("Expiring soon");
    expect(docLineWords(doc({ from_account: true, state: "ok" }))).toBe("The account's own document - accepted on the merchant file");
    expect(docLineWords(doc({ from_account: true, state: "pending" }))).toBe("The account's own document - decide it on the merchant file");
  });

  it("tones each state, never the paid tone", () => {
    expect(docLineTone("ok")).toBe("verified");
    expect(docLineTone("rejected")).toBe("rejected");
    expect(docLineTone("missing")).toBe("neutral");
    expect(docLineTone("pending")).toBe("pending");
    expect(docLineTone("expiring")).toBe("pending");
  });

  it("turns Accept and Reject off for a missing file and while locked", () => {
    expect(docDecisionOff({ locked: false, state: "pending" })).toBe(false);
    expect(docDecisionOff({ locked: false, state: "ok" })).toBe(false);
    expect(docDecisionOff({ locked: false, state: "missing" })).toBe(true);
    expect(docDecisionOff({ locked: true, state: "pending" })).toBe(true);
  });
});

describe("drivers", () => {
  it("offers Approve only with every document accepted, the account approved and a licence in date (v1)", () => {
    expect(driverApproveBlockers(driver())).toEqual([]);
    const d = driver({
      documents: [doc({ state: "ok" }), doc({ kind: "national_id" }), doc({ kind: "kra_pin", state: "missing" })],
      merchant: { id: "mer_1", name: "Safari Wheels", owner_type: "company", approved: false },
      licence_expired: true,
    });
    expect(driverApproveBlockers(d)).toEqual(["2 documents to accept", "the account approved", "a licence in date"]);
  });

  it("keeps decisions open until the driver is live (v1)", () => {
    expect(driverDecisionsOpen("pending")).toBe(true);
    expect(driverDecisionsOpen("action")).toBe(true);
    expect(driverDecisionsOpen("rejected")).toBe(true);
    expect(driverDecisionsOpen("live")).toBe(false);
  });

  it("names the rates in shillings without a middle dot", () => {
    const words = driverRateWords({ day: { amount: 350000, currency: "KES" }, hour: null, trip: { amount: 120000, currency: "KES" } });
    expect(words).toBe("KES 3,500 a day, KES 1,200 a trip");
    expect(words).not.toMatch(BANNED);
    expect(driverRateWords({ day: null, hour: null, trip: null })).toBe("No rate set");
    expect(licenceWords("2026-01-31", true)).toBe("2026-01-31, expired");
    expect(licenceWords("2028-01-31", false)).toBe("2028-01-31");
  });
});

describe("outlets", () => {
  it("lists v1's approve blockers in v1's order, with the API's photo minimum", () => {
    expect(outletApproveBlockers(outlet())).toEqual([]);
    const o = outlet({
      checklist: checklist({ complete: false, outstanding: 1, flagged: 2 }),
      merchant: { id: "mer_1", name: "Safari Wheels", owner_type: "company", approved: false },
      photos: [],
    });
    expect(outletApproveBlockers(o)).toEqual(["1 check to answer", "2 flagged", "account not approved", "fewer than 2 photos"]);
  });

  it("opens decisions only in review, and sending back only with every check answered", () => {
    expect(outletDecisionsOpen("pending")).toBe(true);
    expect(outletDecisionsOpen("review")).toBe(true);
    expect(outletDecisionsOpen("action")).toBe(false);
    expect(outletDecisionsOpen("live")).toBe(false);
    expect(outletCanSendBack(outlet())).toBe(true);
    expect(outletCanSendBack(outlet({ checklist: checklist({ complete: false }) }))).toBe(false);
  });

  it("sends the visit record exactly as v1 did", () => {
    expect(visitBody.pass("visit_done", "2026-12-09", "  Jane Wanjiru ", "  ")).toEqual({
      item_id: "visit_done",
      result: "pass",
      visited_on: "2026-12-09",
      visited_by: "Jane Wanjiru",
      note: null,
    });
    expect(visitBody.pass("visit_done", "2026-12-09", "Jane", " Gate locked at 4pm ")).toMatchObject({ note: "Gate locked at 4pm" });
    // A flag carries only its note: the server clears any recorded visit.
    expect(visitBody.flag("visit_done", " Nobody there ")).toEqual({ item_id: "visit_done", result: "flag", note: "Nobody there" });
    expect(visitBody.undo("visit_done")).toEqual({ item_id: "visit_done", result: "pending" });
    expect(outletCheckBody("sign", "pass")).toEqual({ item_id: "sign", result: "pass", note: null });
    expect(outletCheckBody("sign", "flag", "No sign")).toEqual({ item_id: "sign", result: "flag", note: "No sign" });
  });

  it("needs a date and who went to record, a note to flag", () => {
    expect(visitCanRecord({ on: "2026-12-09", by: "Jane" })).toBe(true);
    expect(visitCanRecord({ on: "", by: "Jane" })).toBe(false);
    expect(visitCanRecord({ on: "2026-12-09", by: "  " })).toBe(false);
    expect(visitCanFlag("  ")).toBe(false);
    expect(visitCanFlag("Closed")).toBe(true);
  });

  it("dates the visit on Nairobi's day", () => {
    // 22:30 UTC on 9 Dec is 01:30 on 10 Dec in Nairobi.
    expect(nairobiToday(Date.UTC(2026, 11, 9, 22, 30))).toBe("2026-12-10");
    expect(nairobiToday(Date.UTC(2026, 11, 9, 20, 59))).toBe("2026-12-09");
    expect(dayWords("2026-12-05")).toBe("5 Dec 2026");
    expect(visitedLine({ visited_on: "2026-12-05", visited_by: "Jane", recorded_by_name: null })).toBe("Visited 5 Dec 2026 by Jane");
  });
});

describe("renters", () => {
  it("badges only from the API's verified flag", () => {
    expect(renterBadge(true)).toEqual({ tone: "verified", label: "Verified" });
    expect(renterBadge(false)).toEqual({ tone: "pending", label: "Not verified" });
  });

  it("adds the licence expiry to the line", () => {
    expect(renterDocWords({ state: "ok", review_note: null, expires_at: "2029-03-01" })).toBe("Accepted. Expires 1 Mar 2029");
    expect(renterDocWords({ state: "missing", review_note: null, expires_at: null })).toBe("Not uploaded");
  });
});

describe("decided words", () => {
  it("says where a decided case stands", () => {
    expect(decidedWords("live", "Mwangi Motors", "Safari Wheels")).toBe("Mwangi Motors is approved.");
    expect(decidedWords("action", "Mwangi Motors", "Safari Wheels")).toBe("Changes sent - waiting on Safari Wheels.");
    expect(decidedWords("rejected", "Mwangi Motors", "Safari Wheels")).toBe("Mwangi Motors was rejected.");
    expect(decidedWords("pending", "Mwangi Motors", "Safari Wheels")).toBeNull();
  });
});

describe("confirm before approve (owner's call, O2 plan)", () => {
  const approveCalls = (src: string) => src.match(/decideMut\.mutate\(\{ action: "approve" \}\)/g) ?? [];

  it.each([
    ["drivers", driverPage],
    ["outlets", outletPage],
  ])("%s: one approve call, and the page has its confirm sheet", (_name, src) => {
    expect(approveCalls(src)).toHaveLength(1);
    expect(src).toContain("<ApproveModal");
  });
});

describe("same calls as v1", () => {
  it("drivers, outlets and renters keep v1's API functions and query keys", () => {
    for (const fn of ["fetchDriverCase(driverId!)", "decideDriverDocument(driverId!, v.kind, v.decision, v.note)", "decideDriver(driverId!, v.action, v.note)", "driverPhotoObjectUrl(driverId!)"]) {
      expect(driverPage).toContain(fn);
    }
    expect(driverPage).toContain('["admin", "drivers", driverId]');
    for (const fn of ["fetchOutletCase(outletId!)", "setOutletCheck(outletId!, v)", "assignOutlet(outletId!)", "decideOutlet(outletId!, v.action, v.note)"]) {
      expect(outletPage).toContain(fn);
    }
    expect(outletPage).toContain('["admin", "outlets", outletId]');
    for (const fn of ["fetchRenterFile(userId!)", "decideRenterDocument(userId!, v.kind, v.decision, v.note)", "renterDocObjectUrl(userId!, d.document_id)"]) {
      expect(renterPage).toContain(fn);
    }
    expect(renterPage).toContain('["admin", "renters", userId]');
  });
});

describe("ActionDock", () => {
  it("always draws exactly one alert region, empty until something fails", () => {
    const quiet = html(createElement(ActionDock, { alert: null, status: "2 of 3 documents accepted" }));
    expect(tagsWith(quiet, { role: "alert" })).toHaveLength(1);
    expect(quiet).not.toContain("<p><svg");
    const loud = html(createElement(ActionDock, { alert: "This driver's licence has expired.", status: "x" }));
    expect(tagsWith(loud, { role: "alert" })).toHaveLength(1);
    expect(text(loud)).toContain("This driver's licence has expired.");
    expect(tagsWith(loud, { "aria-label": "Decision" })).toHaveLength(1);
  });
});

describe("DocLineRow", () => {
  type RowProps = Parameters<typeof DocLineRow>[0];
  type Decide = NonNullable<RowProps["decide"]>;
  const decide: Decide = {
    state: "pending",
    off: false,
    pending: null,
    online: true,
    rejecting: false,
    reader: "merchant",
    onAccept: () => {},
    onRejectOpen: () => {},
    onRejectCancel: () => {},
    onRejectSend: () => {},
  };
  const row = (over: Partial<RowProps> = {}, decideOver: Partial<Decide> = {}) =>
    html(
      createElement(
        "ul",
        null,
        createElement(DocLineRow, {
          label: "Driving licence",
          words: "Not yet reviewed",
          tone: "pending",
          hasFile: true,
          onOpenScan: () => Promise.resolve(),
          decide: { ...decide, ...decideOver },
          ...over,
        }),
      ),
    );

  it("names each control in full and has a heading", () => {
    const out = row();
    expect(out).toMatch(/<h3[^>]*>Driving licence<\/h3>/);
    expect(tagsWith(out, { "aria-label": "Open scan: Driving licence" })).toHaveLength(1);
    expect(tagsWith(out, { "aria-label": "Accept: Driving licence", "aria-pressed": "false" })).toHaveLength(1);
    expect(tagsWith(out, { "aria-label": "Reject: Driving licence", "aria-expanded": "false" })).toHaveLength(1);
    // Reject says whether its note is open; it isn't a toggle of state.
    expect(tagsWith(out, { "aria-label": "Reject: Driving licence" })[0]).not.toContain("aria-pressed");
    for (const name of ["Open scan", "Accept", "Reject"]) {
      expect(tagsWith(out, { "aria-label": `${name}: Driving licence` })[0]).not.toMatch(/\sdisabled=""/);
    }
    expect(text(out)).not.toMatch(BANNED);
  });

  it("keeps Open scan on while the decisions are off", () => {
    const out = row({}, { off: true });
    expect(tagsWith(out, { "aria-label": "Open scan: Driving licence" })[0]).not.toMatch(/\sdisabled=""/);
    expect(tagsWith(out, { "aria-label": "Accept: Driving licence" })[0]).toMatch(/\sdisabled=""/);
    expect(tagsWith(out, { "aria-label": "Reject: Driving licence" })[0]).toMatch(/\sdisabled=""/);
  });

  it("turns Open scan off with no file, and presses Accept for an accepted document", () => {
    const out = row({ hasFile: false }, { state: "ok" });
    expect(tagsWith(out, { "aria-label": "Open scan: Driving licence" })[0]).toMatch(/\sdisabled=""/);
    expect(tagsWith(out, { "aria-label": "Accept: Driving licence", "aria-pressed": "true" })).toHaveLength(1);
  });

  it("opens a labelled note whose send waits for words", () => {
    const out = row({}, { rejecting: true });
    expect(text(out)).toContain("What the merchant reads, quoted as written");
    const send = button(out, "Send rejection");
    expect(send).toHaveLength(1);
    expect(send[0]).toMatch(/^<button [^>]*\sdisabled=""/);
    expect(tagsWith(out, { "aria-expanded": "true" })).toHaveLength(1);
  });

  it("offers no decision on the account's own document", () => {
    const out = html(
      createElement(
        "ul",
        null,
        createElement(DocLineRow, { label: "National ID", words: "x", tone: "verified", hasFile: true, onOpenScan: () => Promise.resolve() }),
      ),
    );
    expect(button(out, "Accept")).toHaveLength(0);
    expect(button(out, "Reject")).toHaveLength(0);
    expect(button(out, "Open scan")).toHaveLength(1);
  });
});

describe("CaseLoadState", () => {
  const base = { heading: "Driver review", backTo: "/drivers", backLabel: "Back to drivers", missing: "This driver isn't waiting for review.", isError: true, online: true, onRetry: () => {} };

  it("says a 404 isn't in the queue, with a way back and one h1", () => {
    const out = html(createElement(CaseLoadState, { ...base, error: new ApiClientError(404, "review_case_not_found", "No review case.") }));
    expect(text(out)).toContain("That isn't in the queue");
    expect(tagsWith(out, { href: "/drivers" }).length).toBeGreaterThanOrEqual(1);
    expect(out.match(/<h1\b/g)).toHaveLength(1);
  });

  it("takes its own 404 title where the page isn't a queue case", () => {
    const out = html(
      createElement(CaseLoadState, { ...base, missingTitle: "No renter file here", error: new ApiClientError(404, "renter_not_found", "No such account.") }),
    );
    expect(text(out)).toContain("No renter file here");
    expect(text(out)).not.toContain("That isn't in the queue");
  });

  it("does not call a failure or loading a 404", () => {
    const failed = html(createElement(CaseLoadState, { ...base, error: new ApiClientError(500, "internal_error", "boom") }));
    expect(text(failed)).not.toContain("That isn't in the queue");
    expect(text(failed)).not.toContain("boom");
    const loading = html(createElement(CaseLoadState, { ...base, isError: false, error: null }));
    expect(tagsWith(loading, { "aria-busy": "true" })).toHaveLength(1);
  });
});

describe("StatusChip", () => {
  it("draws icon and word, never the boosted tone", () => {
    for (const view of [...Object.values(DRIVER_STATUS_VIEW), ...Object.values(OUTLET_STATUS_VIEW)]) {
      const out = html(createElement(StatusChip, { view }));
      expect(out).toContain(view.label);
      expect(out).not.toContain("boosted");
    }
  });
});

describe("copy", () => {
  it("uses no long dash, ellipsis, middle dot or minus sign in the O2c files", () => {
    for (const src of [driverPage, outletPage, renterPage, casePartsSrc, reviewCasesSrc]) {
      expect(src).not.toMatch(BANNED);
    }
  });
});
