import { Router, type Request } from "express";
import { kes } from "@cral/types";
import { authenticate } from "../../middleware/authenticate.js";
import { requireAdmin } from "../../middleware/require-admin.js";
import { requireIdempotencyKey } from "../../middleware/idempotency.js";
import { validateBody } from "../../lib/validate.js";
import { asyncHandler } from "../../lib/async-handler.js";
import type { RequestContext } from "../merchant/service.js";
import * as s from "./service.js";
import * as boosts from "./boosts.js";

/**
 * The car sale fee (Phase 6 CS3e). Seller: openapi/merchant-sales.yaml
 * ("Fees"). Ops: openapi/admin-sales.yaml ("Sales money", fee bands).
 * Paying moves money, so it takes an Idempotency-Key (mounted after
 * authenticate). Waiving and the bands are owner-only (`admin_super`).
 */
export const saleFeesRouter = Router();

const ctxOf = (req: Request): RequestContext => ({ ip: req.ip ?? null, requestId: req.requestId ?? null });
const adminCtx = (req: Request) => ({ adminId: req.admin!.id, requestId: req.requestId ?? null, ip: req.ip ?? null });

saleFeesRouter.get(
  "/merchant/sale-fees",
  authenticate(),
  asyncHandler(async (req, res) => {
    res.status(200).json(await s.merchantInvoices(req.auth!.sub));
  }),
);

saleFeesRouter.post(
  "/merchant/sale-fees/:invoiceId/pay",
  authenticate(),
  requireIdempotencyKey(),
  validateBody(s.PayInvoiceSchema),
  asyncHandler(async (req, res) => {
    const result = await s.payInvoice(req.auth!.sub, req.params.invoiceId as string, req.body, ctxOf(req));
    await req.idempotency!.complete(202, result);
    res.status(202).json(result);
  }),
);

saleFeesRouter.get(
  "/merchant/sale-fees/:invoiceId/payment",
  authenticate(),
  asyncHandler(async (req, res) => {
    res.status(200).json(await s.invoicePaymentState(req.auth!.sub, req.params.invoiceId as string));
  }),
);

saleFeesRouter.get(
  "/admin/sale-invoices",
  requireAdmin({ role: "admin_reviewer", queue: "sales" }),
  asyncHandler(async (req, res) => {
    res.status(200).json(await s.adminListInvoices(s.AdminInvoiceQuerySchema.parse(req.query)));
  }),
);

saleFeesRouter.post(
  "/admin/sale-invoices/:invoiceId/waive",
  requireAdmin({ role: "admin_super" }),
  requireIdempotencyKey(),
  validateBody(s.WaiveInvoiceSchema),
  asyncHandler(async (req, res) => {
    const result = await s.waiveInvoice(req.params.invoiceId as string, req.body, adminCtx(req));
    await req.idempotency!.complete(200, result);
    res.status(200).json(result);
  }),
);

saleFeesRouter.get(
  "/admin/settings/sale-fee-bands",
  requireAdmin({ role: "admin_reviewer", queue: "sales" }),
  asyncHandler(async (_req, res) => {
    res.status(200).json(s.serializeBands(await s.getFeeBands()));
  }),
);

saleFeesRouter.put(
  "/admin/settings/sale-fee-bands",
  requireAdmin({ role: "admin_super" }),
  validateBody(s.FeeBandsSchema),
  asyncHandler(async (req, res) => {
    res.status(200).json(await s.putFeeBands(req.body, adminCtx(req)));
  }),
);

// CS4: paid boosts and the listing fee (openapi/merchant-sales.yaml "Boosts",
// openapi/admin-sales.yaml "Boost packages" / "Listing fee").

saleFeesRouter.post(
  "/merchant/sale-listings/:listingId/boost",
  authenticate(),
  requireIdempotencyKey(),
  validateBody(boosts.BuyBoostSchema),
  asyncHandler(async (req, res) => {
    const result = await boosts.buyBoost(req.auth!.sub, req.params.listingId as string, req.body, ctxOf(req));
    await req.idempotency!.complete(202, result);
    res.status(202).json(result);
  }),
);

saleFeesRouter.get(
  "/admin/settings/sale-boost-packages",
  requireAdmin({ role: "admin_reviewer", queue: "sales" }),
  asyncHandler(async (_req, res) => {
    res.status(200).json(boosts.serializePackages(await boosts.getBoostPackages()));
  }),
);

saleFeesRouter.put(
  "/admin/settings/sale-boost-packages",
  requireAdmin({ role: "admin_super" }),
  validateBody(boosts.BoostPackagesSchema),
  asyncHandler(async (req, res) => {
    res.status(200).json(await boosts.putBoostPackages(req.body, adminCtx(req)));
  }),
);

saleFeesRouter.get(
  "/admin/settings/sale-listing-fee",
  requireAdmin({ role: "admin_reviewer", queue: "sales" }),
  asyncHandler(async (_req, res) => {
    res.status(200).json({ amount: kes(await boosts.getListingFee()) });
  }),
);

saleFeesRouter.put(
  "/admin/settings/sale-listing-fee",
  requireAdmin({ role: "admin_super" }),
  validateBody(boosts.ListingFeeSchema),
  asyncHandler(async (req, res) => {
    res.status(200).json(await boosts.putListingFee(req.body, adminCtx(req)));
  }),
);
