import { Router, type Request } from "express";
import { z } from "zod";
import { PaginationQuerySchema } from "@cral/types";
import { requireAdmin } from "../../middleware/require-admin.js";
import { requireIdempotencyKey } from "../../middleware/idempotency.js";
import { asyncHandler } from "../../lib/async-handler.js";
import { safeContentType, safeDisposition } from "../../lib/uploads.js";
import type { AdminContextInput } from "../admin-vehicles/service.js";
import * as admin from "./service.js";

/** Driver review - openapi/admin-drivers.yaml. `admin_reviewer` + the `drivers` queue; `admin_super` bypasses both. */
export const adminDriversRouter = Router();
const guard = requireAdmin({ role: "admin_reviewer", queue: "drivers" });

/** The Portal list (2026-12-16): `status` is the newer name for `filter`; `pageSize` for `limit`. */
const QueueQuerySchema = PaginationQuerySchema.extend({
  filter: z.enum(admin.DRIVER_QUEUE_FILTERS as [string, ...string[]]).optional(),
  status: z.enum(admin.DRIVER_QUEUE_FILTERS as [string, ...string[]]).optional(),
  q: z.string().trim().min(2).max(80).optional(),
  sort: z.enum(["submitted", "name"]).default("submitted"),
  dir: z.enum(["asc", "desc"]).default("asc"),
  pageSize: z.coerce.number().int().min(1).max(50).optional(),
}).transform((v) => ({ ...v, filter: v.status ?? v.filter ?? "open", limit: v.pageSize ?? v.limit }));
const DocumentDecisionSchema = z.object({
  decision: z.enum(["accept", "reject"]),
  note: z.string().max(2000).optional(),
});
const DriverDecisionSchema = z.object({
  action: z.enum(["approve", "request_changes", "reject"]),
  note: z.string().max(2000).optional(),
});

function ctxOf(req: Request): AdminContextInput {
  return { adminId: req.admin!.id, adminName: req.admin!.name, ip: req.ip ?? null, requestId: req.requestId ?? null };
}

adminDriversRouter.get(
  "/admin/drivers",
  guard,
  asyncHandler(async (req, res) => {
    const q = QueueQuerySchema.parse(req.query);
    res.status(200).json(await admin.listDriverQueue({ filter: q.filter, cursor: q.cursor, limit: q.limit, q: q.q, sort: q.sort, dir: q.dir }));
  }),
);

adminDriversRouter.get(
  "/admin/drivers/:driverId",
  guard,
  asyncHandler(async (req, res) => {
    res.status(200).json(await admin.getDriverCase(req.params.driverId as string));
  }),
);

adminDriversRouter.get(
  "/admin/drivers/:driverId/documents/:documentId",
  guard,
  asyncHandler(async (req, res) => {
    const doc = await admin.readDriverDocument(req.params.driverId as string, req.params.documentId as string);
    res.setHeader("Content-Type", safeContentType(doc.contentType));
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, max-age=300");
    res.setHeader("Content-Disposition", `${safeDisposition(doc.contentType)}; filename="${encodeURIComponent(doc.originalName)}"`);
    res.status(200).send(doc.body);
  }),
);

// The photo (DR2) - shown on the case, not a document and not decided.
adminDriversRouter.get(
  "/admin/drivers/:driverId/photo",
  guard,
  asyncHandler(async (req, res) => {
    const photo = await admin.readDriverPhoto(req.params.driverId as string);
    res.setHeader("Content-Type", safeContentType(photo.contentType));
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, max-age=300");
    res.setHeader("Content-Disposition", "inline");
    res.status(200).send(photo.body);
  }),
);

adminDriversRouter.post(
  "/admin/drivers/:driverId/documents/:kind/decision",
  guard,
  requireIdempotencyKey(),
  asyncHandler(async (req, res) => {
    const body = DocumentDecisionSchema.parse(req.body);
    const result = await admin.decideDriverDocument(
      req.params.driverId as string,
      req.params.kind as string,
      body.decision,
      body.note ?? null,
      ctxOf(req),
    );
    await req.idempotency!.complete(200, result);
    res.status(200).json(result);
  }),
);

adminDriversRouter.post(
  "/admin/drivers/:driverId/decision",
  guard,
  requireIdempotencyKey(),
  asyncHandler(async (req, res) => {
    const body = DriverDecisionSchema.parse(req.body);
    const result = await admin.decideDriver(req.params.driverId as string, body.action, body.note ?? null, ctxOf(req));
    await req.idempotency!.complete(200, result);
    res.status(200).json(result);
  }),
);
