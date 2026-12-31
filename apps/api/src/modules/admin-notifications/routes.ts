import { Router, type Request } from "express";
import { z } from "zod";
import { requireAdmin } from "../../middleware/require-admin.js";
import { asyncHandler } from "../../lib/async-handler.js";
import * as svc from "./service.js";

/**
 * The Portal bell (2026-12-17, `openapi/admin-notifications.yaml`). Any
 * admin may call these; each reads and changes only the caller's own rows,
 * which were written only for what the caller's role and queue can open.
 *
 * The unread count is the one the bell polls, so it doesn't bump the
 * session's idle clock (`touch: false`): an open, idle console still signs
 * out after 20 minutes.
 */
export const adminNotificationsRouter = Router();

const ListQuerySchema = z.object({
  status: z.enum(["unread", "all"]).optional(),
  /** Same filter as `status=unread`, for a caller that reads it as a flag. */
  unread: z.enum(["true", "false"]).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(12),
  cursor: z.string().max(500).optional(),
  /** Words in the title or body. */
  q: z.string().trim().min(2).max(80).optional(),
});

function ctxOf(req: Request): svc.NotificationCtx {
  return { adminId: req.admin!.id, ip: req.ip ?? null, requestId: req.requestId ?? null };
}

adminNotificationsRouter.get(
  "/admin/notifications",
  requireAdmin(),
  asyncHandler(async (req, res) => {
    const q = ListQuerySchema.parse(req.query);
    const tab = q.status ?? (q.unread === "true" ? "unread" : "all");
    res.status(200).json(await svc.listNotifications(req.admin!.id, { tab, limit: q.limit, cursor: q.cursor, q: q.q }));
  }),
);

adminNotificationsRouter.get(
  "/admin/notifications/unread-count",
  requireAdmin({ touch: false }),
  asyncHandler(async (req, res) => {
    res.status(200).json({ count: await svc.unreadCount(req.admin!.id) });
  }),
);

// Before `/:id/read`, or "read-all" would be read as an id.
adminNotificationsRouter.post(
  "/admin/notifications/read-all",
  requireAdmin(),
  asyncHandler(async (req, res) => {
    res.status(200).json(await svc.markAllRead(ctxOf(req)));
  }),
);

adminNotificationsRouter.post(
  "/admin/notifications/:id/read",
  requireAdmin(),
  asyncHandler(async (req, res) => {
    res.status(200).json(await svc.markRead(req.params.id as string, ctxOf(req)));
  }),
);
