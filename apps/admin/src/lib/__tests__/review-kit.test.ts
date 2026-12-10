import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ChecklistBlock, ChecklistItem } from "../vehicles-api.js";
import { ChecklistRow } from "../../components/console/review/ChecklistRow.js";
import { DecisionDock, NextStep, ProgressStrip, Toast } from "../../components/console/review/Progress.js";
import { ReviewSection } from "../../components/console/review/ReviewSection.js";
import { ActivityPanel } from "../../components/console/review/Activity.js";
import type { SectionModel } from "../../components/console/review/model.js";

/**
 * Phase 7 O2a: the v2 review kit's markup where reviewers get hurt. The
 * confirm sheets portal into `document.body` (no DOM here), so their rule
 * is the pure `canConfirm` in `review-view.test.ts`.
 */

const html = (el: ReactElement) => renderToStaticMarkup(el);
const BANNED = /[\u2013\u2014\u2026\u00b7\u2212]/;

const item = (over: Partial<ChecklistItem> = {}): ChecklistItem =>
  ({
    id: "itm_1",
    group: "logbook",
    document: "logbook",
    label: "Name matches the account",
    help: "Compare the logbook name with the account holder.",
    result: "pending",
    note: null,
    skipped: false,
    ...over,
  }) as ChecklistItem;

const block = (items: ChecklistItem[], over: Partial<ChecklistBlock> = {}): ChecklistBlock =>
  ({
    items,
    total: items.length,
    checked: items.filter((i) => i.result !== "pending").length,
    flagged: items.filter((i) => i.result === "flag").length,
    outstanding: items.filter((i) => i.result === "pending").length,
    complete: items.every((i) => i.result !== "pending"),
    suggested_note: { changes: "", reject: "" },
    ...over,
  }) as ChecklistBlock;

const section = (items: ChecklistItem[]): SectionModel => ({
  key: "logbook",
  label: "Logbook",
  doc: { state: "pending", document_id: "doc_1", review_note: null, original_name: "logbook.pdf", expires_at: null },
  checklist: block(items),
});

describe("ChecklistRow", () => {
  it("answers are pressed buttons with a full name, on while unlocked", () => {
    const out = html(createElement(ChecklistRow, { item: item({ result: "pass" }), index: 0, saving: false, onSet: () => {} }));
    expect(out).toContain('aria-label="Answer: Name matches the account"');
    expect(out).toContain('aria-pressed="true"');
    expect(out).not.toContain("disabled");
    expect(out).not.toMatch(BANNED);
  });

  it("turns both answers off when the page is locked", () => {
    const out = html(createElement(ChecklistRow, { item: item(), index: 0, saving: false, locked: true, onSet: () => {} }));
    expect(out.match(/disabled=""/g)).toHaveLength(2);
  });

  it("explains a skipped line instead of offering answers", () => {
    const out = html(createElement(ChecklistRow, { item: item({ skipped: true }), index: 2, saving: false, onSet: () => {} }));
    expect(out).toContain("Skipped - a new upload was requested");
    expect(out).not.toContain("aria-pressed");
  });
});

describe("ReviewSection", () => {
  it("locks answers but keeps Open scan when locked", () => {
    const out = html(
      createElement(ReviewSection, {
        section: section([item(), item({ id: "itm_2", label: "Plate matches" })]),
        savingItemId: null,
        locked: true,
        onSetCheck: () => {},
        onOpenScan: () => {},
      }),
    );
    expect(out).toContain("Open scan");
    expect(out).toMatch(/<h2[^>]*>Logbook<\/h2>/);
    // two answers per line, both off; Open scan stays on
    expect(out.match(/disabled=""/g)).toHaveLength(4);
    expect(out).not.toMatch(BANNED);
  });
});

describe("ReviewSection answers", () => {
  it("keeps answers on when only decisions are locked", () => {
    const out = html(
      createElement(ReviewSection, {
        section: section([item(), item({ id: "itm_2", label: "Plate matches" })]),
        savingItemId: "itm_2",
        locked: true,
        answersLocked: false,
        onSetCheck: () => {},
      }),
    );
    // only the row being saved is off
    expect(out.match(/disabled=""/g)).toHaveLength(2);
  });
});

describe("DecisionDock", () => {
  const sections = [section([item(), item({ id: "itm_2", result: "pass" })])];

  it("shows progress and the next section until the checklist is done", () => {
    const out = html(createElement(DecisionDock, { sections, canDecide: false, actions: createElement("button", null, "Approve") }));
    expect(out).toContain("1 check left");
    expect(out).toContain("Continue: Logbook");
    expect(out).not.toContain("Approve");
    expect(out).not.toMatch(BANNED);
  });

  it("shows the decisions and the notice once it can decide", () => {
    const out = html(
      createElement(DecisionDock, {
        sections,
        canDecide: true,
        notice: "Verify the business first.",
        actions: createElement("button", { disabled: true }, "Approve"),
      }),
    );
    expect(out).toContain("Verify the business first.");
    expect(out).toContain("Approve");
    expect(out).not.toContain('role="alert"');
  });

  it("holds the page's one alert region when asked, empty until a failure", () => {
    const empty = html(createElement(DecisionDock, { sections, canDecide: true, actions: null, alert: null }));
    expect(empty.match(/role="alert"/g)).toHaveLength(1);
    const full = html(createElement(DecisionDock, { sections, canDecide: true, actions: null, alert: "That didn't save. Try again." }));
    expect(full.replace(/&#x27;/g, "'")).toContain("That didn't save. Try again.");
  });
});

describe("the rest of the kit", () => {
  it("strip, next step, toast and activity use no banned dash", () => {
    const out = [
      html(createElement(ProgressStrip, { sections: [section([item()])] })),
      html(createElement(NextStep, { tone: "green", title: "KDA 123A is live.", body: "The queue is clear.", actions: null })),
      html(createElement(Toast, { toast: { text: "Document accepted.", dot: "var(--cr-verified)" } })),
      html(
        createElement(ActivityPanel, {
          events: [{ label: "Approved", body: null, tone: "green", actor_name: "Wanjiru", occurred_at: "2026-12-10T09:00:00.000Z" }],
        }),
      ),
    ].join("");
    expect(out).not.toMatch(BANNED);
    expect(out).toContain('role="status"');
    expect(out).toContain("2026-12-10T09:00:00.000Z");
  });

  it("keeps the toast region in the page when empty, so new lines are heard", () => {
    expect(html(createElement(Toast, { toast: null }))).toContain('role="status"');
  });
});
