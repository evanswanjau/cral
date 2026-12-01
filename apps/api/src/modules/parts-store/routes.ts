import { Router, type Request } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { rateLimit } from "../../middleware/rate-limit.js";
import { asyncHandler } from "../../lib/async-handler.js";
import type { RequestContext } from "../merchant/service.js";
import { ReportProductSchema, fileProductReport } from "./reports.js";
import { sendPhoto } from "../outlets/routes.js";
import { StoreSearchSchema, getProduct, readPublicPhoto, searchProducts } from "./service.js";

/** The customer side of the parts store - openapi/customer-parts.yaml (Phase 5). */
export const partsStoreRouter = Router();

function ctxOf(req: Request): RequestContext {
  return { ip: req.ip ?? null, requestId: req.requestId ?? null };
}

const browse = rateLimit({ bucket: "catalog", limit: 120, windowSeconds: 60 });

// PT6: search and browse, public.
partsStoreRouter.get(
  "/parts/products",
  browse,
  asyncHandler(async (req, res) => {
    res.status(200).json(await searchProducts(StoreSearchSchema.parse(req.query)));
  }),
);

partsStoreRouter.get(
  "/parts/products/:productId",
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
