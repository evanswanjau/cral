import { ApiError } from "@cral/types";
import { db } from "../../db/client.js";
import { writeAuditEntry } from "../../lib/audit.js";
import { applyCursor, toPaginatedResult } from "../../lib/pagination.js";
import { countsFor, likeOf, merchantIdsLike, pageWithCounts } from "../../lib/list-page.js";

import { countWaiting, type InboxCount } from "../../lib/inbox-count.js";
import { notify } from "../../lib/notifications.js";
import { enqueueNotificationDelivery } from "../../jobs/notification-delivery.js";
import { merchantDisplayName } from "../../lib/merchant-display.js";
import { commissionRateFor } from "../../lib/commission.js";
import {
  checklistSnapshot,
  flaggedItems,
  getPartsChecklistDefinition,
  loadRows,
  mergeChecklist,
  toBlock,
  unanswered,
  upsertCheck,
  type CheckResult,
  type ChecklistDocContext,
} from "../../lib/review-checklist.js";
import {
  availableOf,
  categoryViews,
  productFitments,
  productPhotos,
  readProductPhoto,
  type ProductPhotoRow,
  type ProductRow,
} from "../parts-products/service.js";
import { MIN_PRODUCT_PHOTOS, type ProductStatus } from "../parts-products/schemas.js";
import type { MerchantRow } from "../merchant/db-types.js";
import type { OutletRow } from "../outlets/service.js";
import type { AdminContextInput } from "../admin-vehicles/service.js";

/**
 * Ops moderation of parts products (Phase 5 PT5, docs/decisions/parts.md,
 * openapi/admin-parts.yaml): the review queue for a seller's first 20
 * products, customer reports, takedowns and pausing a seller's parts.
 * Checklist-first on `lib/review-checklist.ts`, shaped like the sale-
 * listing review. Ops sees the commission; the merchant never does.
 */

const DECIDABLE: ProductStatus[] = ["pending", "review"];
/** Statuses a takedown can act on (anything not already final or a draft). */
const REMOVABLE: ProductStatus[] = ["pending", "review", "action", "rejected", "live", "paused"];

const FILTER_STATUSES: Record<string, ProductStatus[]> = {
  open: ["pending", "review"],
  changes_sent: ["action"],
  live: ["live", "paused"],
  rejected: ["rejected"],
  removed: ["removed"],
  all: ["pending", "review", "action", "rejected", "live", "paused", "removed"],
};
export const PARTS_QUEUE_FILTERS = Object.keys(FILTER_STATUSES);

/** Ops Inbox (O1): submitted parts waiting on a reviewer (the queue's `open` filter, as the list pages it), and the longest wait. */
export function countOpenParts(): Promise<InboxCount> {
  return countWaiting(db("parts_products").whereIn("status", FILTER_STATUSES.open!).whereNotNull("submitted_at"), "submitted_at");
}
export const PARTS_REPORT_FILTERS = ["open", "handled", "all"] as const;
/** The statuses each reports filter reads; the list's rows, its total and the Inbox count all use this one map. */
export const PARTS_REPORT_STATUSES: Record<(typeof PARTS_REPORT_FILTERS)[number], readonly string[]> = {
  open: ["open"],
  handled: ["dismissed", "actioned"],
  all: ["open", "dismissed", "actioned"],
};

/**
 * Ops Inbox (O2e): parts reports waiting on a reviewer (the reports list's
 * `open` filter), and the oldest report. Each report row counts.
 */
export function countOpenPartsReports(): Promise<InboxCount> {
  return countWaiting(db("parts_product_reports").whereIn("status", PARTS_REPORT_STATUSES.open), "created_at");
}

function invalid(code: string, message: string, field?: string): never {
  throw new ApiError({ status: 422, type: "validation_error", code, message, ...(field ? { field } : {}) });
}
function conflict(code: string, message: string): never {
  throw new ApiError({ status: 409, type: "conflict", code, message });
}
function notInReview(): never {
  conflict("product_not_in_review", "This product isn't waiting for a decision any more. Reload the case.");
}

