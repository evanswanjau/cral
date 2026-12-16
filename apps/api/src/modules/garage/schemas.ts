import { z } from "zod";
import { PaginationQuerySchema } from "@cral/types";
import { KENYA_COUNTIES } from "../../lib/counties.js";
import { SERVICE_TYPES } from "../outlets/schemas.js";

/** Phase 4 GS2 - openapi/customer-garage.yaml, openapi/merchant-garage.yaml. */

const thisYear = new Date().getUTCFullYear();

/**
 * A car names its model from CRAL's list (`model_id`, PT3) or, for one the
 * list doesn't have, as typed text. With `model_id` the server writes the
 * make and model from the list (`parts-catalog/service.ts#resolveCarModel`).
 */
export const CarSchema = z
  .object({
    model_id: z
      .string()
      .regex(/^vmd_[0-9A-HJKMNP-TV-Z]{26}$/, "Pick the model from the list.")
      .nullable()
      .optional(),
    make: z.string().trim().max(60).optional(),
    model: z.string().trim().max(60).optional(),
    year: z.coerce.number().int().min(1960, "Enter the year it was made.").max(thisYear + 1, "Enter the year it was made."),
    plate: z
      .string()
      .trim()
      .min(4, "Enter the number plate.")
      .max(20)
      .regex(/^[A-Za-z0-9 -]+$/, "Letters and numbers only."),
    chassis_number: z
      .string()
      .trim()
      .max(30)
      .regex(/^[A-Za-z0-9]*$/, "Letters and numbers only, as on the logbook.")
      .nullable()
      .optional()
      .transform((v) => (v ? v.toUpperCase() : null)),
  })
  .superRefine((v, ctx) => {
    if (v.model_id) return;
    if (!v.make || v.make.length < 2) ctx.addIssue({ code: "custom", message: "Enter the make, like Toyota.", path: ["make"] });
    if (!v.model) ctx.addIssue({ code: "custom", message: "Enter the model, like Fielder.", path: ["model"] });
  });
export type CarInput = z.infer<typeof CarSchema>;

export const CreateRequestSchema = z.object({
  car_id: z.string().min(1),
  service_type: z.enum(SERVICE_TYPES),
  description: z.string().trim().min(10, "Say a little more about what the car needs.").max(2000),
  county: z.enum(KENYA_COUNTIES, { errorMap: () => ({ message: "Pick the county." }) }),
});
export type CreateRequestInput = z.infer<typeof CreateRequestSchema>;

/**
 * A parts request (Phase 5 PT1, docs/decisions/parts.md): the part, against
 * a car in My cars that has its chassis number, and where to deliver it.
 */
export const CreatePartsRequestSchema = z.object({
  car_id: z.string().min(1),
  part_name: z.string().trim().min(3, "Name the part, like front brake pads.").max(120),
  description: z.string().trim().min(10, "Say a little more: which side, any part number, what's wrong.").max(2000),
  county: z.enum(KENYA_COUNTIES, { errorMap: () => ({ message: "Pick the county." }) }),
  delivery_address: z.string().trim().min(5, "Enter where the part should be delivered.").max(500),
});
export type CreatePartsRequestInput = z.infer<typeof CreatePartsRequestSchema>;

export const PART_CONDITIONS = ["genuine", "oem", "used"] as const;
export const FULFILMENTS = ["fitted", "delivered"] as const;
export const REQUEST_KINDS = ["service", "part"] as const;

export const LINE_KINDS = ["part", "labour", "delivery", "other"] as const;

export const QuoteLineSchema = z.object({
  kind: z.enum(LINE_KINDS),
  description: z.string().trim().min(2, "Describe the line.").max(200),
  amount: z.number().int("Whole cents only.").min(1, "Each line needs an amount."),
});

export const QuoteSchema = z.object({
  lines: z.array(QuoteLineSchema).min(1, "Add at least one line.").max(30),
  days_needed: z.number().int().min(1).max(60),
  note: z.string().trim().max(1000).nullable().optional(),
  /** Parts only (PT1): required on a parts request, refused on a garage one. */
  part_condition: z.enum(PART_CONDITIONS).optional(),
  fulfilment: z.enum(FULFILMENTS).optional(),
});
export type QuoteInput = z.infer<typeof QuoteSchema>;

export const PreviewSchema = z.object({
  lines: z.array(QuoteLineSchema).max(30),
  /** Which vertical's rate to use; the rate itself never leaves the server. */
  kind: z.enum(REQUEST_KINDS).default("service"),
});

export const ListQuerySchema = PaginationQuerySchema;
/** The customer's own lists: garage and parts are kept apart (PT1). */
export const KindListQuerySchema = PaginationQuerySchema.extend({ kind: z.enum(REQUEST_KINDS).default("service") });
export const MerchantListQuerySchema = PaginationQuerySchema.extend({
  filter: z.enum(["to_quote", "quoted", "closed", "all"]).default("to_quote"),
  /** Omitted: every kind this merchant's outlets were asked about. */
  kind: z.enum(REQUEST_KINDS).optional(),
});

/** A quote stands this long after it was last sent, the truck-quote window. */
export const QUOTE_VALID_MS = 48 * 3600_000;
/** At most this many garages are asked per request. */
export const MAX_GARAGES = 5;

// --- GS3: orders ------------------------------------------------------

/** A second quote for extra work: the same itemised shape (garage only). */
export const ExtraQuoteSchema = QuoteSchema.omit({ part_condition: true, fulfilment: true });
export type ExtraQuoteInput = z.infer<typeof ExtraQuoteSchema>;

export const PayOrderSchema = z.object({ phone: z.string().trim().min(9, "Enter the M-Pesa number.").max(20) });

export const ProblemSchema = z.object({
  note: z.string().trim().min(10, "Say what's wrong, so CRAL can help.").max(2000),
});

export const ResolveSchema = z.object({
  outcome: z.enum(["release", "refund"]),
  note: z.string().trim().min(5, "Say how it was settled.").max(2000),
});

export const MerchantOrderQuerySchema = PaginationQuerySchema.extend({
  filter: z.enum(["active", "done", "all"]).default("active"),
  kind: z.enum(REQUEST_KINDS).optional(),
});

export const ORDER_STATUSES = [
  "awaiting_payment",
  "paid",
  "in_progress",
  "ready",
  "completed",
  "problem",
  "cancelled",
  "refunded",
] as const;
/** The Portal list (2026-12-16): search, sort, direction and page size on top of status and kind. */
export const AdminOrderQuerySchema = PaginationQuerySchema.extend({
  status: z.enum([...ORDER_STATUSES, "all"]).optional(),
  kind: z.enum(REQUEST_KINDS).optional(),
  q: z.string().trim().min(2).max(80).optional(),
  sort: z.enum(["opened", "total"]).default("opened"),
  dir: z.enum(["asc", "desc"]).default("desc"),
  pageSize: z.coerce.number().int().min(1).max(50).optional(),
}).transform((v) => ({ ...v, status: v.status === "all" ? undefined : v.status, limit: v.pageSize ?? v.limit }));

/** A ready job confirms itself this long after "ready" (owner decision 7). */
export const AUTO_CONFIRM_MS = 72 * 3600_000;
