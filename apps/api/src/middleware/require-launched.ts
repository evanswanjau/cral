import type { NextFunction, Request, RequestHandler, Response } from "express";
import { isLaunched, type LaunchService } from "../lib/launch.js";
import { notFoundHandler } from "./error-handler.js";

/**
 * Closes one public browse or create route while its service's launch
 * switch is off (R2, `lib/launch.ts`). The answer is the same 404 an
 * unknown route gets, so a closed service looks like no service at all.
 *
 * Mount it only on the public browse and create routes, first in the
 * chain. Never on a route that serves an existing order or request, a
 * payment callback, or a merchant or admin route: those stay open while
 * the switch is off (docs/decisions/services.md).
 */
export function requireLaunched(service: LaunchService): RequestHandler {
  const notFound = notFoundHandler();
  return (req: Request, res: Response, next: NextFunction) => {
    isLaunched(service).then(
      (on) => (on ? next() : notFound(req, res)),
      (err: unknown) => next(err),
    );
  };
}
