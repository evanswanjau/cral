import type { Knex } from "knex";
import { z } from "zod";
import { ApiError, PaginationQuerySchema } from "@cral/types";
import { db } from "../../db/client.js";
import { applyCursor, toPaginatedResult } from "../../lib/pagination.js";
import { KENYA_COUNTIES } from "../../lib/counties.js";
import { visitDateKey, type OutletRow } from "../outlets/service.js";
import { PART_CONDITIONS } from "../parts-products/schemas.js";
import { ratingsFor } from "./reviews.js";
import {
  availableOf,
  categoryViews,
  productFitments,
  productPhotos,
  readProductPhoto,
  type ProductRow,
} from "../parts-products/service.js";
import { sampleMerchantIds } from "../../lib/sample-listings.js";

/**
 * The parts store, customer side (Phase 5 PT6, docs/decisions/parts.md,
 * "Search and browse"; openapi/customer-parts.yaml). Public reads.
 *
 * **What is public, in one place.** A product is shown only when it is
 * `live`, its outlet is `live`, and its merchant is approved and not paused
 * by Ops. Every read here starts from `liveProducts()`; a second copy of
 * that predicate is how a paused seller's part ends up on sale.
 *
 * **Allowlist, not redaction.** The customer sees the part, its price, its
 * stock, the shop's name, county and recorded visit date, and its delivery
 * fees. Never the merchant's phone, email, payout details, the commission,
 * or a reviewer note.
 */

export const STORE_SORTS = ["newest", "price_asc", "price_desc"] as const;

export const StoreSearchSchema = PaginationQuerySchema.extend({
  q: z.string().trim().max(80).optional(),
  category: z.string().trim().max(80).optional(),
  make_id: z.string().max(40).optional(),
  model_id: z.string().max(40).optional(),
  year: z.coerce.number().int().min(1950).max(2100).optional(),
  condition: z.enum(PART_CONDITIONS).optional(),
  county: z.enum(KENYA_COUNTIES).optional(),
  min_price: z.coerce.number().int().min(0).optional(),
  max_price: z.coerce.number().int().min(0).optional(),
  in_stock: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
  sort: z.enum(STORE_SORTS).default("newest"),
});
export type StoreSearch = z.infer<typeof StoreSearchSchema>;

/** The one predicate that makes a product public. */
export function liveProducts(trx: Knex | Knex.Transaction = db): Knex.QueryBuilder<ProductRow> {
  return trx<ProductRow>("parts_products")
    .where("parts_products.status", "live")
    .whereExists(function () {
      this.select(trx.raw("1"))
        .from("outlets as o")
        .join("merchants as m", "m.id", "o.merchant_id")
        .whereRaw("o.id = parts_products.outlet_id")
        .where("o.status", "live")
        .whereNotNull("m.approved_at")
        .whereNull("m.parts_paused_at");
    });
}

