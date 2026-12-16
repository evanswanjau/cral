import { Router, type Request } from "express";
import { z } from "zod";
import { requireAdmin } from "../../middleware/require-admin.js";
import { asyncHandler } from "../../lib/async-handler.js";
import { requireIdempotencyKey } from "../../middleware/idempotency.js";
import { safeContentType, safeDisposition } from "../../lib/uploads.js";
import * as admin from "./service.js";

export const adminBookingsRouter = Router();

// "Bookings" in the console nav was scoped to admin_support from the
// start (a support conversation needs to see a booking's state before
// anything else) - kept in step with that, not the admin_reviewer role
// vehicles/merchants/renters use.
const guard = requireAdmin({ role: "admin_support", queue: "bookings" });

function ctxOf(req: Request): admin.AdminContextInput {
  return { adminId: req.admin!.id, adminName: req.admin!.name, ip: req.ip ?? null, requestId: req.requestId ?? null };
}

const NoteSchema = z.object({ body: z.string().trim().min(1).max(2000) });
const FlagSchema = z.object({ reason: z.string().trim().min(1).max(300) });

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.").refine((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)), "Not a real date.");

/** `type=truck` or `type[]=truck&type[]=machine`: either shape, always a list out. */
const Types = z
  .union([z.enum(admin.BOOKING_TYPES), z.array(z.enum(admin.BOOKING_TYPES))])
  .transform((t) => (Array.isArray(t) ? [...new Set(t)] : [t]))
  .optional();

const ListQuerySchema = z
  .object({
    /** A tab; `all` or nothing means every status. */
    status: z.enum(["all", "pending", "confirmed", "on_hire", "completed", "cancelled"]).optional(),
    q: z.string().trim().min(2).max(80).optional(),
    type: Types,
    pickupFrom: Day.optional(),
    pickupTo: Day.optional(),
    requestedFrom: Day.optional(),
    requestedTo: Day.optional(),
    flagged: z.enum(["1", "true"]).optional(),
    sort: z.enum(["requested", "pickup", "total"]).default("requested"),
    dir: z.enum(["asc", "desc"]).default("desc"),
    cursor: z.string().optional(),
    pageSize: z.coerce.number().int().min(1).max(50).default(12),
  })
  .refine((v) => !v.pickupFrom || !v.pickupTo || v.pickupFrom <= v.pickupTo, {
    message: "pickupTo can't be before pickupFrom.",
    path: ["pickupTo"],
  })
  .refine((v) => !v.requestedFrom || !v.requestedTo || v.requestedFrom <= v.requestedTo, {
    message: "requestedTo can't be before requestedFrom.",
    path: ["requestedTo"],
  });

adminBookingsRouter.get(
  "/admin/bookings",
  guard,
  asyncHandler(async (req, res) => {
    const q = ListQuerySchema.parse(req.query);
    const result = await admin.listAdminBookings({
      pageSize: q.pageSize,
      sort: q.sort,
      dir: q.dir,
      ...(q.status && q.status !== "all" ? { tab: q.status } : {}),
      ...(q.q ? { q: q.q } : {}),
      ...(q.type ? { types: q.type } : {}),
      ...(q.pickupFrom ? { pickupFrom: q.pickupFrom } : {}),
      ...(q.pickupTo ? { pickupTo: q.pickupTo } : {}),
      ...(q.requestedFrom ? { requestedFrom: q.requestedFrom } : {}),
      ...(q.requestedTo ? { requestedTo: q.requestedTo } : {}),
      ...(q.flagged ? { flagged: true } : {}),
      ...(q.cursor ? { cursor: q.cursor } : {}),
    });
    res.status(200).json(result);
  }),
);

const SinceSchema = z.object({
  since: z.string().datetime({ offset: true }),
});

// Before `/:id`, or "new-count" would be read as a booking id.
adminBookingsRouter.get(
  "/admin/bookings/new-count",
  guard,
  asyncHandler(async (req, res) => {
    const { since } = SinceSchema.parse(req.query);
    res.status(200).json({ count: await admin.countBookingsSince(new Date(since)) });
  }),
);

adminBookingsRouter.get(
  "/admin/bookings/:id/photos/:documentId",
  guard,
  asyncHandler(async (req, res) => {
    const doc = await admin.readBookingPhoto(req.params.id as string, req.params.documentId as string);
    res.setHeader("Content-Type", safeContentType(doc.contentType));
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, max-age=300");
    res.setHeader("Content-Disposition", `${safeDisposition(doc.contentType)}; filename="${encodeURIComponent(doc.originalName)}"`);
    res.status(200).send(doc.body);
  }),
);

// The safe actions (2026-12-17): no money moves, nothing the renter or
// owner sees changes, every one audited. The resend texts a driver, so it
// takes an Idempotency-Key: a double-click must not send twice.
adminBookingsRouter.post(
  "/admin/bookings/:id/notes",
  guard,
  asyncHandler(async (req, res) => {
    const { body } = NoteSchema.parse(req.body);
    res.status(201).json(await admin.addBookingNote(req.params.id as string, body, ctxOf(req)));
  }),
);

adminBookingsRouter.put(
  "/admin/bookings/:id/flag",
  guard,
  asyncHandler(async (req, res) => {
    const { reason } = FlagSchema.parse(req.body);
    res.status(200).json({ flag: await admin.setBookingFlag(req.params.id as string, reason, ctxOf(req)) });
  }),
);

adminBookingsRouter.delete(
  "/admin/bookings/:id/flag",
  guard,
  asyncHandler(async (req, res) => {
    res.status(200).json({ flag: await admin.setBookingFlag(req.params.id as string, null, ctxOf(req)) });
  }),
);

adminBookingsRouter.post(
  "/admin/bookings/:id/resend-driver-sms",
  guard,
  requireIdempotencyKey(),
  asyncHandler(async (req, res) => {
    const result = await admin.resendDriverJobSms(req.params.id as string, ctxOf(req));
    await req.idempotency!.complete(200, result);
    res.status(200).json(result);
  }),
);

adminBookingsRouter.get(
  "/admin/bookings/:id",
  guard,
  asyncHandler(async (req, res) => {
    const result = await admin.getAdminBooking(req.params.id as string);
    res.status(200).json(result);
  }),
);
