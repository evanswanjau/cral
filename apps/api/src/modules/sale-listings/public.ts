import { ApiError, PaginationQuerySchema } from "@cral/types";
import type { Knex } from "knex";
import { z } from "zod";
import { db } from "../../db/client.js";
import { decodeCursor, encodeCursor } from "../../lib/pagination.js";
import { BODY_TYPES, TRANSMISSIONS } from "./schemas.js";
import { overdueMerchantIds } from "../sale-fees/service.js";
import { BOOSTED_NOW_SQL } from "../sale-fees/boosts.js";
import { readSaleFile } from "./service.js";

/**
 * Cars for sale, the buyer's public reads (Phase 6 CS3b,
 * openapi/customer-sales.yaml, docs/decisions/car-sales.md).
 *
 * `basePublicSaleQuery` is the ONE place the public gate lives: a listing
 * is public only when it is `live` AND its merchant is approved, the same
 * two gates as the hire catalog. A second copy of that predicate is how a
 * paused listing ends up on the site or in the sitemap.
 *
 * The projection is an allowlist. The registration plate, the logbook,
 * the seller's surname, phone and email, the reviewer's note and anything
 * about reports are never selected, so a serializer bug can't leak them.
 * The seller's phone is `contact.ts`'s, and only for a signed-in buyer
 * with a verified phone.
 */

const SORTS = ["newest", "price_asc", "price_desc"] as const;

/**
 * Only `live`, only an approved merchant, and not a seller whose CRAL fee
 * is overdue (CS3e: their cars for sale are hidden until it's paid; hire
 * is untouched). Exported for the sitemap.
 */
export function basePublicSaleQuery(): Knex.QueryBuilder {
  return db("sale_listings as l")
    .join("merchants as m", "m.id", "l.merchant_id")
    .where("l.status", "live")
    .whereNotNull("m.approved_at")
    .whereNotIn("l.merchant_id", overdueMerchantIds());
}

const COLUMNS = [
  "l.id",
  "l.ref",
  "l.make",
  "l.model",
  "l.year",
  "l.body_type",
  "l.mileage_km",
  "l.transmission",
  "l.fuel",
  "l.engine_cc",
  "l.colour",
  "l.import_status",
  "l.accident_history",
  "l.known_faults",
  "l.encumbered",
  "l.asking_price_amount",
  "l.asking_price_currency",
  "l.negotiable",
  "l.county",
  "l.viewing_area",
  "l.description",
  "l.live_at",
  "l.created_at",
  "m.owner_type as m_owner_type",
  "m.first_name as m_first_name",
  "m.company_name as m_company_name",
  "m.trading_name as m_trading_name",
  "m.is_sample as m_is_sample",
] as const;

/** CS4: a paid boost running now (`sale_boosts`), never set any other way. */
const BOOSTED = db.raw(`${BOOSTED_NOW_SQL} as boosted`);

interface PublicRow {
  id: string;
  ref: string;
  make: string;
  model: string;
  year: number;
  body_type: string;
  mileage_km: number;
  transmission: string;
  fuel: string;
  engine_cc: number | null;
  colour: string | null;
  import_status: string;
  accident_history: string;
  known_faults: string;
  encumbered: boolean;
  asking_price_amount: string | number;
  asking_price_currency: string;
  negotiable: boolean;
  county: string;
  viewing_area: string;
  description: string | null;
  live_at: Date | null;
  created_at: Date;
  m_owner_type: string;
  m_first_name: string | null;
  m_company_name: string | null;
  m_trading_name: string | null;
  m_is_sample: boolean;
  boosted: boolean;
}

// `live_at` is set by every approval; `created_at` only covers a row from
// before CS2 wrote it, so "newest" never sorts on a null.
const LISTED_AT = "coalesce(l.live_at, l.created_at)";

const optionalInt = z.coerce.number().int().min(0).optional();

