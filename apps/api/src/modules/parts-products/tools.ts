import type { Knex } from "knex";
import { z } from "zod";
import { ApiError } from "@cral/types";
import { db } from "../../db/client.js";
import { generateId } from "../../lib/ids.js";
import { writeAuditEntry } from "../../lib/audit.js";
import { nairobiMonthStartUtc } from "../../lib/dates.js";
import { enqueueNotificationDelivery } from "../../jobs/notification-delivery.js";
import { getOrCreateMerchant, type RequestContext } from "../merchant/service.js";
import type { OutletRow } from "../outlets/service.js";
import { checkStockAlerts } from "./stock-alerts.js";
import { MAX_STOCK, PART_CONDITIONS, SECOND_HAND, normalisePartNumber, type PartCondition } from "./schemas.js";

/**
 * A parts seller's overview and bulk CSV import (Phase 5 PT9,
 * docs/decisions/parts.md, "The merchant's products dashboard";
 * openapi/merchant-parts.yaml).
 *
 * **Overview:** every number is counted from real rows - take-home this
 * month from completed store orders, orders to send, open problems, stock
 * states, products by status, and best sellers by units sold in the last
 * 30 days (sale and return movements). Nothing estimated, nothing shown
 * that isn't counted. Shillings only, never the commission or its rate.
 *
 * **CSV import:** the file is read by the browser and sent as text in a
 * JSON body (at most 1 MB, 2,000 rows), so no file is stored and no upload
 * path is involved. Every row is checked first; `commit: false` returns
 * the preview with every row's errors, and `commit: true` applies all of
 * it in one transaction, or nothing if any row has an error. A row whose
 * SKU the seller already has updates that product's price and sets its
 * stock (a movement with the change); any other row creates a **draft**
 * (photos are added per product, then it is put on sale as usual).
 */

const MAX_BYTES = 1_000_000;
const MAX_ROWS = 2000;
const DAY = 24 * 60 * 60 * 1000;

export const ImportSchema = z.object({
  csv: z.string().max(MAX_BYTES, "The file is over 1 MB. Split it into smaller files."),
  commit: z.boolean().default(false),
});

const money = (amount: number) => ({ amount, currency: "KES" as const });

function invalid(code: string, message: string): never {
  throw new ApiError({ status: 422, type: "validation_error", code, message });
}

// ---------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------

export async function overview(userId: string) {
  const merchant = await getOrCreateMerchant(userId);
  const now = new Date();
  const monthStart = nairobiMonthStartUtc(now);
  const count = async (q: Knex.QueryBuilder) => Number(((await q.count<{ count: string }[]>("* as count"))[0] as { count?: string } | undefined)?.count ?? 0);
  const storeOrders = () => db("orders").where({ merchant_id: merchant.id }).whereNotNull("checkout_id");
  const [takeHome, toSend, problems, products, best] = await Promise.all([
    storeOrders().where({ status: "completed" }).where("completed_at", ">=", monthStart).sum<{ n: string | null }[]>({ n: "merchant_net_amount" }),
    count(storeOrders().whereIn("status", ["paid", "in_progress"])),
    count(storeOrders().where({ status: "problem" })),
    db("parts_products").where({ merchant_id: merchant.id }).select("status", "stock_on_hand", "stock_reserved", "low_stock_threshold") as Promise<
      { status: string; stock_on_hand: number; stock_reserved: number; low_stock_threshold: number }[]
    >,
    db("parts_stock_movements as m")
      .join("parts_products as p", "p.id", "m.product_id")
      .where("m.merchant_id", merchant.id)
      .whereIn("m.kind", ["sale", "return"])
      .where("m.created_at", ">=", new Date(now.getTime() - 30 * DAY))
      .groupBy("p.id", "p.title")
      .select("p.id", "p.title")
      .sum<{ id: string; title: string; n: string }[]>({ n: "m.on_hand_change" }),
  ]);
  const byStatus: Record<string, number> = {};
  let low = 0;
  let out = 0;
  for (const p of products) {
    byStatus[p.status] = (byStatus[p.status] ?? 0) + 1;
    if (p.status === "removed") continue;
    const a = Math.max(0, p.stock_on_hand - p.stock_reserved);
    if (a <= 0) out++;
    else if (a <= p.low_stock_threshold) low++;
  }
  return {
    take_home_this_month: money(Number(takeHome[0]?.n ?? 0)),
    orders_to_send: toSend,
    open_problems: problems,
    low_stock: low,
    out_of_stock: out,
    products_by_status: byStatus,
    best_sellers_30d: best
      .map((b) => ({ product_id: b.id, title: b.title, units: Math.max(0, -Number(b.n)) }))
      .filter((b) => b.units > 0)
      .sort((x, y) => y.units - x.units)
      .slice(0, 5),
  };
}

