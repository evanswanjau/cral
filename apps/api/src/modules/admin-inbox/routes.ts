import { Router } from "express";
import { requireAdmin } from "../../middleware/require-admin.js";
import { asyncHandler } from "../../lib/async-handler.js";
import { adminInbox } from "./service.js";

export const adminInboxRouter = Router();

// Any admin may ask; the service counts only the queues the admin's role
// and queues can open (openapi/admin-inbox.yaml). Read-only: no audit row.
adminInboxRouter.get(
  "/admin/inbox",
  requireAdmin(),
  asyncHandler(async (req, res) => {
    const admin = req.admin!;
    res.status(200).json(await adminInbox({ id: admin.id, role: admin.role, queues: admin.queues }));
  }),
);
