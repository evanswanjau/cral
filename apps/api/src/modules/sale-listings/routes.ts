import { Router, type Request } from "express";
import { ApiError } from "@cral/types";
import { authenticate } from "../../middleware/authenticate.js";
import { rateLimit } from "../../middleware/rate-limit.js";
import { validateBody } from "../../lib/validate.js";
import { asyncHandler } from "../../lib/async-handler.js";
import { assertDeclaredTypeMatchesBytes, createUpload, safeContentType, safeDisposition } from "../../lib/uploads.js";
import type { RequestContext } from "../merchant/service.js";
import { sendPhoto } from "../outlets/routes.js";
import * as sales from "./service.js";
import { showSellerContact } from "./contact.js";
import { fileSaleReport } from "./reports.js";
import * as publicSales from "./public.js";
import {
  CreateSaleListingSchema,
  ReportSaleListingSchema,
  ListSaleListingsQuerySchema,
  SetSaleStatusSchema,
  UpdateSaleListingSchema,
  UploadSaleFileSchema,
} from "./schemas.js";

/**
 * Merchant sale listings ("Cars for sale") - openapi/merchant-sales.yaml.
 * Nothing here moves money, so no Idempotency-Key.
 */
export const saleListingsRouter = Router();

function ctxOf(req: Request): RequestContext {
  return { ip: req.ip ?? null, requestId: req.requestId ?? null };
}

const upload = createUpload();
const id = (req: Request) => req.params.listingId as string;
const BASE = "/merchant/sale-listings";

saleListingsRouter.get(
  BASE,
  authenticate(),
  asyncHandler(async (req, res) => {
    res.status(200).json(await sales.listSaleListings(req.auth!.sub, ListSaleListingsQuerySchema.parse(req.query)));
  }),
);

saleListingsRouter.post(
  BASE,
  authenticate(),
  validateBody(CreateSaleListingSchema),
  asyncHandler(async (req, res) => {
    res.status(201).json(await sales.createSaleListing(req.auth!.sub, req.body, ctxOf(req)));
  }),
);

saleListingsRouter.get(
  `${BASE}/:listingId`,
  authenticate(),
  asyncHandler(async (req, res) => {
    res.status(200).json(await sales.getSaleListing(req.auth!.sub, id(req)));
  }),
);

saleListingsRouter.patch(
  `${BASE}/:listingId`,
  authenticate(),
  validateBody(UpdateSaleListingSchema),
  asyncHandler(async (req, res) => {
    res.status(200).json(await sales.updateSaleListing(req.auth!.sub, id(req), req.body, ctxOf(req)));
  }),
);

saleListingsRouter.delete(
  `${BASE}/:listingId`,
  authenticate(),
  asyncHandler(async (req, res) => {
    await sales.deleteSaleListing(req.auth!.sub, id(req), ctxOf(req));
    res.status(204).send();
  }),
);

saleListingsRouter.post(
  `${BASE}/:listingId/files`,
  authenticate(),
  upload.single("file"),
  asyncHandler(async (req, res) => {
    const { kind } = UploadSaleFileSchema.parse(req.body);
    if (!req.file) {
      throw new ApiError({ status: 422, type: "validation_error", code: "file_required", message: "Attach a file.", field: "file" });
    }
    assertDeclaredTypeMatchesBytes(req.file.buffer, req.file.mimetype);
    const file = { buffer: req.file.buffer, originalname: req.file.originalname, mimetype: req.file.mimetype, size: req.file.size };
    res.status(200).json(await sales.uploadSaleFile(req.auth!.sub, id(req), { kind, file }, ctxOf(req)));
  }),
);

saleListingsRouter.get(
  `${BASE}/:listingId/files/:fileId`,
  authenticate(),
  asyncHandler(async (req, res) => {
    sendPhoto(res, await sales.readOwnSaleFile(req.auth!.sub, id(req), req.params.fileId as string));
  }),
);