async function adminNames(ids: (string | null)[]): Promise<Map<string, string>> {
  const want = [...new Set(ids.filter((x): x is string => !!x))];
  if (!want.length) return new Map();
  const rows = await db<{ id: string; full_name: string }>("admin_users").whereIn("id", want).select("id", "full_name");
  return new Map(rows.map((a) => [a.id, a.full_name]));
}

async function openReportCounts(productIds: string[]): Promise<Map<string, number>> {
  if (!productIds.length) return new Map();
  const rows = await db("parts_product_reports")
    .whereIn("product_id", productIds)
    .andWhere({ status: "open" })
    .groupBy("product_id")
    .select("product_id")
    .count<{ product_id: string; count: string }[]>("* as count");
  return new Map(rows.map((r) => [r.product_id, Number(r.count)]));
}

async function requireCase(productId: string): Promise<{ product: ProductRow; merchant: MerchantRow }> {
  const product = await db<ProductRow>("parts_products").where({ id: productId }).first();
  if (!product || product.status === "draft") {
    throw new ApiError({ status: 404, type: "not_found", code: "review_case_not_found", message: "No review case for that product." });
  }
  const merchant = await db<MerchantRow>("merchants").where({ id: product.merchant_id }).first();
  if (!merchant) throw new Error(`parts product ${productId} has no merchant row`);
  return { product, merchant };
}

// ---------------------------------------------------------------------
// Checklist
// ---------------------------------------------------------------------

/** Every answer goes stale on a new submission; photo answers also when a newer photo arrives. */
function contextFor(product: ProductRow, photos: ProductPhotoRow[]): ChecklistDocContext {
  const uploadedAt = new Map<string, Date>();
  const bump = (key: string, d: Date | null) => {
    if (!d) return;
    const prev = uploadedAt.get(key);
    if (!prev || d > prev) uploadedAt.set(key, d);
  };
  bump("photos", product.submitted_at);
  for (const p of photos) bump("photos", p.created_at);
  return { uploadedAt, rejected: new Set() };
}

async function partsChecklist(product: ProductRow, photos: ProductPhotoRow[]) {
  const [def, rows] = await Promise.all([getPartsChecklistDefinition(), loadRows("parts_product_review_checks", "product_id", product.id)]);
  // Listing items have no document; a resubmission re-opens them too.
  const merged = mergeChecklist(def, rows, contextFor(product, photos)).map((m) => {
    const row = rows.get(m.id);
    const stale = !m.document && row && row.result !== "pending" && product.submitted_at && row.checked_at && row.checked_at < product.submitted_at;
    return stale ? { ...m, result: "pending" as CheckResult, note: null } : m;
  });
  return { merged, block: toBlock(merged) };
}

// ---------------------------------------------------------------------
// Queue
// ---------------------------------------------------------------------

const PART_SORTS = { submitted: "submitted_at", price: "price_amount", title: "title" } as const;

export async function listPartsQueue(query: { filter: string; cursor?: string | undefined; limit: number; q?: string | undefined; sort?: "submitted" | "price" | "title" | undefined; dir?: "asc" | "desc" | undefined }) {
  const statuses = FILTER_STATUSES[query.filter] ?? FILTER_STATUSES.open!;
  let wide = db<ProductRow>("parts_products").whereNotNull("submitted_at");
  if (query.q) {
    const like = likeOf(query.q);
    wide = wide.where((w) => w.whereILike("title", like).orWhereILike("brand", like).orWhereILike("sku", like).orWhereIn("merchant_id", merchantIdsLike(like)));
  }
  const paged = await pageWithCounts<ProductRow>(wide, wide.clone().whereIn("status", statuses), {
    sortColumn: PART_SORTS[query.sort ?? "submitted"],
    direction: query.dir ?? "asc",
    limit: query.limit,
    cursor: query.cursor,
  });
  const total = paged.total;
  const counts = countsFor(paged.perStatus, FILTER_STATUSES);
  const merchants = paged.data.length ? await db<MerchantRow>("merchants").whereIn("id", [...new Set(paged.data.map((p) => p.merchant_id))]) : [];
  const names = await adminNames(paged.data.map((p) => p.review_assignee));
  const reports = await openReportCounts(paged.data.map((p) => p.id));
  const cats = await categoryViews(paged.data.map((p) => p.category_id));
  return {
    data: paged.data.map((p) => {
      const m = merchants.find((x) => x.id === p.merchant_id);
      const c = cats.get(p.category_id);
      return {
        id: p.id,
        title: p.title,
        category: c ? [c.parent_name, c.name].filter(Boolean).join(" › ") : "",
        condition: p.condition,
        price: { amount: p.price_amount, currency: "KES" as const },
        status: p.status,
        merchant_id: p.merchant_id,
        merchant_name: m ? merchantDisplayName(m) : "",
        merchant_approved_products: m?.parts_approved_products ?? 0,
        assignee_name: p.review_assignee ? (names.get(p.review_assignee) ?? null) : null,
        open_reports: reports.get(p.id) ?? 0,
        submitted_at: p.submitted_at ? p.submitted_at.toISOString() : null,
      };
    }),
    next_cursor: paged.next_cursor,
    has_more: paged.has_more,
    total,
    counts,
  };
}

