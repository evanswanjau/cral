import { Router, type Request } from "express";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler.js";
import { validateBody } from "../../lib/validate.js";
import { requireAdmin } from "../../middleware/require-admin.js";
import { isHirePaymentRequired, putHirePaymentRequired } from "../../lib/hire-settings.js";
import { LaunchServicesSchema, getLaunchServices, putLaunchServices } from "../../lib/launch.js";

/**
 * Ops Settings -> Services (R2): the launch switch.
 * openapi/admin-settings.yaml. Any Ops role can read it, so staff know
 * what customers see; only the owner (`admin_super`) can flip it, and the
 * flip is audited in the same transaction (`lib/launch.ts`).
 *
 * No `Idempotency-Key`: it moves no money, and repeating the same PUT
 * changes nothing (same footing as `PUT /admin/settings/sale-boost-packages`).
 */
export const adminSettingsRouter = Router();

const PutLaunchSchema = z.object({ services: LaunchServicesSchema }).strict();

const PutHireSchema = z.object({ payment_required: z.boolean() }).strict();

const adminCtx = (req: Request) => ({ adminId: req.admin!.id, requestId: req.requestId ?? null, ip: req.ip ?? null });

adminSettingsRouter.get(
  "/admin/settings/launch",
  requireAdmin(),
  asyncHandler(async (_req, res) => {
    res.status(200).json({ services: await getLaunchServices() });
  }),
);

adminSettingsRouter.put(
  "/admin/settings/launch",
  requireAdmin({ role: "admin_super" }),
  validateBody(PutLaunchSchema),
  asyncHandler(async (req, res) => {
    const { services } = req.body as z.infer<typeof PutLaunchSchema>;
    res.status(200).json({ services: await putLaunchServices(services, adminCtx(req)) });
  }),
);

/** Hire safety HS3: whether an accepted hire must be paid to keep its dates and to start (`lib/hire-settings.ts`). */
adminSettingsRouter.get(
  "/admin/settings/hire",
  requireAdmin(),
  asyncHandler(async (_req, res) => {
    res.status(200).json({ payment_required: await isHirePaymentRequired() });
  }),
);

adminSettingsRouter.put(
  "/admin/settings/hire",
  requireAdmin({ role: "admin_super" }),
  validateBody(PutHireSchema),
  asyncHandler(async (req, res) => {
    const { payment_required } = req.body as z.infer<typeof PutHireSchema>;
    res.status(200).json({ payment_required: await putHirePaymentRequired(payment_required, adminCtx(req)) });
  }),
);