function normalisePartNumber(v: string): string {
  return v.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** The category's own id plus, for a top-level one, its active children. */
async function categoryIds(slug: string): Promise<string[] | null> {
  const c = (await db("part_categories").where({ slug, status: "active" }).select("id", "parent_id").first()) as
    | { id: string; parent_id: string | null }
    | undefined;
  if (!c) return null;
  if (c.parent_id) return [c.id];
  const kids = (await db("part_categories").where({ parent_id: c.id, status: "active" }).select("id")) as { id: string }[];
  return kids.map((k) => k.id);
}

interface ShopView {
  id: string;
  name: string;
  county: string;
  visited_on: string | null;
  delivery_in_county: { amount: number; currency: "KES" } | null;
  delivery_elsewhere: { amount: number; currency: "KES" } | null;
  /** A sample merchant's shop: its products are tagged and never sold (`lib/sample-listings.ts`). */
  sample: boolean;
}

async function shops(outletIds: string[]): Promise<Map<string, ShopView>> {
  const out = new Map<string, ShopView>();
  if (!outletIds.length) return out;
  const rows = await db<OutletRow>("outlets").whereIn("id", [...new Set(outletIds)]);
  const samples = await sampleMerchantIds(rows.map((o) => o.merchant_id));
  for (const o of rows) {
    out.set(o.id, {
      id: o.id,
      name: o.name,
      county: o.county,
      // Read from CRAL's recorded visit only, never a default.
      visited_on: o.visited_on !== null && o.visited_by !== null ? visitDateKey(o.visited_on) : null,
      delivery_in_county: o.delivery_in_county_amount === null ? null : { amount: o.delivery_in_county_amount, currency: "KES" },
      delivery_elsewhere: o.delivery_elsewhere_amount === null ? null : { amount: o.delivery_elsewhere_amount, currency: "KES" },
      sample: samples.has(o.merchant_id),
    });
  }
  return out;
}

const photoUrl = (productId: string, photoId: string) => `/parts/products/${productId}/photos/${photoId}`;

export async function searchProducts(query: StoreSearch) {
  const q = liveProducts();
  if (query.category) {
    const ids = await categoryIds(query.category);
    if (!ids) return { data: [], next_cursor: null, has_more: false };
    q.whereIn("parts_products.category_id", ids);
  }
  if (query.condition) q.where("parts_products.condition", query.condition);
  if (query.min_price !== undefined) q.where("parts_products.price_amount", ">=", query.min_price);
  if (query.max_price !== undefined) q.where("parts_products.price_amount", "<=", query.max_price);
  if (query.in_stock) q.whereRaw("parts_products.stock_on_hand - parts_products.stock_reserved > 0");
  if (query.county) {
    q.whereIn("parts_products.outlet_id", db("outlets").select("id").where({ county: query.county }));
  }
  // Fits: universal parts always match; otherwise a fitment row for the model (and year) or make.
  if (query.model_id || query.make_id) {
    q.where((w) => {
      w.where("parts_products.universal_fit", true).orWhereExists(function () {
        this.select(db.raw("1"))
          .from("parts_product_fitments as f")
          .whereRaw("f.product_id = parts_products.id");
        if (query.model_id) this.where("f.model_id", query.model_id);
        else if (query.make_id) this.where("f.make_id", query.make_id);
        if (query.year !== undefined) this.where("f.year_from", "<=", query.year).andWhere("f.year_to", ">=", query.year);
      });
    });
  }
  if (query.q) {
    const text = query.q;
    const pn = normalisePartNumber(text);
    q.where((w) => {
      w.whereRaw(
        "to_tsvector('simple', parts_products.title || ' ' || coalesce(parts_products.brand, '') || ' ' || parts_products.description) @@ websearch_to_tsquery('simple', ?)",
        [text],
      ).orWhereILike("parts_products.title", `%${text.replace(/[%_\\]/g, (c) => `\\${c}`)}%`);
      if (pn.length >= 3) {
        w.orWhereRaw("? = ANY(parts_products.oem_numbers)", [pn]).orWhereRaw(
          "upper(regexp_replace(coalesce(parts_products.sku, ''), '[^A-Za-z0-9]', '', 'g')) = ?",
          [pn],
        );
      }
    });
  }

  const sortColumn = query.sort === "newest" ? "live_at" : "price_amount";
  const direction = query.sort === "price_asc" ? "asc" : "desc";
  const rows = (await applyCursor(q.select("parts_products.*"), {
    sortColumn,
    direction,
    limit: query.limit,
    ...(query.cursor ? { cursor: query.cursor } : {}),
  })) as ProductRow[];
  const paged = toPaginatedResult(rows, query.limit, sortColumn as keyof ProductRow);
  return { data: await summaries(paged.data), next_cursor: paged.next_cursor, has_more: paged.has_more };
}

async function summaries(rows: ProductRow[]) {
  const ids = rows.map((r) => r.id);
  const [photos, fitments, cats, shopById, ratings] = await Promise.all([
    productPhotos(ids),
    productFitments(ids),
    categoryViews(rows.map((r) => r.category_id)),
    shops(rows.map((r) => r.outlet_id)),
    ratingsFor("product_id", ids),
  ]);
  return rows.map((p) => {
    const cover = photos.get(p.id)?.[0];
    const fits = fitments.get(p.id) ?? [];
    const shop = shopById.get(p.outlet_id);
    const c = cats.get(p.category_id);
    return {
      id: p.id,
      title: p.title,
      brand: p.brand,
      condition: p.condition,
      price: { amount: p.price_amount, currency: "KES" as const },
      primary_photo_url: cover ? photoUrl(p.id, cover.id) : null,
      available: availableOf(p),
      sample: shop?.sample ?? false,
      category: c ? { name: c.name, slug: c.slug } : null,
      universal_fit: p.universal_fit,
      fits_summary: p.universal_fit
        ? null
        : fits[0]
          ? `${fits[0].make} ${fits[0].model} ${fits[0].year_from}-${fits[0].year_to}${fits.length > 1 ? ` +${fits.length - 1} more` : ""}`
          : null,
      shop: shop ? { name: shop.name, county: shop.county } : null,
      // PT10: null until the part has a visible review.
      rating: ratings.get(p.id) ?? null,
    };
  });
}

export async function getProduct(productId: string) {
  const p = await liveProducts().where("parts_products.id", productId).first();
  if (!p) throw new ApiError({ status: 404, type: "not_found", code: "product_not_found", message: "That part isn't on sale." });
  const [photos, fitments, cats, shopById, ratings, shopRatings] = await Promise.all([
    productPhotos([p.id]),
    productFitments([p.id]),
    categoryViews([p.category_id]),
    shops([p.outlet_id]),
    ratingsFor("product_id", [p.id]),
    ratingsFor("merchant_id", [p.merchant_id]),
  ]);
  const c = cats.get(p.category_id);
  const shop = shopById.get(p.outlet_id)!;
  return {
    id: p.id,
    title: p.title,
    brand: p.brand,
    description: p.description,
    condition: p.condition,
    price: { amount: p.price_amount, currency: "KES" as const },
    sku: p.sku,
    oem_numbers: p.oem_numbers ?? [],
    universal_fit: p.universal_fit,
    fitments: (fitments.get(p.id) ?? []).map((f) => ({
      make_id: f.make_id,
      make: f.make,
      model_id: f.model_id,
      model: f.model,
      year_from: f.year_from,
      year_to: f.year_to,
      engine: f.engine,
    })),
    category: c ? { name: c.name, slug: c.slug, parent_name: c.parent_name } : null,
    photos: (photos.get(p.id) ?? []).map((ph) => ({ id: ph.id, url: photoUrl(p.id, ph.id) })),
    available: availableOf(p),
    sample: shop.sample,
    max_per_order: Math.min(availableOf(p), 20),
    shop: { ...shop, rating: shopRatings.get(p.merchant_id) ?? null },
    // PT10: from visible reviews of real purchases; null when there are none.
    rating: ratings.get(p.id) ?? null,
    live_at: p.live_at ? p.live_at.toISOString() : null,
  };
}

export async function readPublicPhoto(productId: string, photoId: string) {
  const live = await liveProducts().where("parts_products.id", productId).first("parts_products.id");
  if (!live) throw new ApiError({ status: 404, type: "not_found", code: "photo_not_found", message: "That photo isn't available." });
  return readProductPhoto(productId, photoId);
}
