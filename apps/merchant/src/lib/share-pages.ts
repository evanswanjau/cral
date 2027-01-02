/**
 * Link-preview tags for merchant pages people share (WhatsApp, Facebook, X).
 * `vite.config.ts` writes them into static HTML at build time, because a
 * preview fetcher never runs the app. Same approach as the customer app's
 * `lib/head-tags.ts`; see docs/decisions/deploy.md "Share previews".
 * Loaded by the Vite config: no imports here.
 *
 * Copy rules are the merchant surface's: no em dashes, never CRAL's fee rate.
 */

export const MERCHANT_SITE_URL = "https://merchant.cral.co.ke";

export interface SharePage {
  title: string;
  description: string;
  /** 1200x630 JPEG under 300 KB in `public/`, and its alt text. Source: docs/brand/share-cards. */
  image: string;
  imageAlt: string;
}

/** Keyed by route. Add a page here and it gets its own preview. */
export const SHARE_PAGES: Record<string, SharePage> = {
  "/join/drivers": {
    title: "Get paid to drive, on the days you choose | CRAL",
    description: "Set your own rate and accept the jobs that suit you. No car needed. Paid to M-Pesa or your bank.",
    image: "/images/share/join-drivers.jpg",
    imageAlt: "Get paid to drive. You set your rate and your days. No car needed. Sign up to drive.",
  },
};

const BLOCK = /<!-- cral:head\b[^>]*-->[\s\S]*?<!-- \/cral:head -->/;

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** The built page with its head block filled for `route`; throws when the markers are missing. */
export function renderShareHead(html: string, route: string, page: SharePage): string {
  if (!BLOCK.test(html)) throw new Error("index.html has no <!-- cral:head --> block");
  const t = escapeHtml(page.title);
  const d = escapeHtml(page.description);
  const url = MERCHANT_SITE_URL + route;
  const block = [
    "<!-- cral:head -->",
    `<title>${t}</title>`,
    `<meta name="description" content="${d}" />`,
    `<link rel="canonical" href="${url}" />`,
    `<meta property="og:site_name" content="CRAL" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:title" content="${t}" />`,
    `<meta property="og:description" content="${d}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:image" content="${MERCHANT_SITE_URL}${page.image}" />`,
    `<meta property="og:image:type" content="image/jpeg" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="${escapeHtml(page.imageAlt)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    "<!-- /cral:head -->",
  ].join("\n    ");
  return html.replace(BLOCK, () => block);
}
