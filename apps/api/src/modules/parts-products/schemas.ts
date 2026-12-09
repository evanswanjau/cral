import { z } from "zod";
import { PaginationQuerySchema } from "@cral/types";

/** Merchant products in the parts store (Phase 5 PT4) - openapi/merchant-parts.yaml. */

export const PART_CONDITIONS = ["new_genuine", "new_aftermarket", "used", "refurbished"] as const;
export type PartCondition = (typeof PART_CONDITIONS)[number];

/** Conditions a category with `used_allowed = false` refuses. */
export const SECOND_HAND: readonly PartCondition[] = ["used", "refurbished"];

export const PRODUCT_STATUSES = ["draft", "pending", "review", "action", "rejected", "live", "paused", "removed"] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];

export const MIN_PRODUCT_PHOTOS = 1;
export const MAX_PRODUCT_PHOTOS = 8;
export const MAX_FITMENTS = 60;
export const MAX_OEM_NUMBERS = 10;
/** A seller's first products wait for Ops; from this many approvals they go live at once. */
export const PARTS_TRUST_THRESHOLD = 20;
export const MAX_STOCK = 100_000;

/** KES 10 to KES 5M, in cents. */
const MIN_PRICE = 10 * 100;
const MAX_PRICE = 5_000_000 * 100;
const thisYear = new Date().getUTCFullYear();

/** Upper case, letters and digits only: how part numbers are stored and searched. */
export function normalisePartNumber(v: string): string {
  return v.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export const MoneySchema = z.object({
  amount: z
    .number()
    .int("Enter a whole number of cents.")
    .min(MIN_PRICE, "Enter the price.")
    .max(MAX_PRICE, "That price looks wrong. Check the number of zeros."),
  currency: z.literal("KES"),
});

const id = (prefix: string, message: string) => z.string().regex(new RegExp(`^${prefix}_[0-9A-HJKMNP-TV-Z]{26}$`), message);

export const FitmentSchema = z
  .object({
    model_id: id("vmd", "Pick the model from the list."),
    year_from: z.number().int().min(1950, "Enter the first year it fits.").max(thisYear + 1),
    year_to: z.number().int().min(1950).max(thisYear + 1, "Enter the last year it fits."),
    engine: z
      .string()
      .trim()
      .max(60)
      .nullable()
      .optional()
      .transform((v) => (v ? v : null)),
  })
  .refine((f) => f.year_to >= f.year_from, { message: "The last year can't be before the first.", path: ["year_to"] });
export type FitmentInput = z.infer<typeof FitmentSchema>;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => (v ? v : null));

const fields = {
  outlet_id: id("out", "Pick the shop it ships from."),
  category_id: id("pct", "Pick a category."),
  title: z.string().trim().min(3, "Name the part, like Front brake pads.").max(120),
  brand: optionalText(60),
  description: z.string().trim().min(10, "Say a little more about the part.").max(4000),
  condition: z.enum(PART_CONDITIONS, { errorMap: () => ({ message: "Pick the condition." }) }),
  price: MoneySchema,
  sku: optionalText(60),
  oem_numbers: z
    .array(z.string().trim().max(40))
    .max(MAX_OEM_NUMBERS, `Up to ${MAX_OEM_NUMBERS} part numbers.`)
    .optional()
    .transform((list) => [...new Set((list ?? []).map(normalisePartNumber).filter(Boolean))]),
  universal_fit: z.boolean().optional(),
  fitments: z.array(FitmentSchema).max(MAX_FITMENTS, `Up to ${MAX_FITMENTS} cars.`).optional(),
  low_stock_threshold: z.number().int().min(0).max(MAX_STOCK).optional(),
};

export const CreateProductSchema = z.object({
  ...fields,
  stock_on_hand: z.number().int().min(0, "Stock can't be below zero.").max(MAX_STOCK).optional(),
});
export type CreateProductInput = z.infer<typeof CreateProductSchema>;

/** Stock changes go through the adjust endpoint, so it isn't here. */
export const UpdateProductSchema = z.object(fields).partial();
export type UpdateProductInput = z.infer<typeof UpdateProductSchema>;

export const AdjustStockSchema = z.object({
  change: z
    .number()
    .int()
    .min(-MAX_STOCK)
    .max(MAX_STOCK)
    .refine((n) => n !== 0, "Enter how many to add or take away."),
  reason: z.string().trim().min(2, "Say why, like Delivery from supplier.").max(200),
});
export type AdjustStockInput = z.infer<typeof AdjustStockSchema>;

export const ListProductsQuerySchema = PaginationQuerySchema.extend({
  status: z.enum(["all", "needs_action", "with_cral", ...PRODUCT_STATUSES]).default("all"),
  stock: z.enum(["any", "low", "out"]).default("any"),
  category_id: z.string().max(40).optional(),
  q: z.string().trim().max(80).optional(),
});
export type ListProductsQuery = z.infer<typeof ListProductsQuerySchema>;

export const PricePreviewSchema = z.object({ price: MoneySchema });

export const DeliveryFeesSchema = z.object({
  delivery_in_county: z
    .object({ amount: z.number().int().min(0).max(1_000_000 * 100), currency: z.literal("KES") })
    .nullable(),
  delivery_elsewhere: z
    .object({ amount: z.number().int().min(0).max(1_000_000 * 100), currency: z.literal("KES") })
    .nullable(),
});
export type DeliveryFeesInput = z.infer<typeof DeliveryFeesSchema>;