// ---------------------------------------------------------------------
// Case
// ---------------------------------------------------------------------

async function serializeCase(product: ProductRow, merchant: MerchantRow) {
  const photos = (await productPhotos([product.id])).get(product.id) ?? [];
  const fitments = (await productFitments([product.id])).get(product.id) ?? [];
  const category = (await categoryViews([product.category_id])).get(product.category_id) ?? null;
  const outlet = await db<OutletRow>("outlets").where({ id: product.outlet_id }).first();
  const { block } = await partsChecklist(product, photos);
  const names = await adminNames([product.review_assignee, merchant.parts_paused_by]);
  const reports = await openReportCounts([product.id]);
  const rate = await commissionRateFor("parts");
  const history = (await db("parts_products")
    .where({ merchant_id: merchant.id, status: "removed" })
    .count<{ count: string }[]>("* as count"))[0];
  return {
    id: product.id,
    title: product.title,
    brand: product.brand,
    description: product.description,
    condition: product.condition,
    price: { amount: product.price_amount, currency: "KES" as const },
    // Ops only: the commission at today's parts rate.
    commission: { amount: Math.round(product.price_amount * rate), currency: "KES" as const },
    sku: product.sku,
    oem_numbers: product.oem_numbers ?? [],
    universal_fit: product.universal_fit,
    fitments,
    category,
    outlet: outlet
      ? { id: outlet.id, name: outlet.name, county: outlet.county, status: outlet.status, visited_on: outlet.visited_on ? String(outlet.visited_on).slice(0, 10) : null }
      : null,
    stock: { on_hand: product.stock_on_hand, reserved: product.stock_reserved, available: availableOf(product) },
    status: product.status,
    ops_paused: product.ops_paused,
    reviewer_note: product.reviewer_note,
    photos: photos.map((p) => ({ id: p.id, original_name: p.original_name, content_type: p.content_type, created_at: p.created_at.toISOString() })),
    submitted_at: product.submitted_at ? product.submitted_at.toISOString() : null,
    live_at: product.live_at ? product.live_at.toISOString() : null,
    assignee: product.review_assignee ? { id: product.review_assignee, name: names.get(product.review_assignee) ?? "" } : null,
    merchant: {
      id: merchant.id,
      name: merchantDisplayName(merchant),
      approved: merchant.approved_at !== null,
      parts_approved_products: merchant.parts_approved_products,
      parts_taken_down: Number(history?.count ?? 0),
      parts_paused: merchant.parts_paused_at
        ? {
            at: merchant.parts_paused_at.toISOString(),
            note: merchant.parts_paused_note,
            by: merchant.parts_paused_by ? (names.get(merchant.parts_paused_by) ?? null) : null,
          }
        : null,
    },
    open_reports: reports.get(product.id) ?? 0,
    checklist: block,
  };
}

export async function getPartsCase(productId: string) {
  const { product, merchant } = await requireCase(productId);
  return serializeCase(product, merchant);
}

export async function readCasePhoto(productId: string, photoId: string) {
  await requireCase(productId);
  return readProductPhoto(productId, photoId);
}

