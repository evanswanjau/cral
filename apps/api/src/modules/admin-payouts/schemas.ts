import { z } from "zod";

/**
 * `open` (the default) is what Finance has to act on: runs waiting to be
 * paid and runs whose payment failed.
 */
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "A day as YYYY-MM-DD.");

/**
 * The Portal's Payouts list (2026-12-16): the status filter, a search over
 * the ref and the merchant, a payout-day range, server sorting and a page
 * size. `limit` is the older name for `pageSize`. No `dir` means the
 * queue's own order: oldest first while waiting, newest first otherwise.
 */
export const RunListQuerySchema = z
  .object({
    status: z.enum(["open", "scheduled", "processing", "paid", "failed", "all"]).default("open"),
    q: z.string().trim().min(2).max(80).optional(),
    runFrom: Day.optional(),
    runTo: Day.optional(),
    sort: z.enum(["cut", "run_date", "amount"]).default("cut"),
    dir: z.enum(["asc", "desc"]).optional(),
    cursor: z.string().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    pageSize: z.coerce.number().int().min(1).max(50).optional(),
  })
  .refine((v) => !v.runFrom || !v.runTo || v.runFrom <= v.runTo, { message: "runTo can't be before runFrom.", path: ["runTo"] })
  .transform((v) => ({ ...v, limit: v.pageSize ?? v.limit ?? 25 }));
export type RunListQuery = z.infer<typeof RunListQuerySchema>;

export const CutRunSchema = z.object({
  merchant_id: z.string().min(1),
});
export type CutRunInput = z.infer<typeof CutRunSchema>;