saleListingsRouter.delete(
  `${BASE}/:listingId/files/:fileId`,
  authenticate(),
  asyncHandler(async (req, res) => {
    res.status(200).json(await sales.deleteSaleFile(req.auth!.sub, id(req), req.params.fileId as string, ctxOf(req)));
  }),
);

saleListingsRouter.post(
  `${BASE}/:listingId/submit`,
  authenticate(),
  asyncHandler(async (req, res) => {
    res.status(200).json(await sales.submitSaleListing(req.auth!.sub, id(req), ctxOf(req)));
  }),
);

saleListingsRouter.post(
  `${BASE}/:listingId/status`,
  authenticate(),
  validateBody(SetSaleStatusSchema),
  asyncHandler(async (req, res) => {
    res.status(200).json(await sales.setSaleStatus(req.auth!.sub, id(req), req.body, ctxOf(req)));
  }),
);

/**
 * Report this listing (CS2, openapi/customer-sales.yaml). Any signed-in
 * user; 5 an hour, the same shape as towing requests.
 */
saleListingsRouter.post(
  "/sale-listings/:listingId/reports",
  authenticate(),
  rateLimit({ bucket: "sale_report", limit: 5, windowSeconds: 3600, keyFn: (req) => req.auth?.sub ?? req.ip ?? "unknown" }),
  validateBody(ReportSaleListingSchema),
  asyncHandler(async (req, res) => {
    res.status(201).json(await fileSaleReport(req.auth!.sub, id(req), req.body, ctxOf(req)));
  }),
);

/**
 * The seller's name and phone, for a signed-in buyer with a verified phone
 * (openapi/customer-sales.yaml). Capped by the hour and by the day, so the
 * numbers can't be collected in bulk.
 */
const buyerKey = (req: Request) => req.auth?.sub ?? req.ip ?? "unknown";
saleListingsRouter.post(
  "/sale-listings/:listingId/contact",
  authenticate(),
  rateLimit({ bucket: "sale_contact", limit: 20, windowSeconds: 3600, keyFn: buyerKey }),
  rateLimit({ bucket: "sale_contact_day", limit: 60, windowSeconds: 86_400, keyFn: buyerKey }),
  asyncHandler(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json(await showSellerContact(req.auth!.sub, id(req), ctxOf(req)));
  }),
);

// --- Buyer's public reads (CS3b, openapi/customer-sales.yaml) ----------
// No sign-in; the hire catalog's per-IP browse bucket. `facets` sits
// before `:listingId` so it isn't read as an id.
const browse = rateLimit({ bucket: "catalog", limit: 120, windowSeconds: 60 });

saleListingsRouter.get(
  "/sale-listings",
  browse,
  asyncHandler(async (req, res) => {
    res.status(200).json(await publicSales.listPublicSaleListings(publicSales.PublicSaleQuerySchema.parse(req.query)));
  }),
);

saleListingsRouter.get(
  "/sale-listings/facets",
  browse,
  asyncHandler(async (_req, res) => {
    res.status(200).json(await publicSales.getPublicSaleFacets());
  }),
);

saleListingsRouter.get(
  "/sale-listings/:listingId",
  browse,
  asyncHandler(async (req, res) => {
    res.status(200).json(await publicSales.getPublicSaleListing(id(req)));
  }),
);

saleListingsRouter.get(
  "/sale-listings/:listingId/photos/:fileId",
  browse,
  asyncHandler(async (req, res) => {
    const photo = await publicSales.readPublicSalePhoto(id(req), req.params.fileId as string);
    // Same hardening as the hire catalog's photo route; public, so cacheable.
    res.setHeader("Content-Type", safeContentType(photo.contentType));
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.setHeader("Content-Disposition", `${safeDisposition(photo.contentType)}; filename="${encodeURIComponent(photo.originalName)}"`);
    res.status(200).send(photo.body);
  }),
);