/** `force` ("Assign to me") takes the case from anyone; working a case claims only an unassigned or pending one. */
async function claim(product: ProductRow, admin: AdminContextInput, force: boolean): Promise<ProductRow> {
  if (!DECIDABLE.includes(product.status)) return product;
  if (!force && product.status !== "pending" && product.review_assignee !== null) return product;
  const assignee = force ? admin.adminId : (product.review_assignee ?? admin.adminId);
  if (assignee === product.review_assignee && product.status === "review") return product;
  return db.transaction(async (trx) => {
    const [row] = await trx<ProductRow>("parts_products")
      .where({ id: product.id, status: product.status })
      .update({ review_assignee: assignee, status: "review", updated_at: new Date() })
      .returning("*");
    if (!row) notInReview();
    await writeAuditEntry(trx, {
      actorId: admin.adminId,
      actorType: "admin",
      action: "parts_product.assigned",
      entityType: "parts_product",
      entityId: product.id,
      before: { status: product.status, review_assignee: product.review_assignee },
      after: { status: "review", review_assignee: assignee },
      requestId: admin.requestId,
      ip: admin.ip,
    });
    return row;
  });
}

export async function assignPartsCase(productId: string, admin: AdminContextInput) {
  const { product, merchant } = await requireCase(productId);
  if (!DECIDABLE.includes(product.status)) notInReview();
  return serializeCase(await claim(product, admin, true), merchant);
}

export async function setPartsCheck(
  productId: string,
  input: { item_id: string; result: CheckResult; note?: string | null | undefined },
  admin: AdminContextInput,
) {
  const { product: found, merchant } = await requireCase(productId);
  if (!DECIDABLE.includes(found.status)) notInReview();
  const def = await getPartsChecklistDefinition();
  if (!def.some((it) => it.id === input.item_id)) invalid("unknown_checklist_item", `No checklist item "${input.item_id}".`, "item_id");
  const product = await claim(found, admin, false);
  const note = input.note?.trim() || null;
  await db.transaction(async (trx) => {
    await upsertCheck("parts_product_review_checks", { product_id: product.id }, input.item_id, input.result, note, admin.adminId, trx);
    await writeAuditEntry(trx, {
      actorId: admin.adminId,
      actorType: "admin",
      action: "parts_product.check_answered",
      entityType: "parts_product",
      entityId: product.id,
      after: { item_id: input.item_id, result: input.result, note },
      requestId: admin.requestId,
      ip: admin.ip,
    });
  });
  const fresh = await db<ProductRow>("parts_products").where({ id: product.id }).first();
  return serializeCase(fresh!, merchant);
}

// ---------------------------------------------------------------------
// Decision
// ---------------------------------------------------------------------

export type PartsAction = "approve" | "request_changes" | "reject";

