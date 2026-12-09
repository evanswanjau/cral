import type { ImportResult } from "./parts-products-api.js";

/**
 * The words and gates of a parts seller's CSV import (Phase 7 M7a2), kept
 * pure so they are tested. Every claim is backed by
 * `apps/api/src/modules/parts-products/tools.ts#importCsv`: a preview
 * (`commit: false`) checks every row; a save (`commit: true`) applies all
 * rows in one transaction, or nothing while any row has an error. A row
 * whose SKU the seller already has sets that product's price and stock
 * and leaves its status alone; any other row becomes a draft. The import
 * moves no money and shows none.
 */

/** The API refuses a body over 1 MB (`ImportSchema`); checked before reading the file. */
export const IMPORT_MAX_BYTES = 1_000_000;

/** As v1: the file picker offers CSV files. */
export const IMPORT_ACCEPT = ".csv,text/csv";

/** Past this many ready rows the preview shows a count instead (a file can have 2,000 rows). */
export const IMPORT_ROWS_SHOWN = 50;

type Row = ImportResult["rows"][number];

export function fileTooBig(size: number): string | null {
  return size > IMPORT_MAX_BYTES ? "The file is over 1 MB. Split it into smaller files." : null;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The preview's counts in one line, "-" between. */
export function importCountsWords(c: ImportResult["counts"]): string {
  return [plural(c.create, "new draft", "new drafts"), plural(c.update, "update", "updates"), c.error === 1 ? "1 with an error" : `${c.error} with errors`].join(" - ");
}

/** The API's row errors start lower case and carry no stop: one sentence. A column name ("price_kes") keeps its case. */
function sentence(errors: string[]): string {
  const s = errors.join("; ");
  if (!s) return "";
  const first = s.split(/[\s:;]/)[0] ?? "";
  return first.includes("_") ? `${s}.` : `${s.charAt(0).toUpperCase()}${s.slice(1)}.`;
}

/** One preview row: what saving does to it, in words. */
export function importRowWords(r: Row): { label: string; name: string; body: string; error: boolean } {
  const name = r.title || r.sku || "No title";
  if (r.action === "error") return { label: "Needs fixing", name, body: sentence(r.errors) || "This row can't be saved.", error: true };
  if (r.action === "update") {
    return {
      label: "Update",
      name,
      // tools.ts sets price_amount and stock_on_hand at once and leaves the status as it is.
      body: "Its price and stock change to the ones in your file as soon as you save (only what you filled in). If it's on sale, customers see the new price at once. Nothing else in the row changes.",
      error: false,
    };
  }
  return { label: "New draft", name, body: "Becomes a draft. Add a photo, and the cars it fits if your file left that blank, then send it.", error: false };
}

/** Error rows first, every one of them; ready rows up to `shown`, the rest as a count. */
export function importSummary(result: ImportResult, shown = IMPORT_ROWS_SHOWN): { errors: Row[]; ready: Row[]; hidden: number } {
  const errors = result.rows.filter((r) => r.action === "error");
  const ok = result.rows.filter((r) => r.action !== "error");
  return { errors, ready: ok.slice(0, shown), hidden: Math.max(0, ok.length - shown) };
}

/** Save only a clean preview with something in it. */
export function canSaveImport(result: ImportResult | null): boolean {
  return !!result && !result.committed && result.counts.error === 0 && result.counts.create + result.counts.update > 0;
}

/** The toast after a save, from the counts the API returned. */
export function importSavedWords(c: ImportResult["counts"]): string {
  return `Saved: ${plural(c.create, "new draft", "new drafts")}, ${c.update} updated.`;
}

/** An `ApiClientError` (duck-typed, so this file stays pure). `unknown_error` means no API envelope (a proxy's 413 or 429). */
function apiFailure(err: unknown): { status: number; code: string; message: string } | null {
  if (err instanceof Error && "status" in err && typeof (err as { status: unknown }).status === "number") {
    const code = (err as { code?: unknown }).code;
    return { status: (err as { status: number }).status, code: typeof code === "string" ? code : "unknown_error", message: err.message };
  }
  return null;
}

/** A failed preview saves nothing: the API's words, or a plain retry line. */
export function importPreviewFailWords(err: unknown): string {
  const f = apiFailure(err);
  return f && f.status < 500 && f.code !== "unknown_error" ? f.message : "Couldn't check the file. Try again.";
}

/**
 * A failed save. A 4xx is refused before or inside the one transaction, so
 * nothing was saved: the API's words. A network failure or a 5xx may have
 * landed (the import sends no Idempotency-Key, and rows without a SKU
 * would be added twice), so the seller checks Products first.
 */
export function importSaveFailWords(err: unknown): { message: string; unsure: boolean } {
  const f = apiFailure(err);
  if (f && f.status < 500) {
    // A 4xx without the API's envelope never reached the import: nothing saved, but its text isn't for people.
    return { message: f.code === "unknown_error" ? "Couldn't save the file. Try again." : f.message, unsure: false };
  }
  return { message: "We couldn't tell if it saved. Check Products before trying again: rows without a SKU would be added twice.", unsure: true };
}
