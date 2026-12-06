/**
 * Fills the `<!-- cral:head -->` block of the built `index.html` (Phase 7
 * R4). Used by `vite.config.ts` at build time for the marketing pages; the
 * API's `/share` route does the same for listing links
 * (`apps/api/src/lib/share-shell.ts`, kept in step by hand: both write the
 * same tags). Loaded by the Vite config: no imports here.
 */

const BLOCK = /<!-- cral:head\b[^>]*-->[\s\S]*?<!-- \/cral:head -->/;

export interface HeadTags {
  title: string;
  description: string;
  /** Absolute page URL; left out of `index.html`, every route's fallback. */
  url?: string | null;
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function headBlock(tags: HeadTags): string {
  const t = escapeHtml(tags.title);
  const d = escapeHtml(tags.description);
  const u = tags.url ? escapeHtml(tags.url) : null;
  return [
    "<!-- cral:head -->",
    `<title>${t}</title>`,
    `<meta name="description" content="${d}" />`,
    ...(u ? [`<link rel="canonical" href="${u}" />`] : []),
    `<meta property="og:site_name" content="Cral" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:title" content="${t}" />`,
    `<meta property="og:description" content="${d}" />`,
    ...(u ? [`<meta property="og:url" content="${u}" />`] : []),
    `<meta name="twitter:card" content="summary" />`,
    "<!-- /cral:head -->",
  ].join("\n    ");
}

/** The page with its head block replaced; throws when the markers are missing. */
export function renderHead(html: string, tags: HeadTags): string {
  if (!BLOCK.test(html)) throw new Error("index.html has no <!-- cral:head --> block");
  return html.replace(BLOCK, () => headBlock(tags));
}