// ---------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------

/** RFC 4180-ish: commas, double-quoted fields with "" escapes, CRLF or LF. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((f) => f.trim() !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f.trim() !== "")) rows.push(row);
  return rows;
}

export const CSV_COLUMNS = [
  "sku",
  "title",
  "category",
  "condition",
  "price_kes",
  "stock",
  "brand",
  "description",
  "oem_numbers",
  "fits",
  "shop",
  "low_stock_threshold",
] as const;

interface Lookup {
  shops: OutletRow[];
  categories: { id: string; slug: string; name: string; parent_name: string | null; used_allowed: boolean; parent_id: string | null }[];
  models: { id: string; make_id: string; make: string; model: string }[];
  skus: Map<string, { id: string; stock_on_hand: number; stock_reserved: number; status: string; price_amount: number }>;
}

type Planned =
  | { kind: "create"; row: number; sku: string | null; title: string; data: Record<string, unknown>; fitments: { make_id: string; model_id: string; year_from: number; year_to: number }[]; stock: number }
  | { kind: "update"; row: number; sku: string; title: string; productId: string; price: number | null; stock: number | null; current: { stock_on_hand: number; stock_reserved: number; price_amount: number } };

const CONDITION_WORDS: Record<string, PartCondition> = {
  new_genuine: "new_genuine",
  genuine: "new_genuine",
  "new genuine": "new_genuine",
  new_aftermarket: "new_aftermarket",
  aftermarket: "new_aftermarket",
  "new aftermarket": "new_aftermarket",
  new: "new_aftermarket",
  used: "used",
  refurbished: "refurbished",
};

function findCategory(l: Lookup, raw: string) {
  const v = raw.trim().toLowerCase();
  if (!v) return undefined;
  const [parent, child] = v.includes(">") ? v.split(">").map((x) => x.trim()) : [null, v];
  return l.categories.find(
    (c) => c.parent_id !== null && (c.slug === v || (c.name.toLowerCase() === child && (!parent || (c.parent_name ?? "").toLowerCase() === parent))),
  );
}

/** "Toyota|Fielder|2007-2012; Toyota|Axio|2006-2012", or "universal". */
function parseFits(l: Lookup, raw: string): { universal: boolean; fitments: { make_id: string; model_id: string; year_from: number; year_to: number }[]; error?: string } {
  const v = raw.trim();
  if (!v) return { universal: false, fitments: [] };
  if (v.toLowerCase() === "universal" || v.toLowerCase() === "any") return { universal: true, fitments: [] };
  const fitments: { make_id: string; model_id: string; year_from: number; year_to: number }[] = [];
  for (const part of v.split(";").map((x) => x.trim()).filter(Boolean)) {
    const [make, model, years] = part.split("|").map((x) => x.trim());
    const m = l.models.find((x) => x.make.toLowerCase() === (make ?? "").toLowerCase() && x.model.toLowerCase() === (model ?? "").toLowerCase());
    if (!m) return { universal: false, fitments, error: `"${make ?? ""} ${model ?? ""}" isn't on CRAL's make and model list` };
    const match = /^(\d{4})\s*-\s*(\d{4})$/.exec(years ?? "") ?? /^(\d{4})$/.exec(years ?? "");
    if (!match) return { universal: false, fitments, error: `give the years for ${m.make} ${m.model} as 2007-2012` };
    const from = Number(match[1]);
    const to = Number(match[2] ?? match[1]);
    if (from < 1950 || to < from || to > new Date().getFullYear() + 1) return { universal: false, fitments, error: `the years for ${m.make} ${m.model} look wrong` };
    fitments.push({ make_id: m.make_id, model_id: m.id, year_from: from, year_to: to });
  }
  return { universal: false, fitments };
}

