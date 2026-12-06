import { Router } from "express";
import { asyncHandler } from "../lib/async-handler.js";
import { getLaunchServices } from "../lib/launch.js";

/**
 * `GET /launch` (openapi/launch.yaml): which not-yet-launched services are
 * open, for the customer and merchant apps. Public, no auth, nothing
 * private in it.
 */
export const launchRouter = Router();

launchRouter.get(
  "/launch",
  asyncHandler(async (_req, res) => {
    // No HTTP cache on top of the server's own ~30 s one: a flip in Ops
    // should reach visitors within about a minute, not stack three caches.
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json({ services: await getLaunchServices() });
  }),
);