export async function decidePartsCase(productId: string, action: PartsAction, note: string | null, admin: AdminContextInput) {
  const { product, merchant } = await requireCase(productId);
  if (!DECIDABLE.includes(product.status)) notInReview();
  const text = note?.trim() ?? "";
  if (action !== "approve" && !text) invalid("reason_required", "Write what the merchant should read.", "note");

  const photos = (await productPhotos([product.id])).get(product.id) ?? [];
  const { merged } = await partsChecklist(product, photos);
  const open = unanswered(merged);
  if (open.length) invalid("checklist_incomplete", `Answer every check first - still open: ${open.map((m) => m.label).join(", ")}.`);
  if (action === "approve") {
    if (flaggedItems(merged).length) invalid("checklist_flagged", "Flagged checks can't be approved. Request changes or reject instead.");
    if (merchant.approved_at === null) invalid("merchant_not_approved", "Approve the merchant's account before its products.");
    if (merchant.parts_paused_at) invalid("parts_paused", "This seller's parts are paused. Lift the pause first.");
    if (photos.length < MIN_PRODUCT_PHOTOS) invalid("photos_required", "A product needs at least one photo.");
  }

  const status: ProductStatus = action === "approve" ? "live" : action === "request_changes" ? "action" : "rejected";
  const now = new Date();
  const firstApproval = action === "approve" && product.first_approved_at === null;
  const notificationIds: string[] = [];
  const updated = await db.transaction(async (trx) => {
    const [row] = await trx<ProductRow>("parts_products")
      .where({ id: product.id })
      .whereIn("status", DECIDABLE)
      .update({
        status,
        reviewer_note: action === "approve" ? null : text,
        review_assignee: admin.adminId,
        decided_at: now,
        ...(action === "approve" ? { live_at: product.live_at ?? now } : {}),
        ...(firstApproval ? { first_approved_at: now } : {}),
        updated_at: now,
      })
      .returning("*");
    if (!row) notInReview();
    // Each product counts once toward the 20-rule, on its first approval.
    if (firstApproval) await trx("merchants").where({ id: merchant.id }).increment("parts_approved_products", 1);
    await writeAuditEntry(trx, {
      actorId: admin.adminId,
      actorType: "admin",
      action: action === "approve" ? "parts_product.approved" : action === "request_changes" ? "parts_product.changes_requested" : "parts_product.rejected",
      entityType: "parts_product",
      entityId: product.id,
      before: { status: product.status },
      after: { status, note: action === "approve" ? null : text, checklist: checklistSnapshot(merged) },
      requestId: admin.requestId,
      ip: admin.ip,
    });
    notificationIds.push(
      await notify(trx, {
        merchantId: merchant.id,
        category: "review",
        title:
          action === "approve" ? `${row.title} is on sale` : action === "request_changes" ? `${row.title} needs a change` : `${row.title} was not approved`,
        body: action === "approve" ? "CRAL checked it. Customers can now find and buy it." : text,
        ref: row.title,
        subjectType: "parts_product",
        subjectId: row.id,
      }),
    );
    return row;
  });
  await enqueueNotificationDelivery(merchant.id, notificationIds);
  const fresh = await db<MerchantRow>("merchants").where({ id: merchant.id }).first();
  return serializeCase(updated, fresh ?? merchant);
}

// ---------------------------------------------------------------------
// Takedown
// ---------------------------------------------------------------------

/**
 * Takes a product down for good (`removed`): the seller can't edit or
 * relist it. Closes every open report on it as actioned. Orders already
 * placed are not touched (PT7/PT8 settle those).
 */
export async function takeDownProduct(productId: string, note: string, admin: AdminContextInput, reportIds: string[] = []) {
  const { product, merchant } = await requireCase(productId);
  const text = note.trim();
  if (!text) invalid("reason_required", "Write what the merchant should read.", "note");
  if (!REMOVABLE.includes(product.status)) conflict("product_not_removable", "This product is already taken down.");
  const now = new Date();
  const notificationIds: string[] = [];
  const updated = await db.transaction(async (trx) => {
    const [row] = await trx<ProductRow>("parts_products")
      .where({ id: product.id })
      .whereIn("status", REMOVABLE)
      .update({ status: "removed", reviewer_note: text, decided_at: now, ops_paused: false, updated_at: now })
      .returning("*");
    if (!row) conflict("product_not_removable", "This product changed. Reload and try again.");
    const closed = (await trx("parts_product_reports")
      .where({ product_id: product.id, status: "open" })
      .update({ status: "actioned", handled_by: admin.adminId, handled_at: now, handled_note: text, updated_at: now })
      .returning("id")) as { id: string }[];
    await writeAuditEntry(trx, {
      actorId: admin.adminId,
      actorType: "admin",
      action: "parts_product.taken_down",
      entityType: "parts_product",
      entityId: product.id,
      before: { status: product.status },
      after: { status: "removed", note: text, report_ids: [...new Set([...reportIds, ...closed.map((c) => c.id)])] },
      requestId: admin.requestId,
      ip: admin.ip,
    });
    notificationIds.push(
      await notify(trx, {
        merchantId: merchant.id,
        category: "review",
        title: `${row.title} was taken down by CRAL`,
        body: text,
        ref: row.title,
        subjectType: "parts_product",
        subjectId: row.id,
      }),
    );
    return row;
  });
  await enqueueNotificationDelivery(merchant.id, notificationIds);
  return serializeCase(updated, merchant);
}

// ---------------------------------------------------------------------
// Pausing a seller's parts
// ---------------------------------------------------------------------