export const PublicSaleQuerySchema = PaginationQuerySchema.extend({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  make: z.string().trim().min(1).max(60).optional(),
  county: z.string().trim().min(1).max(60).optional(),
  body_type: z.enum(BODY_TYPES).optional(),
  transmission: z.enum(TRANSMISSIONS).optional(),
  price_min: optionalInt,
  price_max: optionalInt,
  year_min: z.coerce.number().int().min(1950).max(2100).optional(),
  sort: z.enum(SORTS).default("newest"),
});
export type PublicSaleQuery = z.infer<typeof PublicSaleQuerySchema>;

export function sellerDisplay(r: Pick<PublicRow, "m_owner_type" | "m_first_name" | "m_company_name" | "m_trading_name">) {
  if (r.m_owner_type === "company") {
    return { name: r.m_trading_name || r.m_company_name || "A dealer", kind: "dealer" as const };
  }
  return { name: r.m_first_name || "A private seller", kind: "individual" as const };
}

function photoPath(listingId: string, fileId: string): string {
  return `/sale-listings/${listingId}/photos/${fileId}`;
}

async function photoIds(listingIds: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>(listingIds.map((id) => [id, []]));
  if (!listingIds.length) return out;
  const rows = await db("sale_listing_files")
    .whereIn("sale_listing_id", listingIds)
    .where("kind", "photo")
    .orderBy("created_at", "asc")
    .orderBy("id", "asc")
    .select("id", "sale_listing_id");
  for (const r of rows as Array<{ id: string; sale_listing_id: string }>) out.get(r.sale_listing_id)?.push(r.id);
  return out;
}

function summary(r: PublicRow, photos: string[]) {
  return {
    id: r.id,
    ref: r.ref,
    make: r.make,
    model: r.model,
    year: r.year,
    body_type: r.body_type,
    mileage_km: r.mileage_km,
    transmission: r.transmission,
    fuel: r.fuel,
    import_status: r.import_status,
    asking_price: { amount: Number(r.asking_price_amount), currency: r.asking_price_currency },
    negotiable: r.negotiable,
    county: r.county,
    photo_url: photos[0] ? photoPath(r.id, photos[0]) : null,
    seller: sellerDisplay(r),
    is_sample: r.m_is_sample,
    live_at: (r.live_at ?? r.created_at).toISOString(),
    boosted: r.boosted === true,
  };
}

function filtered(q: PublicSaleQuery): Knex.QueryBuilder {
  const qb = basePublicSaleQuery().select(...COLUMNS, BOOSTED);
  if (q.make) qb.whereRaw("lower(l.make) = lower(?)", [q.make]);
  if (q.county) qb.whereRaw("lower(l.county) = lower(?)", [q.county]);
  if (q.body_type) qb.where("l.body_type", q.body_type);
  if (q.transmission) qb.where("l.transmission", q.transmission);
  if (q.price_min !== undefined) qb.where("l.asking_price_amount", ">=", q.price_min);
  if (q.price_max !== undefined) qb.where("l.asking_price_amount", "<=", q.price_max);
  if (q.year_min !== undefined) qb.where("l.year", ">=", q.year_min);
  return qb;
}

/** How many boosted cars the first page's "Boosted" strip shows. */
export const BOOSTED_STRIP = 4;

