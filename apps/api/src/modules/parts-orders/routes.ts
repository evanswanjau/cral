import { Router, type Request } from "express";
import { z } from "zod";
import { PaginationQuerySchema } from "@cral/types";
import { authenticate } from "../../middleware/authenticate.js";
import { requireIdempotencyKey } from "../../middleware/idempotency.js";
import { rateLimit } from "../../middleware/rate-limit.js";
import { asyncHandler } from "../../lib/async-handler.js";
import * as checkout from "./checkout.js";
import * as orders from "./orders.js";
import * as fulfilment from "./fulfilment.js";
import { requireAdmin } from "../../middleware/require-admin.js";
import { requireLaunched } from "../../middleware/require-launched.js";

/**
 * Parts checkout and orders (Phase 5 PT7) - openapi/customer-parts.yaml,
 * openapi/merchant-parts.yaml. Creating, paying and cancelling a checkout
 * move or hold money and stock, so each needs an `Idempotency-Key`,
 * mounted after `authenticate()`.
 */
export const partsOrdersRouter = Router();

function ctxOf(req: Request): checkout.RequestContext {
  return { ip: req.ip ?? null, requestId: req.requestId ?? null };
}
const byUser = (req: Request) => req.auth?.sub ?? req.ip ?? "unknown";
const ProblemSchema = z.object({
  items: z.array(z.object({ item_id: z.string().min(1).max(40), reason: z.enum(fulfilment.PROBLEM_REASONS) })).min(1, "Pick which parts have the problem.").max(50),
  note: z.string().trim().max(2000).default(""),
});
const RefundItemsSchema = z.object({ item_ids: z.array(z.string().min(1).max(40)).min(1).max(50) });
const DisputeSchema = z.object({ note: z.string().trim().min(5, "Say why you disagree.").max(2000) });
const ResolveSchema = z.object({ refund_item_ids: z.array(z.string().min(1).max(40)).max(50).default([]), note: z.string().trim().min(3).max(2000) });
/** The Portal list (2026-12-16): search, sort, direction and page size on top of the status. */
const AdminQuerySchema = PaginationQuerySchema.extend({
  status: z.enum(["problem", "paid", "in_progress", "ready", "completed", "cancelled", "refunded", "all"]).default("problem"),
  q: z.string().trim().min(2).max(80).optional(),
  sort: z.enum(["ordered", "total"]).default("ordered"),
  dir: z.enum(["asc", "desc"]).default("desc"),
  pageSize: z.coerce.number().int().min(1).max(50).optional(),
}).transform((v) => ({ ...v, limit: v.pageSize ?? v.limit }));
const ops = requireAdmin({ role: ["admin_support", "admin_finance"] });

const ShopOrdersQuerySchema = PaginationQuerySchema.extend({ filter: z.enum(["to_send", "active", "done", "all"]).default("active") });

// --- customer: checkout ---------------------------------------------------

partsOrdersRouter.post(
  "/me/checkouts/preview",
  requireLaunched("parts"),
  authenticate(),
  asyncHandler(async (req, res) => {
    res.status(200).json(await checkout.previewCheckout(checkout.CheckoutInputSchema.parse(req.body)));
  }),
);

partsOrdersRouter.post(
  "/me/checkouts",
  requireLaunched("parts"),
  authenticate(),
  rateLimit({ bucket: "parts_checkout", limit: 20, windowSeconds: 3600, keyFn: byUser }),
  requireIdempotencyKey(),
  asyncHandler(async (req, res) => {
    const result = await checkout.createCheckout(req.auth!.sub, checkout.CheckoutInputSchema.parse(req.body), ctxOf(req));
    await req.idempotency!.complete(201, result);
    res.status(201).json(result);
  }),
);

partsOrdersRouter.get(
  "/me/checkouts/:checkoutId",
  authenticate(),
  asyncHandler(async (req, res) => {
    res.status(200).json(await checkout.getCheckout(req.auth!.sub, req.params.checkoutId as string));
  }),
);

partsOrdersRouter.post(
  "/me/checkouts/:checkoutId/pay",
  authenticate(),
  requireIdempotencyKey(),
  asyncHandler(async (req, res) => {
    const body = checkout.PaySchema.parse(req.body);
    const result = await checkout.payCheckout(req.auth!.sub, req.params.checkoutId as string, body, ctxOf(req));
    await req.idempotency!.complete(200, result);
    res.status(200).json(result);
  }),
);

partsOrdersRouter.post(
  "/me/checkouts/:checkoutId/cancel",
  authenticate(),
  requireIdempotencyKey(),
  asyncHandler(async (req, res) => {
    const result = await checkout.cancelCheckout(req.auth!.sub, req.params.checkoutId as string, ctxOf(req));
    await req.idempotency!.complete(200, result);
    res.status(200).json(result);
  }),
);

// --- customer: orders -----------------------------------------------------

partsOrdersRouter.get(
  "/me/parts-orders",
  authenticate(),
  asyncHandler(async (req, res) => {
    res.status(200).json(await orders.listMyStoreOrders(req.auth!.sub, PaginationQuerySchema.parse(req.query)));
  }),
);