/**
 * "Pause this seller's parts": every live product goes `paused` with
 * `ops_paused`, and the seller can't submit or resume while it lasts.
 * Lifting it puts exactly those products back on sale (not ones the seller
 * paused themselves).
 */
export async function pauseMerchantParts(merchantId: string, note: string, admin: AdminContextInput) {
  const text = note.trim();
  if (!text) invalid("reason_required", "Write what the merchant should read.", "note");
  const merchant = await db<MerchantRow>("merchants").where({ id: merchantId }).first();
  if (!merchant) throw new ApiError({ status: 404, type: "not_found", code: "merchant_not_found", message: "No such merchant." });
  if (merchant.parts_paused_at) conflict("parts_already_paused", "This seller's parts are already paused.");
  const now = new Date();
  const notificationIds: string[] = [];
  let count = 0;
  await db.transaction(async (trx) => {
    const n = await trx("merchants")
      .where({ id: merchant.id })
      .whereNull("parts_paused_at")
      .update({ parts_paused_at: now, parts_paused_note: text, parts_paused_by: admin.adminId, updated_at: now });
    if (!n) conflict("parts_already_paused", "This seller's parts are already paused.");
    const paused = (await trx("parts_products")
      .where({ merchant_id: merchant.id, status: "live" })
      .update({ status: "paused", ops_paused: true, updated_at: now })
      .returning("id")) as { id: string }[];
    count = paused.length;
    await writeAuditEntry(trx, {
      actorId: admin.adminId,
      actorType: "admin",
      action: "merchant.parts_paused",
      entityType: "merchant",
      entityId: merchant.id,
      after: { note: text, products: paused.map((p) => p.id) },
      requestId: admin.requestId,
      ip: admin.ip,
    });
    notificationIds.push(
      await notify(trx, {
        merchantId: merchant.id,
        category: "review",
        title: "CRAL has paused your parts listings",
        body: text,
        ref: "Parts",
        subjectType: "merchant",
        subjectId: merchant.id,
      }),
    );
  });
  await enqueueNotificationDelivery(merchant.id, notificationIds);
  return { merchant_id: merchant.id, parts_paused: true, products_paused: count };
}

export async function resumeMerchantParts(merchantId: string, admin: AdminContextInput) {
  const merchant = await db<MerchantRow>("merchants").where({ id: merchantId }).first();
  if (!merchant) throw new ApiError({ status: 404, type: "not_found", code: "merchant_not_found", message: "No such merchant." });
  if (!merchant.parts_paused_at) conflict("parts_not_paused", "This seller's parts aren't paused.");
  const now = new Date();
  const notificationIds: string[] = [];
  let count = 0;
  await db.transaction(async (trx) => {
    const n = await trx("merchants")
      .where({ id: merchant.id })
      .whereNotNull("parts_paused_at")
      .update({ parts_paused_at: null, parts_paused_note: null, parts_paused_by: null, updated_at: now });
    if (!n) conflict("parts_not_paused", "This seller's parts aren't paused.");
    const resumed = (await trx("parts_products")
      .where({ merchant_id: merchant.id, status: "paused", ops_paused: true })
      .update({ status: "live", ops_paused: false, updated_at: now })
      .returning("id")) as { id: string }[];
    count = resumed.length;
    await writeAuditEntry(trx, {
      actorId: admin.adminId,
      actorType: "admin",
      action: "merchant.parts_resumed",
      entityType: "merchant",
      entityId: merchant.id,
      before: { note: merchant.parts_paused_note },
      after: { products: resumed.map((p) => p.id) },
      requestId: admin.requestId,
      ip: admin.ip,
    });
    notificationIds.push(
      await notify(trx, {
        merchantId: merchant.id,
        category: "review",
        title: "Your parts listings are back on",
        body: "CRAL lifted the pause. The products it paused are on sale again.",
        ref: "Parts",
        subjectType: "merchant",
        subjectId: merchant.id,
      }),
    );
  });
  await enqueueNotificationDelivery(merchant.id, notificationIds);
  return { merchant_id: merchant.id, parts_paused: false, products_resumed: count };
}

// ---------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------

