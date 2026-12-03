import { z } from "zod";
import { ApiError } from "@cral/types";
import { db } from "../../db/client.js";
import { generateId } from "../../lib/ids.js";
import { writeAuditEntry } from "../../lib/audit.js";
import { isUniqueViolation } from "../../lib/pg-errors.js";
import type { RequestContext } from "../merchant/service.js";

/**
 * Report a parts product (Phase 5 PT5 - openapi/customer-parts.yaml). A
 * signed-in customer flags a live product for Ops; the seller never learns
 * who. The route rate-limits; a partial unique index keeps one open report
 * per customer per product.
 */

export const PARTS_REPORT_REASONS = ["counterfeit", "wrong_category", "prohibited", "misleading", "other"] as const;

export const ReportProductSchema = z.object({
  reason: z.enum(PARTS_REPORT_REASONS, { errorMap: () => ({ message: "Pick what's wrong." }) }),
  details: z.string().trim().max(1000).nullable().optional(),
});
export type ReportProductInput = z.infer<typeof ReportProductSchema>;

export async function fileProductReport(userId: string, productId: string, input: ReportProductInput, ctx: RequestContext) {
  const product = await db("parts_products").where({ id: productId, status: "live" }).first("id");
  if (!product) {
    throw new ApiError({ status: 404, type: "not_found", code: "product_not_found", message: "That product isn't on sale any more." });
  }
  const id = generateId("partsProductReport");
  const now = new Date();
  const details = input.details?.trim() || null;
  try {
    await db.transaction(async (trx) => {
      await trx("parts_product_reports").insert({
        id,
        product_id: productId,
        user_id: userId,
        reason: input.reason,
        details,
        status: "open",
        created_at: now,
        updated_at: now,
      });
      await writeAuditEntry(trx, {
        actorId: userId,
        actorType: "user",
        action: "parts_product.reported",
        entityType: "parts_product",
        entityId: productId,
        after: { report_id: id, reason: input.reason },
        requestId: ctx.requestId,
        ip: ctx.ip,
      });
    });
  } catch (err) {
    if (isUniqueViolation(err, "parts_product_reports_one_open")) {
      throw new ApiError({
        status: 409,
        type: "conflict",
        code: "already_reported",
        message: "You've already reported this product. CRAL is looking at it.",
      });
    }
    throw err;
  }
  return { id, status: "open" as const, created_at: now.toISOString() };
}
