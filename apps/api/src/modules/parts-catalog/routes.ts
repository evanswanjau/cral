import { Router, type Request } from "express";
import { z } from "zod";
import { requireAdmin } from "../../middleware/require-admin.js";
import { rateLimit } from "../../middleware/rate-limit.js";
import { asyncHandler } from "../../lib/async-handler.js";
import * as svc from "./service.js";

/**
 * Parts store reference data (Phase 5 PT3) - openapi/parts-catalog.yaml.
 * Public reads of the active lists; Ops writes are `admin_super` only and
 * audited in the same transaction. Nothing here moves money, so no
 * `Idempotency-Key`.
 */
export const partsCatalogRouter = Router();

const browse = rateLimit({ bucket: "catalog", limit: 120, windowSeconds: 60 });
const owner = requireAdmin({ role: "admin_super" });

const name = z.string().trim().min(2, "Enter a name.").max(60);
const status = z.enum(["active", "hidden"]);
const id = (prefix: string) => z.string().regex(new RegExp(`^${prefix}_[0-9A-HJKMNP-TV-Z]{26}$`), "Not a valid id.");

const CreateCategorySchema = z.object({
  name,
  parent_id: id("pct").nullable().optional(),
  used_allowed: z.boolean().optional(),
  sort_order: z.number().int().min(0).max(10_000).optional(),
});
const UpdateCategorySchema = CreateCategorySchema.partial().extend({ status: status.optional() });
const MakeSchema = z.object({ name });
const UpdateNamedSchema = z.object({ name: name.optional(), status: status.optional() });
const ModelSchema = z.object({ name: z.string().trim().min(1, "Enter a name.").max(60) });
const UpdateModelSchema = z.object({ name: ModelSchema.shape.name.optional(), status: status.optional() });

function ctxOf(req: Request): svc.AdminCtx {
  return { adminId: req.admin!.id, ip: req.ip ?? null, requestId: req.requestId ?? null };
}

// --- public ------------------------------------------------------------

partsCatalogRouter.get(
  "/catalog/part-categories",
  browse,
  asyncHandler(async (_req, res) => {
    res.status(200).json(await svc.listPublicCategories());
  }),
);

partsCatalogRouter.get(
  "/catalog/vehicle-makes",
  browse,
  asyncHandler(async (_req, res) => {
    res.status(200).json(await svc.listPublicMakes());
  }),
);

// --- Ops: categories ---------------------------------------------------

partsCatalogRouter.get(
  "/admin/part-categories",
  owner,
  asyncHandler(async (_req, res) => {
    res.status(200).json(await svc.listAdminCategories());
  }),
);

partsCatalogRouter.post(
  "/admin/part-categories",
  owner,
  asyncHandler(async (req, res) => {
    res.status(201).json(await svc.createCategory(CreateCategorySchema.parse(req.body), ctxOf(req)));
  }),
);

partsCatalogRouter.patch(
  "/admin/part-categories/:categoryId",
  owner,
  asyncHandler(async (req, res) => {
    const body = UpdateCategorySchema.parse(req.body);
    res.status(200).json(await svc.updateCategory(req.params.categoryId as string, body, ctxOf(req)));
  }),
);

// --- Ops: makes and models ---------------------------------------------

partsCatalogRouter.get(
  "/admin/vehicle-makes",
  owner,
  asyncHandler(async (_req, res) => {
    res.status(200).json(await svc.listAdminMakes());
  }),
);

partsCatalogRouter.post(
  "/admin/vehicle-makes",
  owner,
  asyncHandler(async (req, res) => {
    res.status(201).json(await svc.createMake(MakeSchema.parse(req.body), ctxOf(req)));
  }),
);

partsCatalogRouter.patch(
  "/admin/vehicle-makes/:makeId",
  owner,
  asyncHandler(async (req, res) => {
    res.status(200).json(await svc.updateMake(req.params.makeId as string, UpdateNamedSchema.parse(req.body), ctxOf(req)));
  }),
);

partsCatalogRouter.post(
  "/admin/vehicle-makes/:makeId/models",
  owner,
  asyncHandler(async (req, res) => {
    res.status(201).json(await svc.createModel(req.params.makeId as string, ModelSchema.parse(req.body), ctxOf(req)));
  }),
);

partsCatalogRouter.patch(
  "/admin/vehicle-models/:modelId",
  owner,
  asyncHandler(async (req, res) => {
    res.status(200).json(await svc.updateModel(req.params.modelId as string, UpdateModelSchema.parse(req.body), ctxOf(req)));
  }),
);
