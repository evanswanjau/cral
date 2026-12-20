import { Router } from "express";
import { requireAdmin } from "../../middleware/require-admin.js";
import { asyncHandler } from "../../lib/async-handler.js";
import { adminDashboard, CHART_DAY_CHOICES, type ChartDays } from "./service.js";

export const adminDashboardRouter = Router();

// Any admin may ask; each section comes back only when the admin's role
// and queue can open its pages (openapi/admin-dashboard.yaml). Read-only:
// no audit row.
adminDashboardRouter.get(
  "/admin/dashboard",
  requireAdmin(),
  asyncHandler(async (req, res) => {
    const admin = req.admin!;
    // `?days=7|14|30` sets how far back the charts go; anything else is the default 14.
    const asked = Number(req.query.days);
    const span = (CHART_DAY_CHOICES as readonly number[]).includes(asked) ? (asked as ChartDays) : undefined;
    res.status(200).json(await adminDashboard({ id: admin.id, role: admin.role, queues: admin.queues }, new Date(), span));
  }),
);
