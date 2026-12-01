import { z } from "zod";
import { ApiError } from "@cral/types";
import { db } from "../../db/client.js";
import { generateId } from "../../lib/ids.js";
import { writeAuditEntry } from "../../lib/audit.js";
import { applyCursor, toPaginatedResult } from "../../lib/pagination.js";
import { isUniqueViolation } from "../../lib/pg-errors.js";

/**
 * Reviews in the parts store (Phase 5 PT10, docs/decisions/parts.md,
 * "Reviews"; openapi/customer-parts.yaml, openapi/admin-parts.yaml).
 *
 * A customer rates a part once per item of a completed order that wasn't
 * refunded, so every review is from a real purchase. Averages are counted
 * from visible reviews with their real count; nothing shows when there are
 * none. Ops removes abuse; the seller can't hide or answer a review (later,
 * if wanted). The reviewer is shown by first name only.
 */

export const ReviewSchema = z.object({
  rating: z.number().int().min(1, "Pick 1 to 5 stars.").max(5, "Pick 1 to 5 stars."),
  body: z.string().trim().max(1000).nullable().optional(),
});

interface ReviewRow {
  id: string;
  product_id: string;
  order_item_id: string;
  merchant_id: string;
  user_id: string | null;
  rating: number;
  body: string | null;
  status: "visible" | "removed";
  removed_by: string | null;
  removed_note: string | null;
  created_at: Date;
  updated_at: Date;
}

interface Ctx {
  ip: string | null;
  requestId: string | null;
}

/** `{ average, count }` per product (and per seller), from visible reviews; average is one decimal. */
export async function ratingsFor(column: "product_id" | "merchant_id", ids: string[]): Promise<Map<string, { average: number; count: number }>> {
  const out = new Map<string, { average: number; count: number }>();
  if (!ids.length) return out;
  const rows = (await db("parts_product_reviews")
    .whereIn(column, [...new Set(ids)])
    .where({ status: "visible" })
    .groupBy(column)
    .select(column)
    .avg({ avg: "rating" })
    .count({ n: "*" })) as Array<Record<string, string | number>>;
  for (const r of rows) {
    const count = Number(r.n);
    if (count > 0) out.set(String(r[column]), { average: Math.round(Number(r.avg) * 10) / 10, count });
  }
  return out;
}

export async function leaveReview(userId: string, orderId: string, itemId: string, input: z.infer<typeof ReviewSchema>, ctx: Ctx) {
  const item = (await db("order_items as i")
    .join("orders as o", "o.id", "i.order_id")
    .where({ "i.id": itemId, "o.id": orderId, "o.user_id": userId })
    .whereNotNull("o.checkout_id")
    .select("i.id", "i.product_id", "i.status", "o.status as order_status", "o.merchant_id")
    .first()) as
    | { id: string; product_id: string; status: string; order_status: string; merchant_id: string }
    | undefined;
  if (!item) throw new ApiError({ status: 404, type: "not_found", code: "order_not_found", message: "That order isn't on your account." });
  if (item.order_status !== "completed" || item.status !== "ok") {
    throw new ApiError({ status: 409, type: "conflict", code: "not_reviewable", message: "You can review a part once the order is confirmed, if it wasn't refunded." });
  }
  const id = generateId("partsReview");
  try {
    await db.transaction(async (trx) => {
      await trx("parts_product_reviews").insert({
        id,
        product_id: item.product_id,
        order_item_id: item.id,
        merchant_id: item.merchant_id,
        user_id: userId,
        rating: input.rating,
        body: input.body?.trim() || null,
      });
      await writeAuditEntry(trx, {
        actorId: userId,
        actorType: "user",
        action: "parts_review.created",
        entityType: "parts_product",
        entityId: item.product_id,
        after: { review_id: id, rating: input.rating },
        requestId: ctx.requestId,
        ip: ctx.ip,
      });
    });
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new ApiError({ status: 409, type: "conflict", code: "already_reviewed", message: "You've already reviewed this part." });
    }
    throw err;
  }
  return { id, rating: input.rating, body: input.body?.trim() || null };
}

