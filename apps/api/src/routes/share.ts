import { Router } from "express";
import { ApiError, type Money } from "@cral/types";
import { asyncHandler } from "../lib/async-handler.js";
import { logger } from "../lib/logger.js";
import { readShell, renderHead, type HeadTags } from "../lib/share-shell.js";
import { getCatalogVehicle } from "../modules/catalog/service.js";
import { getPublicDriver } from "../modules/catalog/drivers.js";
import { getPublicSaleListing } from "../modules/sale-listings/public.js";

/**
 * `GET /share/{kind}/{id}` (Phase 7 R4, openapi/share.yaml): the customer
 * shell with a listing's head tags filled in, for link previews. nginx on
 * `cral.co.ke` sends `/cars/:id`, `/trucks/:id`, `/machinery/:id`,
 * `/drivers/:id` and `/buy/:id` here (docs/decisions/deploy.md).
 *
 * Reads go through the same public getters the app's own detail pages
 * call, so the "live listing on an approved merchant" gates live in one
 * place. Anything they refuse - and a sample merchant's listing, which
 * must not preview as a real one - gets the plain shell with 200.
 */

export const shareRouter = Router();

const SITE_URL = process.env.CUSTOMER_SITE_URL ?? "https://cral.co.ke";
/** Where listing photos are served from; og:image must be absolute. */
const API_URL = process.env.PUBLIC_API_URL ?? "https://api.cral.co.ke";

const KINDS = ["cars", "trucks", "machinery", "drivers", "buy"] as const;
type Kind = (typeof KINDS)[number];

const ULID = "[0-9A-HJKMNP-TV-Z]{26}";
const ID_PATTERN: Record<Kind, RegExp> = {
  cars: new RegExp(`^veh_${ULID}$`),
  trucks: new RegExp(`^veh_${ULID}$`),
  machinery: new RegExp(`^veh_${ULID}$`),
  drivers: new RegExp(`^drv_${ULID}$`),
  buy: new RegExp(`^sal_${ULID}$`),
};

/** The sub-site a vehicle lives under - same split as `sitemap.ts#listingPath`. */
function vehicleKind(category: string): Kind {
  if (category === "truck") return "trucks";
  if (category === "machinery") return "machinery";
  return "cars";
}

/** `KES 3,500` - whole shillings, same as the customer's `formatMoney`. */
function kes(m: Money): string {
  return `${m.currency} ${Math.round(m.amount / 100).toLocaleString("en-KE")}`;
}

const SUFFIX = " - Cral";

async function vehicleTags(kind: Kind, id: string): Promise<HeadTags | null> {
  const v = await getCatalogVehicle(id);
  if (v.sample || vehicleKind(v.category) !== kind) return null;
  // The rate the page leads with, as the customer's `unitRate` picks it.
  const rate =
    (v.hiring_unit === "hour" && v.hourly_rate) ||
    (v.hiring_unit === "trip" && v.trip_rate) ||
    (v.hiring_unit === "km" && v.km_rate) ||
    (v.hiring_unit === "tonne" && v.tonne_rate) ||
    null;
  const unit = rate ? v.hiring_unit : "day";
  const where = v.county ? `In ${v.county}. ` : "";
  return {
    title: `${v.make} ${v.model} ${v.year} for hire${SUFFIX}`,
    description: v.quoted ? `${where}Ask for a price.` : `${where}From ${kes(rate || v.daily_rate)} a ${unit}.`,
    url: `${SITE_URL}/${kind}/${id}`,
    image: v.photo_urls[0] ? API_URL + v.photo_urls[0] : null,
  };
}

async function driverTags(id: string): Promise<HeadTags | null> {
  const d = await getPublicDriver(id);
  if (d.sample) return null;
  const pick = (["day", "hour", "trip"] as const).find((u) => d.rates[u]);
  const where = d.county ? `In ${d.county}. ` : "";
  return {
    title: `${d.display_name}, driver for hire${SUFFIX}`,
    description: pick ? `${where}From ${kes(d.rates[pick] as Money)} a ${pick}.` : `${where}Ask for a price.`,
    url: `${SITE_URL}/drivers/${id}`,
    image: d.photo_url ? API_URL + d.photo_url : null,
  };
}

async function saleTags(id: string): Promise<HeadTags | null> {
  const s = await getPublicSaleListing(id);
  if (s.is_sample) return null;
  return {
    title: `${s.make} ${s.model} ${s.year} for sale${SUFFIX}`,
    description: `In ${s.county}. ${kes(s.asking_price)}${s.negotiable ? ", negotiable" : ""}.`,
    url: `${SITE_URL}/buy/${id}`,
    image: s.photo_urls[0] ? API_URL + s.photo_urls[0] : null,
  };
}

async function tagsFor(kind: Kind, id: string): Promise<HeadTags | null> {
  if (!ID_PATTERN[kind].test(id)) return null;
  try {
    if (kind === "drivers") return await driverTags(id);
    if (kind === "buy") return await saleTags(id);
    return await vehicleTags(kind, id);
  } catch (err) {
    // Not public (the getters' 404) is the expected case; anything else is
    // logged, and the visitor still gets a working page.
    if (!(err instanceof ApiError && err.status === 404)) logger.error({ err, kind, id }, "share: lookup failed");
    return null;
  }
}

shareRouter.get(
  "/share/:kind/:id",
  asyncHandler(async (req, res, next) => {
    const kind = req.params.kind as Kind;
    if (!KINDS.includes(kind)) return next();

    const shell = await readShell();
    if (shell === null) {
      res.status(503).type("text/plain").send("The site shell is not available here.");
      return;
    }

    const tags = await tagsFor(kind, req.params.id as string);
    const html = tags ? (renderHead(shell, tags) ?? shell) : shell;

    // The API's helmet headers assume a JSON API; on a page of
    // cral.co.ke they would make listing pages behave unlike every other
    // route of the same site (served by nginx as static files).
    for (const h of ["Cross-Origin-Opener-Policy", "Cross-Origin-Resource-Policy", "Origin-Agent-Cluster", "Referrer-Policy"]) {
      res.removeHeader(h);
    }
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    // The shell names hashed assets that change on every deploy, and the
    // listing can go off the site at any time: revalidate every time.
    res.setHeader("Cache-Control", "no-cache");
    res.status(200).send(html);
  }),
);
