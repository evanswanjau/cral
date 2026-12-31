import { z } from "zod";

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "A day as YYYY-MM-DD.");

/**
 * The Portal's Services list (2026-12-16, after the Bookings list): a
 * status filter with counts, a search over where and who, the reason, a
 * requested-day range, server sorting, and a page size. `limit` is the
 * older name for `pageSize`; either works.
 */
export const QueueQuerySchema = z
  .object({
    status: z
      .enum(["open", "requested", "quoted", "accepted", "declined", "completed", "cancelled", "all"])
      .optional(),
    q: z.string().trim().min(2).max(80).optional(),
    reason: z.enum(["mechanical_breakdown", "accident"]).optional(),
    requestedFrom: Day.optional(),
    requestedTo: Day.optional(),
    sort: z.enum(["requested", "quoted"]).default("requested"),
    dir: z.enum(["asc", "desc"]).default("asc"),
    cursor: z.string().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    pageSize: z.coerce.number().int().min(1).max(50).optional(),
  })
  .refine((v) => !v.requestedFrom || !v.requestedTo || v.requestedFrom <= v.requestedTo, {
    message: "requestedTo can't be before requestedFrom.",
    path: ["requestedTo"],
  })
  .transform((v) => ({ ...v, limit: v.pageSize ?? v.limit ?? 25 }));

export type QueueQuery = z.infer<typeof QueueQuerySchema>;

/**
 * `amount_cents` is omitted (not just `null`) for "subject to discussion" -
 * distinguishing "no figure given" from "explicitly zero" the same way
 * every other money field in this codebase treats an absent value.
 */
export const QuoteServiceRequestSchema = z.object({
  distance_km: z.number().nonnegative().max(9999).optional().nullable(),
  amount_cents: z.number().int().nonnegative().optional().nullable(),
  note: z.string().trim().max(1000).optional().nullable(),
});

export type QuoteServiceRequestInput = z.infer<typeof QuoteServiceRequestSchema>;

export const DeclineServiceRequestSchema = z.object({
  reason: z.string().trim().min(1).max(1000),
});

export type DeclineServiceRequestInput = z.infer<typeof DeclineServiceRequestSchema>;
