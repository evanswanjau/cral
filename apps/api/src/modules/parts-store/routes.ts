import { Router, type Request } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { rateLimit } from "../../middleware/rate-limit.js";
import { asyncHandler } from "../../lib/async-handler.js";
import type { RequestContext } from "../merchant/service.js";
import { ReportProductSchema, fileProductReport } from "./reports.js";
import { sendPhoto } from "../outlets/routes.js";
import { StoreSearchSchema, getProduct, readPublicPhoto, searchProducts } from "./service.js";
import * as reviews from "./reviews.js";
import { requireAdmin } from "../../middleware/require-admin.js";
import { z } from "zod";
import { PaginationQuerySchema } from "@cral/types";
import { requireLaunched } from "../../middleware/require-launched.js";

/** The customer side of the parts store - openapi/customer-parts.yaml (Phase 5). */
export const partsStoreRouter = Router();

function ctxOf(req: Request): RequestContext {
  return { ip: req.ip ?? null, requestId: req.requestId ?? null };
}

const browse = rateLimit({ bucket: "catalog", limit: 120, windowSeconds: 60 });

// PT6: search and browse, public.
partsStoreRouter.get(
  "/parts/products",
  requireLaunched("parts"),
  browse,
  asyncHandler(async (req, res) => {
    res.status(200).json(await searchProducts(StoreSearchSchema.parse(req.query)));
  }),
);

partsStoreRouter.get(
  "/parts/products/:productId",
  requireLaunched("parts"),
  browse,
  asyncHandler(async (req, res) => {
    res.status(200).json(await getProduct(req.params.productId as string));
  }),
);

partsStoreRouter.get(
  "/parts/products/:productId/photos/:photoId",
  asyncHandler(async (req, res) => {
    sendPhoto(res, await readPublicPhoto(req.params.productId as string, req.params.photoId as string));
  }),
);

// PT5: report a live product to Ops.
partsStoreRouter.post(
  "/parts/products/:productId/reports",
  authenticate(),
  rateLimit({ bucket: "parts_report", limit: 5, windowSeconds: 3600, keyFn: (req) => req.auth?.sub ?? req.ip ?? "unknown" }),
  asyncHandler(async (req, res) => {
    const body = ReportProductSchema.parse(req.body);
    res.status(201).json(await fileProductReport(req.auth!.sub, req.params.productId as string, body, ctxOf(req)));
  }),
);

// --- PT10: reviews ---------------------------------------------------------

partsStoreRouter.get(
  "/parts/products/:productId/reviews",
  requireLaunched("parts"),
  browse,
  asyncHandler(async (req, res) => {
    res.status(200).json(await reviews.listProductReviews(req.params.productId as string, PaginationQuerySchema.parse(req.query)));
  }),
);

partsStoreRouter.post(
  "/me/parts-orders/:orderId/items/:itemId/review",
  authenticate(),
  rateLimit({ bucket: "parts_review", limit: 30, windowSeconds: 3600, keyFn: (req) => req.auth?.sub ?? req.ip ?? "unknown" }),
  asyncHandler(async (req, res) => {
    const body = reviews.ReviewSchema.parse(req.body);
    res.status(201).json(await reviews.leaveReview(req.auth!.sub, req.params.orderId as string, req.params.itemId as string, body, ctxOf(req)));
  }),
);

partsStoreRouter.get(
  "/me/parts-orders/:orderId/reviews",
  authenticate(),
  asyncHandler(async (req, res) => {
    res.status(200).json({ data: await reviews.myReviewsOn(req.auth!.sub, req.params.orderId as string) });
  }),
);

const reviewer = requireAdmin({ role: "admin_reviewer", queue: "parts" });

partsStoreRouter.get(
  "/admin/parts/reviews",
  reviewer,
  asyncHandler(async (req, res) => {
    const q = PaginationQuerySchema.extend({ status: z.enum(["visible", "removed"]).default("visible") }).parse(req.query);
    res.status(200).json(await reviews.listAdminReviews(q));
  }),
);

partsStoreRouter.post(
  "/admin/parts/reviews/:reviewId/remove",
  reviewer,
  asyncHandler(async (req, res) => {
    const body = z.object({ note: z.string().max(2000) }).parse(req.body);
    res.status(200).json(await reviews.removeReview(req.params.reviewId as string, body.note, { adminId: req.admin!.id, ip: req.ip ?? null, requestId: req.requestId ?? null }));
  }),
);
