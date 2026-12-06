import { Router } from "express";
import { z } from "zod";
import { requireAdmin } from "../../middleware/require-admin.js";
import { asyncHandler } from "../../lib/async-handler.js";
import { adminSearch } from "./service.js";

export const adminSearchRouter = Router();

const QuerySchema = z.object({
  q: z
    .string({ required_error: "Type at least 2 characters." })
    .trim()
    .min(2, "Type at least 2 characters.")
    .max(80, "Search is limited to 80 characters."),
});

// Any admin may search; the service drops every kind whose page the
// admin's role and queues can't open (openapi/admin-search.yaml).
adminSearchRouter.get(
  "/admin/search",
  requireAdmin(),
  asyncHandler(async (req, res) => {
    const { q } = QuerySchema.parse(req.query);
    const admin = req.admin!;
    const data = await adminSearch({ role: admin.role, queues: admin.queues }, q);
    res.status(200).json({ data });
  }),
);
