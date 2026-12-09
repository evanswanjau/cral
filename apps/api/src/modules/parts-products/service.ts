import type { Knex } from "knex";
import { ApiError } from "@cral/types";
import { db } from "../../db/client.js";
import { generateId } from "../../lib/ids.js";
import { writeAuditEntry } from "../../lib/audit.js";
import { applyCursor, toPaginatedResult } from "../../lib/pagination.js";
import { commissionRateFor, takeHome } from "../../lib/commission.js";
import { notify } from "../../lib/notifications.js";
import { enqueueNotificationDelivery } from "../../jobs/notification-delivery.js";
import { createStorageAdapter } from "../../adapters/storage/index.js";
import { isUniqueViolation } from "../../lib/pg-errors.js";
import { checkStockAlerts } from "./stock-alerts.js";
import { getOrCreateMerchant, type RequestContext } from "../merchant/service.js";
import type { MerchantRow } from "../merchant/db-types.js";
import type { OutletRow } from "../outlets/service.js";
import type { CategoryRow } from "../parts-catalog/service.js";
import {
  MAX_PRODUCT_PHOTOS,
  MAX_STOCK,
  MIN_PRODUCT_PHOTOS,
  PARTS_TRUST_THRESHOLD,
  SECOND_HAND,
  type AdjustStockInput,
  type CreateProductInput,
  type FitmentInput,
  type ListProductsQuery,
  type PartCondition,
  type ProductStatus,
  type UpdateProductInput,
} from "./schemas.js";

/**
 * A merchant's products in the parts store (Phase 5 PT4,
 * `docs/decisions/parts.md`, "Products" and "Stock and reservation";
 * `openapi/merchant-parts.yaml`).
 *
 * A product belongs to one of the merchant's parts outlets (where it ships
 * from and pickup happens) and sits in one leaf category. Its condition,
 * fitment and "genuine" are the seller's claims, shown as such. A seller's
 * first 20 products wait for Ops on submit; after that they go live at
 * once. Price is integer cents; the merchant sees what it keeps in
 * shillings, never the rate. Every stock change writes a movement row.
 */

export interface ProductRow {
  id: string;
  merchant_id: string;
  outlet_id: string;
  category_id: string;
  title: string;
  brand: string | null;
  description: string;
  condition: PartCondition;
  price_amount: number;
  price_currency: string;
  sku: string | null;
  oem_numbers: string[];
  universal_fit: boolean;
  stock_on_hand: number;
  stock_reserved: number;
  low_stock_threshold: number;
  status: ProductStatus;
  reviewer_note: string | null;
  review_assignee: string | null;
  submitted_at: Date | null;
  decided_at: Date | null;
  live_at: Date | null;
  /** PT5: first Ops approval; counts the product once toward the 20-rule. */
  first_approved_at: Date | null;
  /** PT5: paused by Ops pausing the seller's parts, not by the seller. */
  ops_paused: boolean;
  created_at: Date;
  updated_at: Date;
}

export interface ProductPhotoRow {
  id: string;
  product_id: string;
  merchant_id: string;
  storage_key: string;
  original_name: string;
  content_type: string;
  size_bytes: number;
  position: number;
  created_at: Date;
  updated_at: Date;
}

