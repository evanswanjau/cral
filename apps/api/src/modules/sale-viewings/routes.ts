import { Router, type Request } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { requireAdmin } from "../../middleware/require-admin.js";
import { rateLimit } from "../../middleware/rate-limit.js";
import { validateBody } from "../../lib/validate.js";
import { asyncHandler } from "../../lib/async-handler.js";
import type { RequestContext } from "../merchant/service.js";
import * as v from "./service.js";

/**
 * Viewing requests for cars for sale (Phase 6 CS3c).
 * Buyer: openapi/customer-sales.yaml. Seller: openapi/merchant-sales.yaml.
 * Ops (read-only): openapi/admin-sales.yaml. Nothing here moves money, so
 * no Idempotency-Key; the one-open-request index makes a double tap a 409.
 */
export const saleViewingsRouter = Router();

const ctxOf = (req: Request): RequestContext => ({ ip: req.ip ?? null, requestId: req.requestId ?? null });
const id = (req: Request) => req.params.viewingId as string;

// --- Buyer ----------------------------------------------------------------

saleViewingsRouter.post(
  "/sale-listings/:listingId/viewings",
  authenticate(),
  rateLimit({ bucket: "sale_viewing", limit: 5, windowSeconds: 3600, keyFn: (req) => req.auth?.sub ?? req.ip ?? "unknown" }),
  validateBody(v.RequestViewingSchema),
  asyncHandler(async (req, res) => {
    res.status(201).json(await v.requestViewing(req.auth!.sub, req.params.listingId as string, req.body, ctxOf(req)));
  }),
);

saleViewingsRouter.get(
  "/me/sale-viewings",
  authenticate(),
  asyncHandler(async (req, res) => {
    res.status(200).json(await v.listMyViewings(req.auth!.sub, v.ViewingListQuerySchema.parse(req.query)));
  }),
);

saleViewingsRouter.post(
  "/me/sale-viewings/:viewingId/cancel",
  authenticate(),
  validateBody(v.CancelViewingSchema),
  asyncHandler(async (req, res) => {
    res.status(200).json(await v.cancelMyViewing(req.auth!.sub, id(req), req.body, ctxOf(req)));
  }),
);

// --- Seller ---------------------------------------------------------------

saleViewingsRouter.get(
  "/merchant/sale-listings/:listingId/viewings",
  authenticate(),
  asyncHandler(async (req, res) => {
    res.status(200).json(await v.listListingViewings(req.auth!.sub, req.params.listingId as string));
  }),
);

saleViewingsRouter.post(
  "/merchant/sale-viewings/:viewingId/confirm",
  authenticate(),
  validateBody(v.ConfirmViewingSchema),
  asyncHandler(async (req, res) => {
    res.status(200).json(await v.confirmViewing(req.auth!.sub, id(req), req.body, ctxOf(req)));
  }),
);

saleViewingsRouter.post(
  "/merchant/sale-viewings/:viewingId/decline",
  authenticate(),
  validateBody(v.DeclineViewingSchema),
  asyncHandler(async (req, res) => {
    res.status(200).json(await v.declineViewing(req.auth!.sub, id(req), req.body, ctxOf(req)));
  }),
);

saleViewingsRouter.post(
  "/merchant/sale-viewings/:viewingId/cancel",
  authenticate(),
  validateBody(v.CancelViewingSchema),
  asyncHandler(async (req, res) => {
    res.status(200).json(await v.sellerCancelViewing(req.auth!.sub, id(req), req.body, ctxOf(req)));
  }),
);

// --- Ops (read-only) -------------------------------------------------------

saleViewingsRouter.get(
  "/admin/sale-viewings",
  requireAdmin({ role: "admin_reviewer", queue: "sales" }),
  asyncHandler(async (req, res) => {
    res.status(200).json(await v.adminListViewings(v.AdminViewingQuerySchema.parse(req.query)));
  }),
);