export async function listPublicSaleListings(q: PublicSaleQuery) {
  const qb = filtered(q);

  const byPrice = q.sort !== "newest";
  const expr = byPrice ? "l.asking_price_amount" : LISTED_AT;
  const dir = q.sort === "price_asc" ? "asc" : "desc";
  const op = dir === "desc" ? "<" : ">";
  if (q.cursor) {
    const c = decodeCursor(q.cursor);
    if (c) {
      const cast = byPrice ? "::bigint" : "::timestamptz";
      qb.whereRaw(`(${expr} ${op} ?${cast} or (${expr} = ?${cast} and l.id ${op} ?))`, [c.v, c.v, c.id]);
    }
  }
  qb.orderByRaw(`${expr} ${dir}`).orderBy("l.id", dir).limit(q.limit + 1);

  const fetched = (await qb) as PublicRow[];
  const hasMore = fetched.length > q.limit;
  const rows = hasMore ? fetched.slice(0, q.limit) : fetched;
  const photos = await photoIds(rows.map((r) => r.id));
  const last = rows[rows.length - 1];
  const next_cursor =
    hasMore && last
      ? encodeCursor({
          v: byPrice ? String(last.asking_price_amount) : (last.live_at ?? last.created_at).toISOString(),
          id: last.id,
        })
      : null;
  // CS4: on the first page, up to BOOSTED_STRIP paid-boosted cars that
  // match the same filters, in a fresh order each time so every boost gets
  // its turn. They stay in their own place in `data` too; the cursor order
  // is untouched.
  let boosted: ReturnType<typeof summary>[] = [];
  if (!q.cursor) {
    const b = (await filtered(q).whereRaw(BOOSTED_NOW_SQL).orderByRaw("random()").limit(BOOSTED_STRIP)) as PublicRow[];
    const bPhotos = await photoIds(b.map((r) => r.id));
    boosted = b.map((r) => summary(r, bPhotos.get(r.id) ?? []));
  }
  return { data: rows.map((r) => summary(r, photos.get(r.id) ?? [])), boosted, next_cursor, has_more: hasMore };
}

function notFound(): never {
  throw new ApiError({ status: 404, type: "not_found", code: "sale_listing_not_found", message: "That car isn't for sale any more." });
}

export async function getPublicSaleListing(id: string) {
  const r = (await basePublicSaleQuery().where("l.id", id).select(...COLUMNS, BOOSTED).first()) as PublicRow | undefined;
  if (!r) notFound();
  const photos = (await photoIds([r.id])).get(r.id) ?? [];
  return {
    ...summary(r, photos),
    engine_cc: r.engine_cc,
    colour: r.colour,
    accident_history: r.accident_history,
    known_faults: r.known_faults,
    encumbered: r.encumbered,
    viewing_area: r.viewing_area,
    description: r.description,
    photo_urls: photos.map((p) => photoPath(r.id, p)),
  };
}

/** A photo of a public listing. The logbook is never served here. */
export async function readPublicSalePhoto(listingId: string, fileId: string) {
  const listing = await basePublicSaleQuery().where("l.id", listingId).select("l.id").first();
  if (!listing) notFound();
  const photo = await db("sale_listing_files").where({ id: fileId, sale_listing_id: listingId, kind: "photo" }).first("id");
  if (!photo) {
    throw new ApiError({ status: 404, type: "not_found", code: "photo_not_found", message: "That photo isn't available." });
  }
  return readSaleFile(listingId, fileId);
}

/** Filter counts and the home section's "from" price. */
export async function getPublicSaleFacets() {
  const [totals, makes, counties] = await Promise.all([
    basePublicSaleQuery().count<{ n: string }[]>("l.id as n").min<{ min: string | null }[]>("l.asking_price_amount as min"),
    basePublicSaleQuery().select("l.make").count("l.id as n").groupBy("l.make").orderBy("l.make"),
    basePublicSaleQuery().select("l.county").count("l.id as n").groupBy("l.county").orderBy("l.county"),
  ]);
  const t = totals[0] as unknown as { n: string; min: string | null } | undefined;
  return {
    total: Number(t?.n ?? 0),
    from_price: t?.min != null ? { amount: Number(t.min), currency: "KES" as const } : null,
    makes: (makes as Array<{ make: string; n: string }>).map((r) => ({ make: r.make, count: Number(r.n) })),
    counties: (counties as Array<{ county: string; n: string }>).map((r) => ({ county: r.county, count: Number(r.n) })),
  };
}