export interface PartsReportRow {
  id: string;
  product_id: string;
  user_id: string | null;
  reason: string;
  details: string | null;
  status: "open" | "dismissed" | "actioned";
  handled_by: string | null;
  handled_at: Date | null;
  handled_note: string | null;
  created_at: Date;
  updated_at: Date;
}

async function serializeReports(rows: PartsReportRow[]) {
  const products = rows.length ? await db<ProductRow>("parts_products").whereIn("id", [...new Set(rows.map((r) => r.product_id))]) : [];
  const merchants = products.length ? await db<MerchantRow>("merchants").whereIn("id", [...new Set(products.map((p) => p.merchant_id))]) : [];
  const userIds = [...new Set(rows.map((r) => r.user_id).filter((x): x is string => !!x))];
  const users = userIds.length ? await db<{ id: string; full_name: string | null }>("users").whereIn("id", userIds).select("id", "full_name") : [];
  const admins = await adminNames(rows.map((r) => r.handled_by));
  return rows.map((r) => {
    const p = products.find((x) => x.id === r.product_id)!;
    const m = merchants.find((x) => x.id === p.merchant_id);
    return {
      id: r.id,
      reason: r.reason,
      details: r.details,
      status: r.status,
      reporter_name: users.find((u) => u.id === r.user_id)?.full_name ?? null,
      handled_by_name: r.handled_by ? (admins.get(r.handled_by) ?? null) : null,
      handled_at: r.handled_at ? r.handled_at.toISOString() : null,
      handled_note: r.handled_note,
      created_at: r.created_at.toISOString(),
      product: { id: p.id, title: p.title, status: p.status, merchant_id: p.merchant_id, merchant_name: m ? merchantDisplayName(m) : "" },
    };
  });
}

export async function listPartsReports(query: { filter: (typeof PARTS_REPORT_FILTERS)[number]; cursor?: string | undefined; limit: number }) {
  const statuses = PARTS_REPORT_STATUSES[query.filter];
  const total = Number((await db("parts_product_reports").whereIn("status", statuses).count<{ count: string }[]>("* as count"))[0]?.count ?? 0);
  const rows = (await applyCursor(db<PartsReportRow>("parts_product_reports").whereIn("status", statuses).select("*"), {
    sortColumn: "created_at",
    direction: "asc",
    limit: query.limit,
    ...(query.cursor ? { cursor: query.cursor } : {}),
  })) as PartsReportRow[];
  const paged = toPaginatedResult(rows, query.limit, "created_at");
  return { data: await serializeReports(paged.data), next_cursor: paged.next_cursor, has_more: paged.has_more, total };
}

/** Dismiss leaves the product alone; take down removes it and closes every open report on it. */
export async function resolvePartsReport(reportId: string, action: "dismiss" | "take_down", note: string | null, admin: AdminContextInput) {
  const report = await db<PartsReportRow>("parts_product_reports").where({ id: reportId }).first();
  if (!report) throw new ApiError({ status: 404, type: "not_found", code: "report_not_found", message: "No such report." });
  if (report.status !== "open") conflict("report_already_handled", "Someone already handled this report. Reload the queue.");
  const text = note?.trim() ?? "";
  if (action === "take_down") {
    await takeDownProduct(report.product_id, text, admin, [report.id]);
  } else {
    const now = new Date();
    await db.transaction(async (trx) => {
      const n = await trx("parts_product_reports")
        .where({ id: report.id, status: "open" })
        .update({ status: "dismissed", handled_by: admin.adminId, handled_at: now, handled_note: text || null, updated_at: now });
      if (!n) conflict("report_already_handled", "Someone already handled this report. Reload the queue.");
      await writeAuditEntry(trx, {
        actorId: admin.adminId,
        actorType: "admin",
        action: "parts_report.dismissed",
        entityType: "parts_product",
        entityId: report.product_id,
        after: { report_id: report.id, note: text || null },
        requestId: admin.requestId,
        ip: admin.ip,
      });
    });
  }
  const fresh = await db<PartsReportRow>("parts_product_reports").where({ id: report.id }).first();
  return (await serializeReports([fresh!]))[0]!;
}
