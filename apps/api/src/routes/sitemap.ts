import { Router } from "express";
import { baseCatalogQuery } from "../modules/catalog/service.js";
import { basePublicSaleQuery } from "../modules/sale-listings/public.js";
import { getLaunchServices, type LaunchService } from "../lib/launch.js";

export const sitemapRouter = Router();

/**
 * `GET /sitemap.xml` - real URLs, not a static file. The static marketing
 * routes plus every currently live, publicly-visible listing, using the
 * same `baseCatalogQuery()` the catalog itself reads from - a second copy
 * of the two-gate predicate here is how a paused listing ends up
 * advertised to Google after it comes off the site.
 *
 * `CUSTOMER_SITE_URL` lets staging point at its own host; production
 * defaults to the real one. Mapped at the edge so `https://cral.co.ke/
 * sitemap.xml` (what robots.txt advertises) reaches this route rather
 * than 404ing on the static customer app - see DEPLOY.md.
 *
 * Each listing is emitted under its sub-site's path - `/trucks/:id`,
 * `/machinery/:id`, `/cars/:id` - the same split as the customer app's
 * `lib/vehicle-categories.ts#listingBase`.
 */

const SITE_URL = process.env.CUSTOMER_SITE_URL ?? "https://cral.co.ke";

/**
 * `service` marks a sub-site behind the launch switch (R2, `lib/launch.ts`):
 * left out of the sitemap while that service is off.
 */
const STATIC_PATHS: Array<{ path: string; changefreq: string; priority: string; service?: LaunchService }> = [
  { path: "/", changefreq: "daily", priority: "1.0" },
  // The one hire search (PR H4) and its three typed views, each its own
  // canonical page. `/cars`, `/trucks`, `/machinery` and their `/search`
  // pages only redirect to these now, so they are not listed, and neither
  // are `/browse` and `/services/towing`.
  // Cars for sale (CS3b): the list, then each live listing below.
  { path: "/buy", changefreq: "hourly", priority: "0.9" },
  { path: "/hire", changefreq: "hourly", priority: "0.9" },
  { path: "/hire?type=cars", changefreq: "hourly", priority: "0.9" },
  { path: "/hire?type=trucks", changefreq: "hourly", priority: "0.8" },
  { path: "/hire?type=machinery", changefreq: "hourly", priority: "0.8" },
  // The other service sub-sites (Phase 2 UI rebuild).
  { path: "/drivers", changefreq: "daily", priority: "0.7" },
  { path: "/towing", changefreq: "weekly", priority: "0.7", service: "towing" },
  // Garage services went live in Phase 4 GS4. `/services` only redirects.
  { path: "/garage", changefreq: "weekly", priority: "0.7", service: "garage" },
  { path: "/parts", changefreq: "weekly", priority: "0.7", service: "parts" },
  { path: "/how-it-works", changefreq: "monthly", priority: "0.5" },
  { path: "/how-we-protect-you", changefreq: "monthly", priority: "0.5" },
  { path: "/corporate", changefreq: "monthly", priority: "0.3" },
  { path: "/about", changefreq: "monthly", priority: "0.3" },
  { path: "/help", changefreq: "monthly", priority: "0.4" },
  { path: "/contact", changefreq: "monthly", priority: "0.3" },
  { path: "/legal", changefreq: "monthly", priority: "0.2" },
];

function listingPath(category: string, id: string): string {
  if (category === "truck") return `/trucks/${id}`;
  if (category === "machinery") return `/machinery/${id}`;
  return `/cars/${id}`;
}

function xmlEscape(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

sitemapRouter.get("/sitemap.xml", async (_req, res) => {
  // Sale listings through the same public gate as `/buy` itself.
  const sales = (await basePublicSaleQuery().select("l.id", "l.updated_at")) as Array<{ id: string; updated_at: Date }>;
  const vehicles = (await baseCatalogQuery().select("v.id", "v.type as category", "v.updated_at")) as Array<{
    id: string;
    category: string;
    updated_at: Date;
  }>;

  const launch = await getLaunchServices();
  const staticPaths = STATIC_PATHS.filter((p) => !p.service || launch[p.service]);

  const urls = [
    ...staticPaths.map(
      (p) =>
        `<url><loc>${xmlEscape(SITE_URL + p.path)}</loc><changefreq>${p.changefreq}</changefreq><priority>${p.priority}</priority></url>`,
    ),
    ...vehicles.map(
      (v) =>
        `<url><loc>${xmlEscape(SITE_URL + listingPath(v.category, v.id))}</loc><lastmod>${v.updated_at.toISOString().slice(0, 10)}</lastmod><changefreq>daily</changefreq><priority>0.7</priority></url>`,
    ),
    ...sales.map(
      (s) =>
        `<url><loc>${xmlEscape(`${SITE_URL}/buy/${s.id}`)}</loc><lastmod>${s.updated_at.toISOString().slice(0, 10)}</lastmod><changefreq>daily</changefreq><priority>0.7</priority></url>`,
    ),
  ];

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>`;

  res.setHeader("Content-Type", "application/xml");
  // A few minutes of edge/browser cache - listings change, but not by the
  // second, and this route has no auth to make caching a leak risk.
  res.setHeader("Cache-Control", "public, max-age=300");
  res.status(200).send(xml);
});
