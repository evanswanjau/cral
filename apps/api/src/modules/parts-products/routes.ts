import { Router, type Request } from "express";
import { ApiError, PaginationQuerySchema } from "@cral/types";
import { authenticate } from "../../middleware/authenticate.js";
import { validateBody } from "../../lib/validate.js";
import { asyncHandler } from "../../lib/async-handler.js";
import { assertDeclaredTypeMatchesBytes, createUpload } from "../../lib/uploads.js";
import { sendPhoto } from "../outlets/routes.js";
import type { RequestContext } from "../merchant/service.js";
import * as products from "./service.js";
import * as tools from "./tools.js";
import {
  AdjustStockSchema,
  CreateProductSchema,
  ListProductsQuerySchema,
  PricePreviewSchema,
  UpdateProductSchema,
} from "./schemas.js";

/**
 * A merchant's products in the parts store (Phase 5 PT4) -
 * openapi/merchant-parts.yaml. Nothing here moves money, so no
 * `Idempotency-Key`; every change is a conditional update audited in its
 * own transaction.
 */
export const partsProductsRouter = Router();

function ctxOf(req: Request): RequestContext {
  return { ip: req.ip ?? null, requestId: req.requestId ?? null };
}

const upload = createUpload();
const id = (req: Request) => req.params.productId as string;

partsProductsRouter.get(
  "/merchant/parts/products",
  authenticate(),
  asyncHandler(async (req, res) => {
    res.status(200).json(await products.listProducts(req.auth!.sub, ListProductsQuerySchema.parse(req.query)));
  }),
);

partsProductsRouter.post(
  "/merchant/parts/products",
  authenticate(),
  validateBody(CreateProductSchema),
  asyncHandler(async (req, res) => {
    res.status(201).json(await products.createProduct(req.auth!.sub, req.body, ctxOf(req)));
  }),
);

partsProductsRouter.post(
  "/merchant/parts/price-preview",
  authenticate(),
  validateBody(PricePreviewSchema),
  asyncHandler(async (req, res) => {
    res.status(200).json(await products.pricePreview((req.body as { price: { amount: number } }).price.amount));
  }),
);

partsProductsRouter.get(
  "/merchant/parts/products/:productId",
  authenticate(),
  asyncHandler(async (req, res) => {
    res.status(200).json(await products.getProduct(req.auth!.sub, id(req)));
  }),
);

partsProductsRouter.patch(
  "/merchant/parts/products/:productId",
  authenticate(),
  validateBody(UpdateProductSchema),
  asyncHandler(async (req, res) => {
    res.status(200).json(await products.updateProduct(req.auth!.sub, id(req), req.body, ctxOf(req)));
  }),
);

partsProductsRouter.delete(
  "/merchant/parts/products/:productId",
  authenticate(),
  asyncHandler(async (req, res) => {
    await products.deleteProduct(req.auth!.sub, id(req), ctxOf(req));
    res.status(204).send();
  }),
);

partsProductsRouter.post(
  "/merchant/parts/products/:productId/photos",
  authenticate(),
  upload.single("file"),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      throw new ApiError({ status: 422, type: "validation_error", code: "file_required", message: "Attach a photo.", field: "file" });
    }
    assertDeclaredTypeMatchesBytes(req.file.buffer, req.file.mimetype);
    const file = { buffer: req.file.buffer, originalname: req.file.originalname, mimetype: req.file.mimetype, size: req.file.size };
    res.status(200).json(await products.uploadPhoto(req.auth!.sub, id(req), { file }, ctxOf(req)));
  }),
);

partsProductsRouter.get(
  "/merchant/parts/products/:productId/photos/:photoId",
  authenticate(),
  asyncHandler(async (req, res) => {
    sendPhoto(res, await products.readOwnPhoto(req.auth!.sub, id(req), req.params.photoId as string));
  }),
);

partsProductsRouter.delete(
  "/merchant/parts/products/:productId/photos/:photoId",
  authenticate(),
  asyncHandler(async (req, res) => {
    res.status(200).json(await products.deletePhoto(req.auth!.sub, id(req), req.params.photoId as string, ctxOf(req)));
  }),
);

partsProductsRouter.post(
  "/merchant/parts/products/:productId/submit",
  authenticate(),
  asyncHandler(async (req, res) => {
    res.status(200).json(await products.submitProduct(req.auth!.sub, id(req), ctxOf(req)));
  }),
);

partsProductsRouter.post(
  "/merchant/parts/products/:productId/pause",
  authenticate(),
  asyncHandler(async (req, res) => {
    res.status(200).json(await products.pauseProduct(req.auth!.sub, id(req), ctxOf(req)));
  }),
);

partsProductsRouter.post(
  "/merchant/parts/products/:productId/resume",
  authenticate(),
  asyncHandler(async (req, res) => {
    res.status(200).json(await products.resumeProduct(req.auth!.sub, id(req), ctxOf(req)));
  }),
);

partsProductsRouter.post(
  "/merchant/parts/products/:productId/stock",
  authenticate(),
  validateBody(AdjustStockSchema),
  asyncHandler(async (req, res) => {
    res.status(200).json(await products.adjustStock(req.auth!.sub, id(req), req.body, ctxOf(req)));
  }),
);

partsProductsRouter.get(
  "/merchant/parts/products/:productId/stock-movements",
  authenticate(),
  asyncHandler(async (req, res) => {
    res.status(200).json(await products.listMovements(req.auth!.sub, id(req), PaginationQuerySchema.parse(req.query)));
  }),
);

// --- PT9: overview and bulk CSV ---------------------------------------------

partsProductsRouter.get(
  "/merchant/parts/overview",
  authenticate(),
  asyncHandler(async (req, res) => {
    res.status(200).json(await tools.overview(req.auth!.sub));
  }),
);

partsProductsRouter.post(
  "/merchant/parts/products/import",
  authenticate(),
  validateBody(tools.ImportSchema),
  asyncHandler(async (req, res) => {
    res.status(200).json(await tools.importCsv(req.auth!.sub, req.body, ctxOf(req)));
  }),
);