/** The customer's own reviews on one order, so the page knows what's done. */
export async function myReviewsOn(userId: string, orderId: string) {
  const rows = (await db("parts_product_reviews as r")
    .join("order_items as i", "i.id", "r.order_item_id")
    .where({ "i.order_id": orderId, "r.user_id": userId })
    .select("r.order_item_id", "r.rating", "r.body")) as { order_item_id: string; rating: number; body: string | null }[];
  return rows;
}

function firstName(full: string | null | undefined): string {
  return full?.trim().split(/\s+/)[0] ?? "A customer";
}

export async function listProductReviews(productId: string, query: { cursor?: string | undefined; limit: number }) {
  const rows = (await applyCursor(db<ReviewRow>("parts_product_reviews").where({ product_id: productId, status: "visible" }).select("*"), {
    sortColumn: "created_at",
    direction: "desc",
    limit: query.limit,
    ...(query.cursor ? { cursor: query.cursor } : {}),
  })) as ReviewRow[];
  const paged = toPaginatedResult(rows, query.limit, "created_at");
  const users = paged.data.length
    ? ((await db("users").whereIn("id", paged.data.map((r) => r.user_id).filter((x): x is string => !!x)).select("id", "full_name")) as { id: string; full_name: string | null }[])
    : [];
  return {
    data: paged.data.map((r) => ({
      id: r.id,
      rating: r.rating,
      body: r.body,
      reviewer: firstName(users.find((u) => u.id === r.user_id)?.full_name),
      created_at: r.created_at.toISOString(),
    })),
    next_cursor: paged.next_cursor,
    has_more: paged.has_more,
  };
}

// --- Ops ------------------------------------------------------------------

export async function listAdminReviews(query: { status: "visible" | "removed"; cursor?: string | undefined; limit: number }) {
  const rows = (await applyCursor(db<ReviewRow>("parts_product_reviews").where({ status: query.status }).select("*"), {
    sortColumn: "created_at",
    direction: "desc",
    limit: query.limit,
    ...(query.cursor ? { cursor: query.cursor } : {}),
  })) as ReviewRow[];
  const paged = toPaginatedResult(rows, query.limit, "created_at");
  const products = paged.data.length
    ? ((await db("parts_products").whereIn("id", paged.data.map((r) => r.product_id)).select("id", "title")) as { id: string; title: string }[])
    : [];
  return {
    data: paged.data.map((r) => ({
      id: r.id,
      rating: r.rating,
      body: r.body,
      status: r.status,
      removed_note: r.removed_note,
      product: { id: r.product_id, title: products.find((p) => p.id === r.product_id)?.title ?? "" },
      created_at: r.created_at.toISOString(),
    })),
    next_cursor: paged.next_cursor,
    has_more: paged.has_more,
  };
}

export async function removeReview(reviewId: string, note: string, admin: { adminId: string; ip: string | null; requestId: string | null }) {
  const text = note.trim();
  if (text.length < 3) throw new ApiError({ status: 422, type: "validation_error", code: "reason_required", message: "Say why it's removed.", field: "note" });
  await db.transaction(async (trx) => {
    const n = await trx("parts_product_reviews")
      .where({ id: reviewId, status: "visible" })
      .update({ status: "removed", removed_by: admin.adminId, removed_note: text, updated_at: new Date() });
    if (!n) throw new ApiError({ status: 409, type: "conflict", code: "review_not_visible", message: "That review is already removed, or doesn't exist." });
    await writeAuditEntry(trx, {
      actorId: admin.adminId,
      actorType: "admin",
      action: "parts_review.removed",
      entityType: "parts_review",
      entityId: reviewId,
      after: { note: text },
      requestId: admin.requestId,
      ip: admin.ip,
    });
  });
  return { id: reviewId, status: "removed" as const };
}
