import { Router, type Request } from "express";
import { z } from "zod";
import { PaginationQuerySchema } from "@cral/types";
import { requireAdmin } from "../../middleware/require-admin.js";
import { requireIdempotencyKey } from "../../middleware/idempotency.js";
import { asyncHandler } from "../../lib/async-handler.js";
import { sendPhoto } from "../outlets/routes.js";
import type { AdminContextInput } from "../admin-vehicles/service.js";
import * as admin from "./service.js";

/**
 * Parts product moderation - openapi/admin-parts.yaml (Phase 5 PT5).
 * `admin_reviewer` + the `parts` queue; `admin_super` bypasses both.
 * Decisions, takedowns, report resolutions and seller pauses take an
 * `Idempotency-Key`, like the other review consoles.
 */
export const adminPartsRouter = Router();
const guard = requireAdmin({ role: "admin_reviewer", queue: "parts" });

/** The Portal list (2026-12-16): `status` is the newer name for `filter`; `pageSize` for `limit`. */
const QueueQuerySchema = PaginationQuerySchema.extend({
  filter: z.enum(admin.PARTS_QUEUE_FILTERS as [string, ...string[]]).optional(),
  status: z.enum(admin.PARTS_QUEUE_FILTERS as [string, ...string[]]).optional(),
  q: z.string().trim().min(2).max(80).optional(),
  sort: z.enum(["submitted", "price", "title"]).default("submitted"),
  dir: z.enum(["asc", "desc"]).default("asc"),
  pageSize: z.coerce.number().int().min(1).max(50).optional(),
}).transform((v) => ({ ...v, filter: v.status ?? v.filter ?? "open", limit: v.pageSize ?? v.limit }));
const ReportQuerySchema = PaginationQuerySchema.extend({
  filter: z.enum(admin.PARTS_REPORT_FILTERS).default("open"),
});
const ChecklistSchema = z.object({
  item_id: z.string().min(1).max(40),
  result: z.enum(["pending", "pass", "flag"]),
  note: z.string().max(2000).nullable().optional(),
});
const DecisionSchema = z.object({
  action: z.enum(["approve", "request_changes", "reject"]),
  note: z.string().max(2000).optional(),
});
const NoteSchema = z.object({ note: z.string().max(2000) });
const ResolveSchema = z.object({
  action: z.enum(["dismiss", "take_down"]),
  note: z.string().max(2000).optional(),
});

function ctxOf(req: Request): AdminContextInput {
  return { adminId: req.admin!.id, adminName: req.admin!.name, ip: req.ip ?? null, requestId: req.requestId ?? null };
}
const id = (req: Request) => req.params.productId as string;
const BASE = "/admin/parts/products";

adminPartsRouter.get(
  BASE,
  guard,
  asyncHandler(async (req, res) => {
    const q = QueueQuerySchema.parse(req.query);
    res.status(200).json(await admin.listPartsQueue({ filter: q.filter, cursor: q.cursor, limit: q.limit, q: q.q, sort: q.sort, dir: q.dir }));
  }),
);

adminPartsRouter.get(
  `${BASE}/:productId`,
  guard,
  asyncHandler(async (req, res) => {
    res.status(200).json(await admin.getPartsCase(id(req)));
  }),
);

adminPartsRouter.get(
  `${BASE}/:productId/photos/:photoId`,
  guard,
  asyncHandler(async (req, res) => {
    sendPhoto(res, await admin.readCasePhoto(id(req), req.params.photoId as string));
  }),
);

adminPartsRouter.post(
  `${BASE}/:productId/assign`,
  guard,
  asyncHandler(async (req, res) => {
    res.status(200).json(await admin.assignPartsCase(id(req), ctxOf(req)));
  }),
);

adminPartsRouter.post(
  `${BASE}/:productId/checklist`,
  guard,
  asyncHandler(async (req, res) => {
    res.status(200).json(await admin.setPartsCheck(id(req), ChecklistSchema.parse(req.body), ctxOf(req)));
  }),
);

adminPartsRouter.post(
  `${BASE}/:productId/decision`,
  guard,
  requireIdempotencyKey(),
  asyncHandler(async (req, res) => {
    const body = DecisionSchema.parse(req.body);
    const result = await admin.decidePartsCase(id(req), body.action, body.note ?? null, ctxOf(req));
    await req.idempotency!.complete(200, result);
    res.status(200).json(result);
  }),
);

adminPartsRouter.post(
  `${BASE}/:productId/take-down`,
  guard,
  requireIdempotencyKey(),
  asyncHandler(async (req, res) => {
    const body = NoteSchema.parse(req.body);
    const result = await admin.takeDownProduct(id(req), body.note, ctxOf(req));
    await req.idempotency!.complete(200, result);
    res.status(200).json(result);
  }),
);

adminPartsRouter.get(
  "/admin/parts/reports",
  guard,
  asyncHandler(async (req, res) => {
    const q = ReportQuerySchema.parse(req.query);
    res.status(200).json(await admin.listPartsReports({ filter: q.filter, cursor: q.cursor, limit: q.limit }));
  }),
);

adminPartsRouter.post(
  "/admin/parts/reports/:reportId/resolve",
  guard,
  requireIdempotencyKey(),
  asyncHandler(async (req, res) => {
    const body = ResolveSchema.parse(req.body);
    const result = await admin.resolvePartsReport(req.params.reportId as string, body.action, body.note ?? null, ctxOf(req));
    await req.idempotency!.complete(200, result);
    res.status(200).json(result);
  }),
);

adminPartsRouter.post(
  "/admin/merchants/:merchantId/parts-pause",
  guard,
  requireIdempotencyKey(),
  asyncHandler(async (req, res) => {
    const body = NoteSchema.parse(req.body);
    const result = await admin.pauseMerchantParts(req.params.merchantId as string, body.note, ctxOf(req));
    await req.idempotency!.complete(200, result);
    res.status(200).json(result);
  }),
);

adminPartsRouter.post(
  "/admin/merchants/:merchantId/parts-resume",
  guard,
  requireIdempotencyKey(),
  asyncHandler(async (req, res) => {
    const result = await admin.resumeMerchantParts(req.params.merchantId as string, ctxOf(req));
    await req.idempotency!.complete(200, result);
    res.status(200).json(result);
  }),
);
