import { Router, type Request } from "express";
import { z } from "zod";
import { ApiError } from "@cral/types";
import { asyncHandler } from "../../lib/async-handler.js";
import { rateLimit } from "../../middleware/rate-limit.js";
import { requireAdmin } from "../../middleware/require-admin.js";
import { requireIdempotencyKey } from "../../middleware/idempotency.js";
import { LAUNCH_SERVICE_KEYS } from "../../lib/launch.js";
import { InterestSchema, OptOutSchema, addInterest, optOut } from "./service.js";
import { SendSchema, countInterest, sendLaunchMessage } from "./admin.js";

/**
 * "Notify me" (Phase 7 R3): openapi/launch.yaml (public) and
 * openapi/admin-launch-interest.yaml (Ops). The public answers never
 * depend on whether a contact was already listed, and carry no count.
 */
export const launchInterestRouter = Router();

const ServiceParam = z.enum(LAUNCH_SERVICE_KEYS);
const publicCtx = (req: Request) => ({ ip: req.ip ?? null, requestId: req.requestId ?? null });
const ctxOf = (req: Request) => ({ adminId: req.admin!.id, ip: req.ip ?? null, requestId: req.requestId ?? null });

launchInterestRouter.post(
  "/launch/interest",
  // Generous per IP: many Kenyan mobile users share one carrier address.
  rateLimit({ bucket: "launch_interest", limit: 60, windowSeconds: 3600 }),
  asyncHandler(async (req, res) => {
    await addInterest(InterestSchema.parse(req.body), publicCtx(req));
    res.status(202).json({});
  }),
);

launchInterestRouter.post(
  "/launch/interest/opt-out",
  rateLimit({ bucket: "launch_interest_opt_out", limit: 120, windowSeconds: 3600 }),
  asyncHandler(async (req, res) => {
    await optOut(OptOutSchema.parse(req.body).token, publicCtx(req));
    res.status(204).end();
  }),
);

launchInterestRouter.get(
  "/admin/launch-interest",
  requireAdmin(),
  asyncHandler(async (_req, res) => {
    res.status(200).json(await countInterest());
  }),
);

launchInterestRouter.post(
  "/admin/launch-interest/:service/send",
  requireAdmin({ role: "admin_super" }),
  requireIdempotencyKey(),
  asyncHandler(async (req, res) => {
    const service = ServiceParam.safeParse(req.params.service);
    if (!service.success) {
      throw new ApiError({ status: 404, type: "not_found", code: "route_not_found", message: "No such service." });
    }
    const result = await sendLaunchMessage(service.data, SendSchema.parse(req.body), ctxOf(req));
    await req.idempotency!.complete(202, result);
    res.status(202).json(result);
  }),
);
