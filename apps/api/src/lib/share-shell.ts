import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { logger } from "./logger.js";

/**
 * The customer app's built `index.html`, for share previews (Phase 7 R4,
 * openapi/share.yaml, docs/decisions/deploy.md "Share previews").
 *
 * The file is the one `npm run build -w apps/customer` wrote on this
 * server, so it names the current hashed assets. It is re-read whenever
 * its mtime or size changes: a customer rebuild without an API restart still gets
 * the new asset names. `CUSTOMER_INDEX_HTML` points at it explicitly;
 * otherwise it is `<repo>/apps/customer/dist/index.html`, the repo found
 * by walking up from this module (the same code runs from `src/` under
 * tsx and from the bundled `dist/server.js`).
 */

/** The head block both this route and the customer build replace. */
const BLOCK = /<!-- cral:head\b[^>]*-->[\s\S]*?<!-- \/cral:head -->/;

export interface HeadTags {
  title: string;
  description: string;
  /**
   * Absolute URL of the page on the customer site, for canonical and
   * og:url. Left out of the shell's own default block: `index.html` is
   * every route's fallback, so a URL there would canonicalise them all.
   */
  url?: string | null;
  /** Absolute image URL, left out when there is none. */
  image?: string | null;
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** One line, trimmed and capped, so odd listing text can't bloat a preview. */
function clean(s: string, max: number): string {
  const one = s.replace(/\s+/g, " ").trim();
  const chars = Array.from(one); // whole code points, never half an emoji
  return chars.length > max ? `${chars.slice(0, max - 1).join("").trimEnd()}…` : one;
}

export function headBlock(tags: HeadTags): string {
  const t = escapeHtml(clean(tags.title, 90));
  const d = escapeHtml(clean(tags.description, 200));
  const u = tags.url ? escapeHtml(tags.url) : null;
  const lines = [
    "<!-- cral:head -->",
    `<title>${t}</title>`,
    `<meta name="description" content="${d}" />`,
    ...(u ? [`<link rel="canonical" href="${u}" />`] : []),
    `<meta property="og:site_name" content="Cral" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:title" content="${t}" />`,
    `<meta property="og:description" content="${d}" />`,
    ...(u ? [`<meta property="og:url" content="${u}" />`] : []),
  ];
  if (tags.image) lines.push(`<meta property="og:image" content="${escapeHtml(tags.image)}" />`);
  lines.push(`<meta name="twitter:card" content="${tags.image ? "summary_large_image" : "summary"}" />`);
  lines.push("<!-- /cral:head -->");
  return lines.join("\n    ");
}

/** The shell with its head block replaced, or null when the markers are missing. */
export function renderHead(html: string, tags: HeadTags): string | null {
  if (!BLOCK.test(html)) return null;
  // A function replacer, so a `$&` or `$1` in listing text is never read
  // as a replacement pattern.
  return html.replace(BLOCK, () => headBlock(tags));
}

function defaultShellPath(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 8; i++) {
    if (existsSync(join(dir, "apps", "customer"))) return join(dir, "apps", "customer", "dist", "index.html");
    const up = resolve(dir, "..");
    if (up === dir) break;
    dir = up;
  }
  return resolve(process.cwd(), "../customer/dist/index.html");
}

let pathOverride: string | null = null;
let warnedPath: string | null = null;
let cache: { path: string; mtimeMs: number; size: number; html: string } | null = null;

/** Tests point this at a fixture; null goes back to the env or default. */
export function setShellPathForTests(p: string | null): void {
  pathOverride = p;
  cache = null;
}

export function shellPath(): string {
  return pathOverride ?? process.env.CUSTOMER_INDEX_HTML ?? defaultShellPath();
}

/** The built shell, or null when it can't be read here. */
export async function readShell(): Promise<string | null> {
  const path = shellPath();
  try {
    const { mtimeMs, size } = await stat(path);
    if (cache && cache.path === path && cache.mtimeMs === mtimeMs && cache.size === size) return cache.html;
    const html = await readFile(path, "utf8");
    if (!cache) logger.info({ path }, "share: reading the customer shell");
    cache = { path, mtimeMs, size, html };
    return html;
  } catch (err) {
    if (warnedPath !== path) logger.warn({ err, path }, "share: customer index.html not readable");
    warnedPath = path;
    return null;
  }
}