async function lookups(merchantId: string): Promise<Lookup> {
  const [shops, categories, models, products] = await Promise.all([
    db<OutletRow>("outlets").where({ merchant_id: merchantId, kind: "parts" }),
    db("part_categories as c")
      .leftJoin("part_categories as p", "p.id", "c.parent_id")
      .where("c.status", "active")
      .select("c.id", "c.slug", "c.name", "c.parent_id", "c.used_allowed", "p.name as parent_name") as Promise<Lookup["categories"]>,
    db("vehicle_models as vm")
      .join("vehicle_makes as mk", "mk.id", "vm.make_id")
      .where({ "vm.status": "active", "mk.status": "active" })
      .select("vm.id", "vm.make_id", "mk.name as make", "vm.name as model") as Promise<Lookup["models"]>,
    db("parts_products").where({ merchant_id: merchantId }).whereNotNull("sku").select("id", "sku", "stock_on_hand", "stock_reserved", "status", "price_amount") as Promise<
      { id: string; sku: string; stock_on_hand: number; stock_reserved: number; status: string; price_amount: number }[]
    >,
  ]);
  return { shops, categories, models, skus: new Map(products.map((p) => [p.sku.toLowerCase(), p])) };
}

function plan(rows: string[][], l: Lookup) {
  const header = (rows[0] ?? []).map((h) => h.trim().toLowerCase());
  const col = (name: (typeof CSV_COLUMNS)[number]) => header.indexOf(name);
  if (col("title") < 0 && col("sku") < 0) invalid("csv_header", `The first line must name the columns: ${CSV_COLUMNS.join(", ")}.`);
  const body = rows.slice(1);
  if (body.length > MAX_ROWS) invalid("csv_too_long", `Up to ${MAX_ROWS} rows a file. Split it into smaller files.`);
  const planned: Planned[] = [];
  const report: { row: number; action: "create" | "update" | "error"; sku: string | null; title: string; errors: string[] }[] = [];
  const seen = new Set<string>();
  body.forEach((r, i) => {
    const rowNo = i + 2;
    const get = (name: (typeof CSV_COLUMNS)[number]) => (col(name) >= 0 ? (r[col(name)] ?? "").trim() : "");
    const errors: string[] = [];
    const sku = get("sku") || null;
    if (sku) {
      if (seen.has(sku.toLowerCase())) errors.push("this SKU is on an earlier row too");
      seen.add(sku.toLowerCase());
    }
    const priceRaw = get("price_kes").replace(/[, ]/g, "");
    const price = priceRaw ? Math.round(Number(priceRaw) * 100) : null;
    if (priceRaw && (!Number.isFinite(price) || price === null || price < 1000 || price > 500_000_000)) errors.push("price_kes must be a number of shillings, at least 10");
    const stockRaw = get("stock").replace(/[, ]/g, "");
    const stock = stockRaw ? Number(stockRaw) : null;
    if (stockRaw && (!Number.isInteger(stock) || stock === null || stock < 0 || stock > MAX_STOCK)) errors.push("stock must be a whole number, 0 or more");
    const existing = sku ? l.skus.get(sku.toLowerCase()) : undefined;
    const title = get("title");

    if (existing) {
      if (existing.status === "removed") errors.push("CRAL took this product down; it can't be changed");
      if (price === null && stock === null) errors.push("give a new price_kes or stock to update it");
      if (stock !== null && stock < existing.stock_reserved) errors.push(`stock can't go below the ${existing.stock_reserved} held for customers paying now`);
      report.push({ row: rowNo, action: errors.length ? "error" : "update", sku, title: title || sku!, errors });
      if (!errors.length) {
        planned.push({ kind: "update", row: rowNo, sku: sku!, title: title || sku!, productId: existing.id, price, stock, current: existing });
      }
      return;
    }

    if (title.length < 3) errors.push("title is needed (3 characters or more)");
    const category = findCategory(l, get("category"));
    if (!category) errors.push('category must be a sub-category on CRAL\'s list, like "Brakes > Brake pads"');
    const condition = CONDITION_WORDS[get("condition").toLowerCase()];
    if (!condition) errors.push(`condition must be one of ${PART_CONDITIONS.join(", ")}`);
    if (category && condition && !category.used_allowed && SECOND_HAND.includes(condition)) errors.push(`CRAL only lists new parts in ${category.name}`);
    if (price === null) errors.push("price_kes is needed");
    const description = get("description");
    if (description.length < 10) errors.push("description is needed (10 characters or more)");
    const shopName = get("shop");
    const shop = shopName ? l.shops.find((s) => s.name.toLowerCase() === shopName.toLowerCase()) : l.shops.length === 1 ? l.shops[0] : undefined;
    if (!shop) errors.push(l.shops.length ? 'shop must name one of your parts shops (needed when you have more than one)' : "add your parts shop under Premises first");
    const fits = parseFits(l, get("fits"));
    if (fits.error) errors.push(`fits: ${fits.error}`);
    const thresholdRaw = get("low_stock_threshold");
    const threshold = thresholdRaw ? Number(thresholdRaw) : 2;
    if (!Number.isInteger(threshold) || threshold < 0) errors.push("low_stock_threshold must be a whole number");
    report.push({ row: rowNo, action: errors.length ? "error" : "create", sku, title, errors });
    if (!errors.length) {
      planned.push({
        kind: "create",
        row: rowNo,
        sku,
        title,
        stock: stock ?? 0,
        fitments: fits.fitments,
        data: {
          outlet_id: shop!.id,
          category_id: category!.id,
          title: title.slice(0, 120),
          brand: get("brand").slice(0, 60) || null,
          description: description.slice(0, 4000),
          condition: condition!,
          price_amount: price!,
          price_currency: "KES",
          sku,
          oem_numbers: [...new Set(get("oem_numbers").split(";").map(normalisePartNumber).filter(Boolean))].slice(0, 10),
          universal_fit: fits.universal,
          low_stock_threshold: threshold,
        },
      });
    }
  });
  return { report, planned };
}