export interface FitmentRow {
  id: string;
  product_id: string;
  make_id: string;
  model_id: string;
  year_from: number;
  year_to: number;
  engine: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface MovementRow {
  id: string;
  product_id: string;
  merchant_id: string;
  kind: "adjust" | "reserve" | "release" | "sale" | "return";
  on_hand_change: number;
  reserved_change: number;
  on_hand_after: number;
  reserved_after: number;
  reason: string | null;
  actor_type: "user" | "admin" | "system";
  actor_id: string | null;
  checkout_id: string | null;
  created_at: Date;
  updated_at: Date;
}

/** Statuses the merchant can edit; pending/review are with Ops, removed is final. */
const EDITABLE: ProductStatus[] = ["draft", "action", "rejected", "live", "paused"];
const SUBMITTABLE: ProductStatus[] = ["draft", "action", "rejected"];
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

let storageAdapter: ReturnType<typeof createStorageAdapter> | null = null;
export function productStorage(): ReturnType<typeof createStorageAdapter> {
  storageAdapter ??= createStorageAdapter();
  return storageAdapter;
}

function notFound(code: string, message: string): never {
  throw new ApiError({ status: 404, type: "not_found", code, message });
}
function conflict(code: string, message: string): never {
  throw new ApiError({ status: 409, type: "conflict", code, message });
}
function invalid(code: string, message: string, field?: string): never {
  throw new ApiError({ status: 422, type: "validation_error", code, message, ...(field ? { field } : {}) });
}

async function audit(
  trx: Knex.Transaction,
  userId: string,
  action: string,
  productId: string,
  ctx: RequestContext,
  before?: Record<string, unknown>,
  after?: Record<string, unknown>,
): Promise<void> {
  await writeAuditEntry(trx, {
    actorId: userId,
    actorType: "user",
    action,
    entityType: "parts_product",
    entityId: productId,
    ...(before ? { before } : {}),
    ...(after ? { after } : {}),
    requestId: ctx.requestId,
    ip: ctx.ip,
  });
}

const money = (amount: number) => ({ amount, currency: "KES" as const });

export function availableOf(p: Pick<ProductRow, "stock_on_hand" | "stock_reserved">): number {
  return Math.max(0, p.stock_on_hand - p.stock_reserved);
}

/** "low": some left, at or under the seller's threshold. "out": none left to sell. */
export function stockState(p: Pick<ProductRow, "stock_on_hand" | "stock_reserved" | "low_stock_threshold">): "ok" | "low" | "out" {
  const a = availableOf(p);
  if (a <= 0) return "out";
  return a <= p.low_stock_threshold ? "low" : "ok";
}

// ---------------------------------------------------------------------
// Loading the pieces a product is shown with
// ---------------------------------------------------------------------

export async function productPhotos(productIds: string[]): Promise<Map<string, ProductPhotoRow[]>> {
  const out = new Map<string, ProductPhotoRow[]>(productIds.map((id) => [id, []]));
  if (!productIds.length) return out;
  const rows = await db<ProductPhotoRow>("parts_product_photos")
    .whereIn("product_id", productIds)
    .orderBy([{ column: "position", order: "asc" }, { column: "created_at", order: "asc" }]);
  for (const r of rows) out.get(r.product_id)?.push(r);
  return out;
}

export interface FitmentView {
  id: string;
  make_id: string;
  make: string;
  model_id: string;
  model: string;
  year_from: number;
  year_to: number;
  engine: string | null;
}

export async function productFitments(productIds: string[]): Promise<Map<string, FitmentView[]>> {
  const out = new Map<string, FitmentView[]>(productIds.map((id) => [id, []]));
  if (!productIds.length) return out;
  const rows = (await db("parts_product_fitments as f")
    .join("vehicle_makes as mk", "mk.id", "f.make_id")
    .join("vehicle_models as vm", "vm.id", "f.model_id")
    .whereIn("f.product_id", productIds)
    .orderBy([{ column: "mk.name" }, { column: "vm.name" }, { column: "f.year_from" }])
    .select("f.id", "f.product_id", "f.make_id", "mk.name as make", "f.model_id", "vm.name as model", "f.year_from", "f.year_to", "f.engine")) as (FitmentView & {
    product_id: string;
  })[];
  for (const { product_id, ...f } of rows) out.get(product_id)?.push(f);
  return out;
}

export interface CategoryView {
  id: string;
  name: string;
  slug: string;
  parent_name: string | null;
}

export async function categoryViews(ids: string[]): Promise<Map<string, CategoryView>> {
  const out = new Map<string, CategoryView>();
  if (!ids.length) return out;
  const rows = (await db("part_categories as c")
    .leftJoin("part_categories as p", "p.id", "c.parent_id")
    .whereIn("c.id", [...new Set(ids)])
    .select("c.id", "c.name", "c.slug", "p.name as parent_name")) as CategoryView[];
  for (const r of rows) out.set(r.id, r);
  return out;
}

async function unitsSold(productIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>(productIds.map((id) => [id, 0]));
  if (!productIds.length) return out;
  const rows = (await db("parts_stock_movements")
    .whereIn("product_id", productIds)
    .whereIn("kind", ["sale", "return"])
    .groupBy("product_id")
    .select("product_id")
    .sum({ n: "on_hand_change" })) as { product_id: string; n: string | number | null }[];
  // A sale takes stock off (negative); a return puts it back.
  for (const r of rows) out.set(r.product_id, Math.max(0, -Number(r.n ?? 0)));
  return out;
}

function serializeMerchant(
  p: ProductRow,
  extra: {
    photos: ProductPhotoRow[];
    fitments: FitmentView[];
    category: CategoryView | undefined;
    outlet: Pick<OutletRow, "id" | "name" | "county" | "status"> | undefined;
    rate: number;
    sold: number;
  },
) {
  return {
    id: p.id,
    title: p.title,
    brand: p.brand,
    description: p.description,
    condition: p.condition,
    price: money(p.price_amount),
    // What the seller keeps per unit, in shillings. Never the rate.
    take_home: money(takeHome(p.price_amount, extra.rate)),
    sku: p.sku,
    oem_numbers: p.oem_numbers ?? [],
    universal_fit: p.universal_fit,
    fitments: extra.fitments,
    category: extra.category ?? null,
    outlet: extra.outlet ? { id: extra.outlet.id, name: extra.outlet.name, county: extra.outlet.county, status: extra.outlet.status } : null,
    stock: {
      on_hand: p.stock_on_hand,
      reserved: p.stock_reserved,
      available: availableOf(p),
      low_stock_threshold: p.low_stock_threshold,
      state: stockState(p),
    },
    units_sold: extra.sold,
    status: p.status,
    /** PT5: paused by CRAL pausing the seller's parts, not by the seller. */
    paused_by_cral: p.ops_paused,
    reviewer_note: p.reviewer_note,
    photos: extra.photos.map((ph) => ({ id: ph.id, original_name: ph.original_name, created_at: ph.created_at.toISOString() })),
    submitted_at: p.submitted_at ? p.submitted_at.toISOString() : null,
    live_at: p.live_at ? p.live_at.toISOString() : null,
    created_at: p.created_at.toISOString(),
    updated_at: p.updated_at.toISOString(),
  };
}
export type MerchantProduct = ReturnType<typeof serializeMerchant>;

async function serializeMany(rows: ProductRow[]): Promise<MerchantProduct[]> {
  const ids = rows.map((r) => r.id);
  const [photos, fitments, categories, outlets, rate, sold] = await Promise.all([
    productPhotos(ids),
    productFitments(ids),
    categoryViews(rows.map((r) => r.category_id)),
    rows.length
      ? db<OutletRow>("outlets").whereIn("id", [...new Set(rows.map((r) => r.outlet_id))]).select("id", "name", "county", "status")
      : Promise.resolve([] as Pick<OutletRow, "id" | "name" | "county" | "status">[]),
    commissionRateFor("parts"),
    unitsSold(ids),
  ]);
  const outletById = new Map(outlets.map((o) => [o.id, o]));
  return rows.map((p) =>
    serializeMerchant(p, {
      photos: photos.get(p.id) ?? [],
      fitments: fitments.get(p.id) ?? [],
      category: categories.get(p.category_id),
      outlet: outletById.get(p.outlet_id),
      rate,
      sold: sold.get(p.id) ?? 0,
    }),
  );
}

async function serializeOne(row: ProductRow): Promise<MerchantProduct> {
  return (await serializeMany([row]))[0]!;
}

// ---------------------------------------------------------------------
// Guards
// ---------------------------------------------------------------------

async function requireOwnProduct(userId: string, productId: string): Promise<{ merchant: MerchantRow; product: ProductRow }> {
  const merchant = await getOrCreateMerchant(userId);
  const product = await db<ProductRow>("parts_products").where({ id: productId, merchant_id: merchant.id }).first();
  if (!product) notFound("product_not_found", "That product isn't on your account.");
  return { merchant, product };
}

async function requirePartsOutlet(trx: Knex.Transaction | Knex, merchantId: string, outletId: string): Promise<OutletRow> {
  const outlet = await trx<OutletRow>("outlets").where({ id: outletId, merchant_id: merchantId }).first();
  if (!outlet || outlet.kind !== "parts") {
    invalid("outlet_not_parts", "Pick one of your parts shops. Add your shop under Premises first.", "outlet_id");
  }
  return outlet;
}

/** A leaf (sub-)category that is active, and allows the condition. */
async function requireLeafCategory(trx: Knex.Transaction | Knex, categoryId: string, condition: PartCondition): Promise<CategoryRow> {
  const c = await trx<CategoryRow>("part_categories").where({ id: categoryId }).first();
  if (!c || c.status !== "active") invalid("category_not_found", "Pick a category from the list.", "category_id");
  if (!c.parent_id) invalid("category_not_leaf", "Pick the exact sub-category, like Brakes then Brake pads.", "category_id");
  const parent = await trx<CategoryRow>("part_categories").where({ id: c.parent_id }).first();
  if (!parent || parent.status !== "active") invalid("category_not_found", "Pick a category from the list.", "category_id");
  if (!c.used_allowed && SECOND_HAND.includes(condition)) {
    invalid("used_not_allowed", `CRAL only lists new parts in ${c.name}.`, "condition");
  }
  return c;
}

/** Fitment rows from the input, each model checked against the active list. */
async function resolveFitments(trx: Knex.Transaction | Knex, fitments: FitmentInput[]) {
  if (!fitments.length) return [];
  const ids = [...new Set(fitments.map((f) => f.model_id))];
  const models = (await trx("vehicle_models as vm")
    .join("vehicle_makes as mk", "mk.id", "vm.make_id")
    .whereIn("vm.id", ids)
    .where({ "vm.status": "active", "mk.status": "active" })
    .select("vm.id", "vm.make_id")) as { id: string; make_id: string }[];
  const makeOf = new Map(models.map((m) => [m.id, m.make_id]));
  return fitments.map((f, i) => {
    const makeId = makeOf.get(f.model_id);
    if (!makeId) invalid("model_not_found", "Pick each car's model from the list.", `fitments.${i}.model_id`);
    return { make_id: makeId, model_id: f.model_id, year_from: f.year_from, year_to: f.year_to, engine: f.engine ?? null };
  });
}

async function replaceFitments(trx: Knex.Transaction, productId: string, rows: Awaited<ReturnType<typeof resolveFitments>>) {
  await trx("parts_product_fitments").where({ product_id: productId }).delete();
  if (rows.length) {
    await trx("parts_product_fitments").insert(rows.map((r) => ({ id: generateId("partsFitment"), product_id: productId, ...r })));
  }
}

/** Ops paused this seller's parts (PT5): nothing goes (back) on sale until Ops lifts it. */
function partsPaused(merchant: MerchantRow): never {
  throw new ApiError({
    status: 409,
    type: "conflict",
    code: "parts_paused",
    message: merchant.parts_paused_note
      ? `CRAL has paused your parts listings: ${merchant.parts_paused_note}`
      : "CRAL has paused your parts listings. Contact CRAL support.",
  });
}

function rethrowSku(err: unknown): never {
  if (isUniqueViolation(err, "parts_products_merchant_sku_unique")) {
    throw new ApiError({ status: 409, type: "conflict", code: "sku_taken", message: "You already have a product with that SKU.", field: "sku" });
  }
  throw err;
}

// ---------------------------------------------------------------------
// Read
// ---------------------------------------------------------------------

export async function listProducts(userId: string, query: ListProductsQuery) {
  const merchant = await getOrCreateMerchant(userId);
  const all = await db<ProductRow>("parts_products")
    .where({ merchant_id: merchant.id })
    .select("status", "stock_on_hand", "stock_reserved", "low_stock_threshold");
  const counts = { all: all.length, live: 0, needs_action: 0, with_cral: 0, low_stock: 0, out_of_stock: 0 };
  for (const p of all) {
    if (p.status === "live") counts.live++;
    if (p.status === "action" || p.status === "rejected") counts.needs_action++;
    if (p.status === "pending" || p.status === "review") counts.with_cral++;
    if (p.status !== "removed") {
      const s = stockState(p);
      if (s === "low") counts.low_stock++;
      if (s === "out") counts.out_of_stock++;
    }
  }

  const q = db<ProductRow>("parts_products").where({ merchant_id: merchant.id });
  if (query.status === "needs_action") q.whereIn("status", ["action", "rejected"]);
  else if (query.status === "with_cral") q.whereIn("status", ["pending", "review"]);
  else if (query.status !== "all") q.where({ status: query.status });
  if (query.category_id) q.where({ category_id: query.category_id });
  // Low and out leave out removed products, as the counts above do.
  if (query.stock !== "any") q.whereNot({ status: "removed" });
  if (query.stock === "out") q.whereRaw("stock_on_hand - stock_reserved <= 0");
  if (query.stock === "low") q.whereRaw("stock_on_hand - stock_reserved > 0 AND stock_on_hand - stock_reserved <= low_stock_threshold");
  if (query.q) {
    const term = `%${query.q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    const pn = query.q.toUpperCase().replace(/[^A-Z0-9]/g, "");
    q.where((w) => {
      w.whereILike("title", term).orWhereILike("brand", term).orWhereILike("sku", term);
      if (pn) w.orWhereRaw("? = ANY(oem_numbers)", [pn]);
    });
  }
  const rows = await applyCursor(q.select("*"), {
    sortColumn: "created_at",
    direction: "desc",
    limit: query.limit,
    ...(query.cursor ? { cursor: query.cursor } : {}),
  });
  const paged = toPaginatedResult(rows as ProductRow[], query.limit, "created_at");
  return { data: await serializeMany(paged.data), next_cursor: paged.next_cursor, has_more: paged.has_more, counts };
}

export async function getProduct(userId: string, productId: string) {
  const { product } = await requireOwnProduct(userId, productId);
  return serializeOne(product);
}

export async function listMovements(userId: string, productId: string, query: { cursor?: string | undefined; limit: number }) {
  const { product } = await requireOwnProduct(userId, productId);
  const rows = await applyCursor(db<MovementRow>("parts_stock_movements").where({ product_id: product.id }).select("*"), {
    sortColumn: "created_at",
    direction: "desc",
    limit: query.limit,
    ...(query.cursor ? { cursor: query.cursor } : {}),
  });
  const paged = toPaginatedResult(rows as MovementRow[], query.limit, "created_at");
  return {
    data: paged.data.map((m) => ({
      id: m.id,
      kind: m.kind,
      on_hand_change: m.on_hand_change,
      reserved_change: m.reserved_change,
      on_hand_after: m.on_hand_after,
      reserved_after: m.reserved_after,
      reason: m.reason,
      by: m.actor_type === "user" ? "you" : m.actor_type === "admin" ? "cral" : "system",
      created_at: m.created_at.toISOString(),
    })),
    next_cursor: paged.next_cursor,
    has_more: paged.has_more,
  };
}

export async function pricePreview(priceCents: number) {
  const rate = await commissionRateFor("parts");
  return { price: money(priceCents), take_home: money(takeHome(priceCents, rate)) };
}

// ---------------------------------------------------------------------
// Create / edit / delete
// ---------------------------------------------------------------------

export async function createProduct(userId: string, input: CreateProductInput, ctx: RequestContext) {
  const merchant = await getOrCreateMerchant(userId);
  const row = await db
    .transaction(async (trx) => {
      await requirePartsOutlet(trx, merchant.id, input.outlet_id);
      await requireLeafCategory(trx, input.category_id, input.condition);
      const fitments = await resolveFitments(trx, input.fitments ?? []);
      const stock = input.stock_on_hand ?? 0;
      const [created] = await trx<ProductRow>("parts_products")
        .insert({
          id: generateId("partsProduct"),
          merchant_id: merchant.id,
          outlet_id: input.outlet_id,
          category_id: input.category_id,
          title: input.title,
          brand: input.brand ?? null,
          description: input.description,
          condition: input.condition,
          price_amount: input.price.amount,
          price_currency: "KES",
          sku: input.sku ?? null,
          oem_numbers: input.oem_numbers,
          universal_fit: input.universal_fit ?? false,
          stock_on_hand: stock,
          low_stock_threshold: input.low_stock_threshold ?? 2,
          status: "draft",
        })
        .returning("*");
      if (!created) throw new Error("Failed to create product");
      await replaceFitments(trx, created.id, fitments);
      if (stock > 0) {
        await trx("parts_stock_movements").insert({
          id: generateId("stockMovement"),
          product_id: created.id,
          merchant_id: merchant.id,
          kind: "adjust",
          on_hand_change: stock,
          reserved_change: 0,
          on_hand_after: stock,
          reserved_after: 0,
          reason: "Opening stock",
          actor_type: "user",
          actor_id: userId,
        });
      }
      await audit(trx, userId, "parts_product.created", created.id, ctx, undefined, {
        title: created.title,
        price: created.price_amount,
        stock,
      });
      return created;
    })
    .catch(rethrowSku);
  return serializeOne(row);
}

export async function updateProduct(userId: string, productId: string, input: UpdateProductInput, ctx: RequestContext) {
  const { merchant, product } = await requireOwnProduct(userId, productId);
  if (product.status === "removed") conflict("product_removed", "CRAL took this product down, so it can't be changed.");
  if (!EDITABLE.includes(product.status)) {
    conflict("product_locked", "CRAL is checking this product. You can change stock now, and the rest once it's decided.");
  }

  const row = await db
    .transaction(async (trx) => {
      const patch: Partial<ProductRow> = {};
      const condition = input.condition ?? product.condition;
      const categoryId = input.category_id ?? product.category_id;
      if (input.outlet_id !== undefined && input.outlet_id !== product.outlet_id) {
        await requirePartsOutlet(trx, merchant.id, input.outlet_id);
        patch.outlet_id = input.outlet_id;
      }
      if (input.category_id !== undefined || input.condition !== undefined) {
        await requireLeafCategory(trx, categoryId, condition);
        patch.category_id = categoryId;
        patch.condition = condition;
      }
      if (input.title !== undefined) patch.title = input.title;
      if (input.brand !== undefined) patch.brand = input.brand ?? null;
      if (input.description !== undefined) patch.description = input.description;
      if (input.price !== undefined) patch.price_amount = input.price.amount;
      if (input.sku !== undefined) patch.sku = input.sku ?? null;
      if (input.oem_numbers !== undefined) patch.oem_numbers = input.oem_numbers;
      if (input.universal_fit !== undefined) patch.universal_fit = input.universal_fit;
      if (input.low_stock_threshold !== undefined) patch.low_stock_threshold = input.low_stock_threshold;
      const fitments = input.fitments !== undefined ? await resolveFitments(trx, input.fitments) : null;

      // Category, condition and fitment send a live product of a seller
      // still under the 20-rule back to Ops (docs/decisions/parts.md).
      const reviewedChanged =
        (patch.category_id !== undefined && patch.category_id !== product.category_id) ||
        (patch.condition !== undefined && patch.condition !== product.condition) ||
        (patch.universal_fit !== undefined && patch.universal_fit !== product.universal_fit) ||
        fitments !== null;
      const trusted = merchant.parts_approved_products >= PARTS_TRUST_THRESHOLD;
      const backToCral = !trusted && reviewedChanged && (product.status === "live" || product.status === "paused");
      if (backToCral) {
        patch.status = "pending";
        patch.submitted_at = new Date();
      }
      if (!Object.keys(patch).length && fitments === null) return product;

      const [next] = await trx<ProductRow>("parts_products")
        .where({ id: product.id, status: product.status })
        .update({ ...patch, updated_at: new Date() })
        .returning("*");
      if (!next) conflict("product_changed", "This product changed while you were editing. Reload and try again.");
      if (fitments !== null) await replaceFitments(trx, product.id, fitments);
      const keys = Object.keys(patch) as (keyof ProductRow)[];
      await audit(
        trx,
        userId,
        "parts_product.updated",
        product.id,
        ctx,
        Object.fromEntries(keys.map((k) => [k, product[k]])),
        { ...Object.fromEntries(keys.map((k) => [k, patch[k]])), ...(fitments !== null ? { fitments: fitments.length } : {}) },
      );
      return next;
    })
    .catch(rethrowSku);
  return serializeOne(row);
}

export async function deleteProduct(userId: string, productId: string, ctx: RequestContext) {
  const { product } = await requireOwnProduct(userId, productId);
  if (product.status !== "draft") {
    conflict("product_not_draft", "Only a draft can be deleted. Pause this product instead.");
  }
  const photos = await db<ProductPhotoRow>("parts_product_photos").where({ product_id: product.id }).select("storage_key");
  await db.transaction(async (trx) => {
    await audit(trx, userId, "parts_product.deleted", product.id, ctx, { title: product.title });
    await trx("parts_products").where({ id: product.id }).delete();
  });
  for (const p of photos) await productStorage().deleteObject(p.storage_key).catch(() => undefined);
}

// ---------------------------------------------------------------------
// Photos
// ---------------------------------------------------------------------

export interface ProductPhotoInput {
  file: { buffer: Buffer; originalname: string; mimetype: string; size: number };
}

async function photoCount(productId: string): Promise<number> {
  return Number((await db("parts_product_photos").where({ product_id: productId }).count<{ count: string }[]>("* as count"))[0]?.count ?? 0);
}

export async function uploadPhoto(userId: string, productId: string, input: ProductPhotoInput, ctx: RequestContext) {
  const { merchant, product } = await requireOwnProduct(userId, productId);
  if (product.status === "removed") conflict("product_removed", "CRAL took this product down, so it can't be changed.");
  if (!IMAGE_TYPES.includes(input.file.mimetype)) invalid("photo_must_be_image", "Photos must be JPEG, PNG or WebP.", "file");
  const count = await photoCount(product.id);
  if (count >= MAX_PRODUCT_PHOTOS) invalid("too_many_photos", `Up to ${MAX_PRODUCT_PHOTOS} photos. Remove one to add another.`, "file");

  const photoId = generateId("partsProductPhoto");
  const safeName = input.file.originalname.replace(/[^A-Za-z0-9_.-]/g, "_").slice(-100);
  const key = `merchant/${merchant.id}/parts/${product.id}/${photoId}-${safeName}`;
  await productStorage().putObject({ key, body: input.file.buffer, contentType: input.file.mimetype });
  try {
    await db.transaction(async (trx) => {
      await trx<ProductPhotoRow>("parts_product_photos").insert({
        id: photoId,
        product_id: product.id,
        merchant_id: merchant.id,
        storage_key: key,
        original_name: input.file.originalname,
        content_type: input.file.mimetype,
        size_bytes: input.file.size,
        position: count,
      });
      await audit(trx, userId, "parts_product.photo_added", product.id, ctx, undefined, { photo_id: photoId });
    });
  } catch (err) {
    await productStorage().deleteObject(key).catch(() => undefined);
    throw err;
  }
  return serializeOne(product);
}

export async function deletePhoto(userId: string, productId: string, photoId: string, ctx: RequestContext) {
  const { product } = await requireOwnProduct(userId, productId);
  if (product.status === "removed") conflict("product_removed", "CRAL took this product down, so it can't be changed.");
  const photo = await db<ProductPhotoRow>("parts_product_photos").where({ id: photoId, product_id: product.id }).first();
  if (!photo) notFound("photo_not_found", "That photo isn't on this product.");
  if (product.status !== "draft" && (await photoCount(product.id)) <= MIN_PRODUCT_PHOTOS) {
    invalid("photos_required", "Keep at least one photo. Add the new one first, then remove this one.");
  }
  await db.transaction(async (trx) => {
    await trx("parts_product_photos").where({ id: photo.id }).delete();
    await audit(trx, userId, "parts_product.photo_removed", product.id, ctx, { photo_id: photo.id });
  });
  await productStorage().deleteObject(photo.storage_key).catch(() => undefined);
  return serializeOne(product);
}

/** The bytes of one photo; `merchantId` scopes it to the owner, none means any (public/Ops callers check status). */
export async function readProductPhoto(productId: string, photoId: string, merchantId?: string) {
  const q = db<ProductPhotoRow>("parts_product_photos").where({ id: photoId, product_id: productId });
  if (merchantId) q.andWhere({ merchant_id: merchantId });
  const photo = await q.first();
  if (!photo) notFound("photo_not_found", "That photo isn't on this product.");
  const body = await productStorage()
    .getObject(photo.storage_key)
    .catch(() => {
      throw new ApiError({ status: 404, type: "not_found", code: "photo_bytes_missing", message: "That file is no longer stored." });
    });
  return { body, contentType: photo.content_type, originalName: photo.original_name };
}

export async function readOwnPhoto(userId: string, productId: string, photoId: string) {
  const { merchant } = await requireOwnProduct(userId, productId);
  return readProductPhoto(productId, photoId, merchant.id);
}

// ---------------------------------------------------------------------
// Submit / pause / resume
// ---------------------------------------------------------------------

export async function submitProduct(userId: string, productId: string, ctx: RequestContext) {
  const { merchant, product } = await requireOwnProduct(userId, productId);
  if (!SUBMITTABLE.includes(product.status)) conflict("product_not_submittable", "This product is already with CRAL or listed.");
  if (merchant.parts_paused_at) partsPaused(merchant);
  if (!merchant.approved_at) {
    conflict("merchant_not_approved", "CRAL is still checking your account. You can list products once it's approved.");
  }
  const outlet = await db<OutletRow>("outlets").where({ id: product.outlet_id }).first();
  if (!outlet || outlet.status !== "live") {
    invalid("outlet_not_live", "The shop this ships from isn't approved yet. CRAL visits it first.", "outlet_id");
  }
  await requireLeafCategory(db, product.category_id, product.condition);
  if ((await photoCount(product.id)) < MIN_PRODUCT_PHOTOS) invalid("photos_required", "Add at least one photo of the part.");
  const fitCount = Number(
    (await db("parts_product_fitments").where({ product_id: product.id }).count<{ count: string }[]>("* as count"))[0]?.count ?? 0,
  );
  if (!product.universal_fit && fitCount === 0) {
    invalid("fitment_required", "Add the cars it fits, or mark it as fitting any car.", "fitments");
  }

  const trusted = merchant.parts_approved_products >= PARTS_TRUST_THRESHOLD;
  // A trusted seller lists at once; otherwise Ops checks it (a reviewer who already had it gets it back).
  const next: ProductStatus = trusted ? "live" : product.status !== "draft" && product.review_assignee ? "review" : "pending";
  const now = new Date();
  const notificationIds: string[] = [];
  const row = await db.transaction(async (trx) => {
    const [updated] = await trx<ProductRow>("parts_products")
      .where({ id: product.id, status: product.status })
      .update({
        status: next,
        submitted_at: now,
        updated_at: now,
        ...(next === "live" ? { live_at: product.live_at ?? now, reviewer_note: null } : {}),
      })
      .returning("*");
    if (!updated) conflict("product_not_submittable", "This product changed while you were sending it. Reload and try again.");
    await audit(trx, userId, "parts_product.submitted", product.id, ctx, { status: product.status }, { status: next });
    if (next !== "live") {
      notificationIds.push(
        await notify(trx, {
          merchantId: merchant.id,
          category: "review",
          title: `${updated.title} is with CRAL`,
          body: "CRAL checks a new seller's first products before they go on sale. We'll tell you when it's decided.",
          ref: updated.title,
          subjectType: "parts_product",
          subjectId: updated.id,
        }),
      );
    }
    return updated;
  });
  if (notificationIds.length) await enqueueNotificationDelivery(merchant.id, notificationIds);
  return serializeOne(row);
}

async function setPause(userId: string, productId: string, ctx: RequestContext, pausing: boolean) {
  const { merchant, product } = await requireOwnProduct(userId, productId);
  if (!pausing && merchant.parts_paused_at) partsPaused(merchant);
  const from: ProductStatus = pausing ? "live" : "paused";
  const to: ProductStatus = pausing ? "paused" : "live";
  if (product.status !== from) {
    conflict(pausing ? "not_live" : "not_paused", pausing ? "Only a product on sale can be paused." : "This product isn't paused.");
  }
  const row = await db.transaction(async (trx) => {
    const [updated] = await trx<ProductRow>("parts_products")
      .where({ id: product.id, status: from })
      .update({ status: to, updated_at: new Date() })
      .returning("*");
    if (!updated) conflict(pausing ? "not_live" : "not_paused", "This product changed. Reload and try again.");
    await audit(trx, userId, pausing ? "parts_product.paused" : "parts_product.resumed", product.id, ctx, { status: from }, { status: to });
    return updated;
  });
  return serializeOne(row);
}

export const pauseProduct = (userId: string, productId: string, ctx: RequestContext) => setPause(userId, productId, ctx, true);
export const resumeProduct = (userId: string, productId: string, ctx: RequestContext) => setPause(userId, productId, ctx, false);

// ---------------------------------------------------------------------
// Stock
// ---------------------------------------------------------------------

/**
 * The seller adds or takes away stock, with a reason. One conditional
 * update: stock on hand never drops below what is reserved for open
 * checkouts, or below zero.
 */
export async function adjustStock(userId: string, productId: string, input: AdjustStockInput, ctx: RequestContext) {
  const { merchant, product } = await requireOwnProduct(userId, productId);
  if (product.status === "removed") conflict("product_removed", "CRAL took this product down, so it can't be changed.");
  const alerts: Array<{ merchantId: string; id: string }> = [];
  const row = await db.transaction(async (trx) => {
    const [updated] = await trx<ProductRow>("parts_products")
      .where({ id: product.id })
      .whereRaw("stock_on_hand + ? >= stock_reserved", [input.change])
      .whereRaw("stock_on_hand + ? >= 0", [input.change])
      .whereRaw("stock_on_hand + ? <= ?", [input.change, MAX_STOCK])
      .update({ stock_on_hand: trx.raw("stock_on_hand + ?", [input.change]), updated_at: new Date() })
      .returning("*");
    if (!updated) {
      invalid(
        "stock_below_reserved",
        "That takes stock below what's on hand or already held for customers paying now.",
        "change",
      );
    }
    await trx("parts_stock_movements").insert({
      id: generateId("stockMovement"),
      product_id: product.id,
      merchant_id: merchant.id,
      kind: "adjust",
      on_hand_change: input.change,
      reserved_change: 0,
      on_hand_after: updated.stock_on_hand,
      reserved_after: updated.stock_reserved,
      reason: input.reason,
      actor_type: "user",
      actor_id: userId,
    });
    await audit(
      trx,
      userId,
      "parts_product.stock_adjusted",
      product.id,
      ctx,
      { stock_on_hand: product.stock_on_hand },
      { stock_on_hand: updated.stock_on_hand, change: input.change, reason: input.reason },
    );
    alerts.push(...(await checkStockAlerts(trx, [product.id])));
    return updated;
  });
  for (const a of alerts) await enqueueNotificationDelivery(a.merchantId, [a.id]);
  return serializeOne(row);
}
