import { Router, type Request } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { requireAdmin } from "../../middleware/require-admin.js";
import { requireIdempotencyKey } from "../../middleware/idempotency.js";
import { validateBody } from "../../lib/validate.js";
import { asyncHandler } from "../../lib/async-handler.js";
import type { RequestContext } from "../merchant/service.js";
import * as s from "./service.js";

/**
 * Who bought the car (Phase 6 CS3d). Buyer: openapi/customer-sales.yaml.
 * Seller: openapi/merchant-sales.yaml. Ops: openapi/admin-sales.yaml.
 * The buyer and seller answers move no money, so they take no
 * Idempotency-Key; a repeated answer is idempotent by design and the
 * one-record index makes a double sale a 409. Ops' decide raises the sale
 * fee (record) or voids an open one (dismiss), so it takes an
 * Idempotency-Key, mounted after requireAdmin like the invoice waive.
 */
export const saleRecordsRouter = Router();

const ctxOf = (req: Request): RequestContext => ({ ip: req.ip ?? null, requestId: req.requestId ?? null });

saleRecordsRouter.post(
  "/me/sale-viewings/:viewingId/answer",
  authenticate(),
  validateBody(s.BuyerAnswerSchema),
  asyncHandler(async (req, res) => {
    res.status(200).json(await s.answerAsBuyer(req.auth!.sub, req.params.viewingId as string, req.body, ctxOf(req)));
  }),
);

saleRecordsRouter.post(
  "/merchant/sale-viewings/:viewingId/answer",
  authenticate(),
  validateBody(s.SellerAnswerSchema),
  asyncHandler(async (req, res) => {
    res.status(200).json(await s.answerAsSeller(req.auth!.sub, req.params.viewingId as string, req.body, ctxOf(req)));
  }),
);

saleRecordsRouter.get(
  "/merchant/sale-listings/:listingId/sale",
  authenticate(),
  asyncHandler(async (req, res) => {
    res.status(200).json(await s.getListingSale(req.auth!.sub, req.params.listingId as string));
  }),
);

saleRecordsRouter.get(
  "/admin/sale-records",
  requireAdmin({ role: "admin_reviewer", queue: "sales" }),
  asyncHandler(async (req, res) => {
    res.status(200).json(await s.adminListRecords(s.AdminRecordQuerySchema.parse(req.query)));
  }),
);

saleRecordsRouter.post(
  "/admin/sale-records/:recordId/decide",
  requireAdmin({ role: "admin_reviewer", queue: "sales" }),
  requireIdempotencyKey(),
  validateBody(s.DecideSaleSchema),
  asyncHandler(async (req, res) => {
    const result = await s.decideSaleRecord(req.params.recordId as string, req.body, {
      adminId: req.admin!.id,
      requestId: req.requestId ?? null,
      ip: req.ip ?? null,
    });
    await req.idempotency!.complete(200, result);
    res.status(200).json(result);
  }),
);
