import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ImportPreview } from "../../components/products/ImportPreview.js";
import type { ImportResult } from "../parts-products-api.js";
import {
  IMPORT_ACCEPT,
  IMPORT_MAX_BYTES,
  canSaveImport,
  fileTooBig,
  importCountsWords,
  importPreviewFailWords,
  importRowWords,
  importSaveFailWords,
  importSavedWords,
  importSummary,
} from "../product-import-view.js";

/**
 * Phase 7 M7a2, a parts seller's CSV import on v2: the preview's words
 * come from the API's rows (an update row says its price changes at
 * once), error rows first, a long file collapsed to a count, a save only
 * from a clean preview, and a failed save that may have landed sends the
 * seller to Products first. No money, no unbacked claim.
 */

type Row = ImportResult["rows"][number];
const row = (over: Partial<Row> = {}): Row => ({ row: 2, action: "create", sku: "BP-001", title: "Front brake pads", errors: [], ...over });
const result = (rows: Row[], committed = false): ImportResult => ({
  committed,
  counts: {
    create: rows.filter((r) => r.action === "create").length,
    update: rows.filter((r) => r.action === "update").length,
    error: rows.filter((r) => r.action === "error").length,
  },
  rows,
});

/** Words only: tags out (class names carry tone words), then the entities React escapes decoded, `&amp;` last. */
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

/** Merchant copy: no "%", no deposit, no commission, no "verified", no en/em dash or ellipsis. */
const expectClean = (html: string) => {
  const words = text(html);
  expect(words).not.toMatch(/%|deposit|commission|verified/i);
  expect(words).not.toMatch(/[\u2013\u2014\u2026]/);
};

const render = (r: ImportResult) => renderToStaticMarkup(createElement(ImportPreview, { result: r }));

describe("the file", () => {
  it("keeps v1's accept list and the API's 1 MB cap", () => {
    expect(IMPORT_ACCEPT).toBe(".csv,text/csv");
    expect(fileTooBig(IMPORT_MAX_BYTES)).toBeNull();
    expect(fileTooBig(IMPORT_MAX_BYTES + 1)).toBe("The file is over 1 MB. Split it into smaller files.");
  });
});

describe("preview row words", () => {
  it("a new row becomes a draft that needs a photo before it's sent", () => {
    const w = importRowWords(row());
    expect(w).toMatchObject({ label: "New draft", name: "Front brake pads", error: false });
    expect(w.body).toBe("Becomes a draft. Add a photo, and the cars it fits if your file left that blank, then send it.");
  });

  it("an update row says its price and stock change at once, on sale too", () => {
    const w = importRowWords(row({ action: "update", title: "" }));
    expect(w.label).toBe("Update");
    expect(w.name).toBe("BP-001");
    expect(w.body).toContain("as soon as you save");
    expect(w.body).toContain("If it's on sale, customers see the new price at once.");
    expect(w.body).toContain("Nothing else in the row changes.");
  });

  it("an error row lists the API's errors as one sentence", () => {
    const w = importRowWords(row({ action: "error", title: "", sku: null, errors: ["price_kes is needed", 'fits: "Toyota Fieldr" isn\'t on CRAL\'s make and model list'] }));
    expect(w).toMatchObject({ label: "Needs fixing", name: "No title", error: true });
    // A column name keeps its case.
    expect(w.body).toBe('price_kes is needed; fits: "Toyota Fieldr" isn\'t on CRAL\'s make and model list.');
    expect(importRowWords(row({ action: "error", errors: ["title is needed (3 characters or more)"] })).body).toBe("Title is needed (3 characters or more).");
  });

  it("counts in one line with '-' between", () => {
    expect(importCountsWords({ create: 1, update: 2, error: 0 })).toBe("1 new draft - 2 updates - 0 with errors");
    expect(importCountsWords({ create: 3, update: 1, error: 2 })).toBe("3 new drafts - 1 update - 2 with errors");
    expect(importCountsWords({ create: 0, update: 0, error: 1 })).toBe("0 new drafts - 0 updates - 1 with an error");
  });
});