export async function importCsv(userId: string, input: { csv: string; commit: boolean }, ctx: RequestContext) {
  const merchant = await getOrCreateMerchant(userId);
  const rows = parseCsv(input.csv);
  if (rows.length < 2) invalid("csv_empty", "The file has no rows under the header line.");
  const l = await lookups(merchant.id);
  const { report, planned } = plan(rows, l);
  const counts = {
    create: report.filter((r) => r.action === "create").length,
    update: report.filter((r) => r.action === "update").length,
    error: report.filter((r) => r.action === "error").length,
  };
  if (!input.commit) return { committed: false, counts, rows: report };
  if (counts.error) invalid("csv_has_errors", `Fix the ${counts.error} row${counts.error === 1 ? "" : "s"} with errors first; nothing was saved.`);

  const alerts: Array<{ merchantId: string; id: string }> = [];
  await db.transaction(async (trx) => {
    const touched: string[] = [];
    for (const p of planned) {
      if (p.kind === "create") {
        const id = generateId("partsProduct");
        await trx("parts_products").insert({ id, merchant_id: merchant.id, status: "draft", stock_on_hand: p.stock, ...p.data });
        if (p.fitments.length) {
          await trx("parts_product_fitments").insert(p.fitments.map((f) => ({ id: generateId("partsFitment"), product_id: id, ...f })));
        }
        if (p.stock > 0) {
          await trx("parts_stock_movements").insert({
            id: generateId("stockMovement"),
            product_id: id,
            merchant_id: merchant.id,
            kind: "adjust",
            on_hand_change: p.stock,
            reserved_change: 0,
            on_hand_after: p.stock,
            reserved_after: 0,
            reason: "Opening stock (CSV import)",
            actor_type: "user",
            actor_id: userId,
          });
        }
        continue;
      }
      const patch: Record<string, unknown> = { updated_at: new Date() };
      if (p.price !== null) patch.price_amount = p.price;
      if (p.stock !== null) patch.stock_on_hand = p.stock;
      const [row] = (await trx("parts_products")
        .where({ id: p.productId })
        .whereNot("status", "removed")
        .whereRaw("? >= stock_reserved", [p.stock ?? p.current.stock_on_hand])
        .update(patch)
        .returning(["stock_on_hand", "stock_reserved"])) as { stock_on_hand: number; stock_reserved: number }[];
      if (!row) invalid("csv_stale", `Row ${p.row}: ${p.sku} changed while you were importing. Preview again.`);
      const change = p.stock !== null ? p.stock - p.current.stock_on_hand : 0;
      if (change !== 0) {
        await trx("parts_stock_movements").insert({
          id: generateId("stockMovement"),
          product_id: p.productId,
          merchant_id: merchant.id,
          kind: "adjust",
          on_hand_change: change,
          reserved_change: 0,
          on_hand_after: row.stock_on_hand,
          reserved_after: row.stock_reserved,
          reason: "CSV import",
          actor_type: "user",
          actor_id: userId,
        });
      }
      touched.push(p.productId);
    }
    alerts.push(...(await checkStockAlerts(trx, touched)));
    await writeAuditEntry(trx, {
      actorId: userId,
      actorType: "user",
      action: "parts_product.csv_imported",
      entityType: "merchant",
      entityId: merchant.id,
      after: counts,
      requestId: ctx.requestId,
      ip: ctx.ip,
    });
  });
  for (const a of alerts) await enqueueNotificationDelivery(a.merchantId, [a.id]);
  return { committed: true, counts, rows: report };
}