partsOrdersRouter.get(
  "/me/parts-orders/:orderId",
  authenticate(),
  asyncHandler(async (req, res) => {
    res.status(200).json(await orders.getMyStoreOrder(req.auth!.sub, req.params.orderId as string));
  }),
);

// --- merchant: orders -----------------------------------------------------

partsOrdersRouter.get(
  "/merchant/parts-orders",
  authenticate(),
  asyncHandler(async (req, res) => {
    res.status(200).json(await orders.listShopOrders(req.auth!.sub, ShopOrdersQuerySchema.parse(req.query)));
  }),
);

partsOrdersRouter.get(
  "/merchant/parts-orders/:orderId",
  authenticate(),
  asyncHandler(async (req, res) => {
    res.status(200).json(await orders.getShopOrder(req.auth!.sub, req.params.orderId as string));
  }),
);

// --- PT8: fulfilment, problems, refunds ------------------------------------

const oid = (req: Request) => req.params.orderId as string;

partsOrdersRouter.post(
  "/merchant/parts-orders/:orderId/sent",
  authenticate(),
  asyncHandler(async (req, res) => {
    await fulfilment.markSent(req.auth!.sub, oid(req), ctxOf(req));
    res.status(200).json(await orders.getShopOrder(req.auth!.sub, oid(req)));
  }),
);

partsOrdersRouter.post(
  "/merchant/parts-orders/:orderId/handed-over",
  authenticate(),
  asyncHandler(async (req, res) => {
    await fulfilment.markHandedOver(req.auth!.sub, oid(req), ctxOf(req));
    res.status(200).json(await orders.getShopOrder(req.auth!.sub, oid(req)));
  }),
);

partsOrdersRouter.post(
  "/merchant/parts-orders/:orderId/refund-items",
  authenticate(),
  requireIdempotencyKey(),
  asyncHandler(async (req, res) => {
    const body = RefundItemsSchema.parse(req.body);
    await fulfilment.shopRefundItems(req.auth!.sub, oid(req), body.item_ids, ctxOf(req));
    const result = await orders.getShopOrder(req.auth!.sub, oid(req));
    await req.idempotency!.complete(200, result);
    res.status(200).json(result);
  }),
);

partsOrdersRouter.post(
  "/merchant/parts-orders/:orderId/dispute",
  authenticate(),
  asyncHandler(async (req, res) => {
    await fulfilment.shopDispute(req.auth!.sub, oid(req), DisputeSchema.parse(req.body).note, ctxOf(req));
    res.status(200).json(await orders.getShopOrder(req.auth!.sub, oid(req)));
  }),
);

partsOrdersRouter.post(
  "/me/parts-orders/:orderId/confirm",
  authenticate(),
  requireIdempotencyKey(),
  asyncHandler(async (req, res) => {
    await fulfilment.confirmOrder(req.auth!.sub, oid(req), ctxOf(req));
    const result = await orders.getMyStoreOrder(req.auth!.sub, oid(req));
    await req.idempotency!.complete(200, result);
    res.status(200).json(result);
  }),
);

partsOrdersRouter.post(
  "/me/parts-orders/:orderId/problem",
  authenticate(),
  asyncHandler(async (req, res) => {
    await fulfilment.reportProblem(req.auth!.sub, oid(req), ProblemSchema.parse(req.body), ctxOf(req));
    res.status(200).json(await orders.getMyStoreOrder(req.auth!.sub, oid(req)));
  }),
);

partsOrdersRouter.post(
  "/me/parts-orders/:orderId/cancel",
  authenticate(),
  requireIdempotencyKey(),
  asyncHandler(async (req, res) => {
    await fulfilment.cancelUnsent(req.auth!.sub, oid(req), ctxOf(req));
    const result = await orders.getMyStoreOrder(req.auth!.sub, oid(req));
    await req.idempotency!.complete(200, result);
    res.status(200).json(result);
  }),
);

partsOrdersRouter.get(
  "/admin/parts-orders",
  ops,
  asyncHandler(async (req, res) => {
    const q = AdminQuerySchema.parse(req.query);
    res.status(200).json(await orders.listAdminStoreOrders({ status: q.status, cursor: q.cursor, limit: q.limit, q: q.q, sort: q.sort, dir: q.dir }));
  }),
);

partsOrdersRouter.get(
  "/admin/parts-orders/:orderId",
  ops,
  asyncHandler(async (req, res) => {
    res.status(200).json(await orders.getAdminStoreOrder(oid(req)));
  }),
);

partsOrdersRouter.post(
  "/admin/parts-orders/:orderId/resolve",
  ops,
  requireIdempotencyKey(),
  asyncHandler(async (req, res) => {
    const body = ResolveSchema.parse(req.body);
    await fulfilment.opsResolve(oid(req), body, { adminId: req.admin!.id, ip: req.ip ?? null, requestId: req.requestId ?? null });
    const result = await orders.getAdminStoreOrder(oid(req));
    await req.idempotency!.complete(200, result);
    res.status(200).json(result);
  }),
);