describe("summary and save", () => {
  it("puts error rows first and collapses ready rows past the limit", () => {
    const rows = [row({ row: 2 }), row({ row: 3, action: "error", errors: ["title is needed (3 characters or more)"] }), row({ row: 4, action: "update" }), row({ row: 5 })];
    const s = importSummary(result(rows), 2);
    expect(s.errors.map((r) => r.row)).toEqual([3]);
    expect(s.ready.map((r) => r.row)).toEqual([2, 4]);
    expect(s.hidden).toBe(1);
  });

  it("saves only a clean preview with something in it", () => {
    expect(canSaveImport(null)).toBe(false);
    expect(canSaveImport(result([row()]))).toBe(true);
    expect(canSaveImport(result([row(), row({ row: 3, action: "error", errors: ["x"] })]))).toBe(false);
    expect(canSaveImport(result([]))).toBe(false);
    expect(canSaveImport(result([row()], true))).toBe(false);
  });

  it("the toast reads the counts the API returned", () => {
    expect(importSavedWords({ create: 1, update: 0, error: 0 })).toBe("Saved: 1 new draft, 0 updated.");
    expect(importSavedWords({ create: 4, update: 2, error: 0 })).toBe("Saved: 4 new drafts, 2 updated.");
  });

  it("a refused save shows the API's words; one that may have landed sends the seller to Products", () => {
    const stale = Object.assign(new Error("Row 4: BP-001 changed while you were importing. Preview again."), { status: 422, code: "csv_stale" });
    expect(importSaveFailWords(stale)).toEqual({ message: stale.message, unsure: false });
    const lost = importSaveFailWords(new TypeError("Failed to fetch"));
    expect(lost.unsure).toBe(true);
    expect(lost.message).toContain("Check Products before trying again");
    expect(importSaveFailWords(Object.assign(new Error("boom"), { status: 500, code: "internal_error" })).unsure).toBe(true);
    // A proxy's 413 or 429 has no envelope: nothing saved, a plain line.
    expect(importSaveFailWords(Object.assign(new Error("Request to /x failed with 413"), { status: 413, code: "unknown_error" }))).toEqual({
      message: "Couldn't save the file. Try again.",
      unsure: false,
    });
  });

  it("a failed preview: the API's words for a 4xx, else a retry line", () => {
    expect(importPreviewFailWords(Object.assign(new Error("The file has no rows under the header line."), { status: 422, code: "csv_empty" }))).toBe(
      "The file has no rows under the header line.",
    );
    expect(importPreviewFailWords(new TypeError("Failed to fetch"))).toBe("Couldn't check the file. Try again.");
    expect(importPreviewFailWords(Object.assign(new Error("Request to /x failed with 429"), { status: 429, code: "unknown_error" }))).toBe("Couldn't check the file. Try again.");
  });
});

describe("markup", () => {
  it("shows counts, error rows first, the update's at-once line, and decodes the API's quotes", () => {
    const html = render(
      result([
        row({ row: 2 }),
        row({ row: 3, action: "update", sku: "WB-24", title: "Wiper blade 24 inch" }),
        row({ row: 4, action: "error", title: "Mystery part", errors: ['fits: "Toyota Fieldr" isn\'t on CRAL\'s make and model list'] }),
      ]),
    );
    const words = text(html);
    expect(words).toContain("What saving would do");
    expect(words).toContain("1 new draft - 1 update - 1 with an error");
    expect(words).toContain('Fits: "Toyota Fieldr" isn\'t on CRAL\'s make and model list.');
    expect(words).toContain("customers see the new price at once");
    expect(words.indexOf("Row 4")).toBeLessThan(words.indexOf("Row 2"));
    expectClean(html);
  });

  it("collapses a long file's ready rows to a count", () => {
    const rows = Array.from({ length: 53 }, (_, i) => row({ row: i + 2, sku: `SKU-${i}` }));
    const words = text(render(result(rows)));
    expect(words).toContain("And 3 more rows ready to save.");
    expect(words).not.toContain("Row 54");
  });
});
