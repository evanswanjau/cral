import { z } from "zod";

/** The Portal list (2026-12-16): search, direction and page size on top of the buckets. */
export const QueueQuerySchema = z
  .object({
    bucket: z
      .enum(["needs_review", "with_you", "changes_sent", "approved", "rejected", "all"])
      .optional(),
    mine: z.coerce.boolean().optional(),
    q: z.string().trim().min(2).max(80).optional(),
    sort: z.enum(["submitted"]).default("submitted"),
    dir: z.enum(["asc", "desc"]).default("desc"),
    cursor: z.string().optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    pageSize: z.coerce.number().int().min(1).max(50).optional(),
  })
  .transform((v) => ({ ...v, limit: v.pageSize ?? v.limit ?? 25 }));

export const DocumentDecisionSchema = z.object({
  // "reject" asks the merchant for a new upload (note required - the
  // service enforces that); "reset" undoes a decision and restarts that
  // document's checklist.
  decision: z.enum(["accept", "reject", "reset"]),
  note: z.string().trim().min(1).max(2000).optional(),
});

export const ListingDecisionSchema = z.object({
  action: z.enum(["approve", "request_changes", "reject"]),
  note: z.string().trim().min(1).max(2000).optional(),
});

export const ChecklistItemSchema = z.object({
  item_id: z.string().min(1).max(40),
  result: z.enum(["pending", "pass", "flag"]),
  note: z.string().trim().max(2000).optional(),
});
