import { webSession } from "./middleware/web-session.js";
import express, { type Express } from "express";
import cors from "cors";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import { httpSerializers, logger, requestLine } from "./lib/logger.js";
import { requestId } from "./middleware/request-id.js";
import { errorHandler, notFoundHandler } from "./middleware/error-handler.js";
import { healthRouter } from "./routes/health.js";
import { sitemapRouter } from "./routes/sitemap.js";
import { launchRouter } from "./routes/launch.js";
import { launchInterestRouter } from "./modules/launch-interest/routes.js";
import { shareRouter } from "./routes/share.js";
import { adminSettingsRouter } from "./modules/admin-settings/routes.js";
import { authRouter } from "./modules/auth/routes.js";
import { adminAuthRouter } from "./modules/admin-auth/routes.js";
import { adminVehiclesRouter } from "./modules/admin-vehicles/routes.js";
import { adminDriversRouter } from "./modules/admin-drivers/routes.js";
import { adminMerchantsRouter } from "./modules/admin-merchants/routes.js";
import { adminRentersRouter } from "./modules/admin-renters/routes.js";
import { adminBookingsRouter } from "./modules/admin-bookings/routes.js";
import { adminTeamRouter } from "./modules/admin-team/routes.js";
import { adminCommsRouter } from "./modules/admin-comms/routes.js";
import { adminServiceRequestsRouter } from "./modules/admin-service-requests/routes.js";
import { adminPayoutsRouter } from "./modules/admin-payouts/routes.js";
import { adminAgentsRouter } from "./modules/admin-agents/routes.js";
import { adminOutletsRouter } from "./modules/admin-outlets/routes.js";
import { adminSaleListingsRouter } from "./modules/admin-sale-listings/routes.js";
import { adminSearchRouter } from "./modules/admin-search/routes.js";
import { adminInboxRouter } from "./modules/admin-inbox/routes.js";
import { adminDashboardRouter } from "./modules/admin-dashboard/routes.js";
import { adminNotificationsRouter } from "./modules/admin-notifications/routes.js";
import { merchantRouter } from "./modules/merchant/routes.js";
import { vehiclesRouter } from "./modules/vehicles/routes.js";
import { driversRouter } from "./modules/drivers/routes.js";
import { outletsRouter } from "./modules/outlets/routes.js";
import { saleListingsRouter } from "./modules/sale-listings/routes.js";
import { saleFeesRouter } from "./modules/sale-fees/routes.js";
import { garageRouter } from "./modules/garage/routes.js";
import { partsCatalogRouter } from "./modules/parts-catalog/routes.js";
import { partsProductsRouter } from "./modules/parts-products/routes.js";
import { partsStoreRouter } from "./modules/parts-store/routes.js";
import { adminPartsRouter } from "./modules/admin-parts/routes.js";
import { partsOrdersRouter } from "./modules/parts-orders/routes.js";
import { catalogRouter } from "./modules/catalog/routes.js";
import { customerAccountRouter } from "./modules/customer-account/routes.js";
import { customerBookingsRouter } from "./modules/customer-bookings/routes.js";
import { serviceRequestsRouter } from "./modules/service-requests/routes.js";
import { bookingsRouter } from "./modules/bookings/routes.js";
import { paymentsRouter } from "./modules/payments/routes.js";
import { payoutsRouter } from "./modules/payouts/routes.js";
import { notificationsRouter } from "./modules/notifications/routes.js";
import { dashboardRouter } from "./modules/dashboard/routes.js";

/**
 * Allowed CORS origins. Defaults to the three local Vite dev ports so the
 * apps can talk to a locally-run API without a deploy; CORS_ORIGINS (a
 * comma-separated list) overrides this for staging/production.
 */
function corsOrigins(): string[] {
  const configured = process.env.CORS_ORIGINS;
  if (configured) return configured.split(",").map((o) => o.trim());
  return ["http://localhost:5173", "http://localhost:5174", "http://localhost:5175"];
}

export function createApp(): Express {
  const app = express();

  app.disable("x-powered-by");

  // One proxy hop — the platform edge (Railway/Render both put exactly one
  // in front of the app). Without this `req.ip` is the edge's address,
  // identical for every visitor, which silently turns every IP-keyed
  // rate-limit bucket into a single platform-wide one: five OTP requests an
  // hour for all users combined, ten sign-ups an hour, and no per-IP abuse
  // control at all. Deliberately `1` and not `true` — trusting the whole
  // X-Forwarded-For chain lets a caller spoof its own bucket by prepending
  // an address.
  app.set("trust proxy", 1);

  app.use(
    helmet({
      // The API serves JSON and the occasional PDF/CSV/image to a separate
      // origin; it has no pages of its own to frame or script. A restrictive
      // CSP plus COEP would only complicate serving those documents, so take
      // helmet's defaults (nosniff, no-referrer, frameguard, HSTS) and turn
      // off the ones that assume an HTML app or a single origin.
      //
      // crossOriginResourcePolicy defaults to "same-origin", which silently
      // blocks every <img src> on cral.co.ke/merchant.cral.co.ke pointed at
      // a vehicle/document photo on api.cral.co.ke - the browser treats an
      // <img> tag as a no-cors cross-origin load and drops it, while typing
      // the same URL into the address bar (a top-level navigation) is
      // unaffected by CORP and works fine. That mismatch is exactly what
      // made this look like a broken image instead of a policy block.
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: { policy: "cross-origin" },
    }),
  );
  app.use(requestId());
  app.use(
    cors({
      origin: corsOrigins(),
      // The customer and merchant apps sign in with an HttpOnly cookie
      // (middleware/web-session.ts), so CORS carries credentials - only
      // ever for the listed origins, never a wildcard. Bearer still works.
      credentials: true,
      allowedHeaders: ["Content-Type", "Authorization", "Idempotency-Key", "X-CRAL-Client"],
    }),
  );
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => req.requestId,
      serializers: httpSerializers,
      customLogLevel: (_req, res, err) => {
        if (err || res.statusCode >= 500) return "error";
        if (res.statusCode >= 400) return "warn";
        return "info";
      },
      // CORS preflights and the uptime probe are the two things that log a
      // lot and say nothing.
      autoLogging: {
        ignore: (req) => req.method === "OPTIONS" || req.url === "/health",
      },
      customSuccessMessage: (req, res, responseTime) =>
        requestLine(req, res, responseTime),
      customErrorMessage: (req, res) => requestLine(req, res),
    }),
  );
  app.use(express.json({ limit: "5mb" }));
  // One sign-in for both web apps: session cookies, plus the Origin check
  // on cookie-authenticated writes.
  app.use(webSession(corsOrigins));

  app.use(healthRouter);
  app.use(sitemapRouter);
  app.use(launchRouter);
  app.use(launchInterestRouter);
  app.use(shareRouter);
  app.use(authRouter);
  app.use(adminAuthRouter);
  app.use(adminVehiclesRouter);
  app.use(adminDriversRouter);
  app.use(adminMerchantsRouter);
  app.use(adminRentersRouter);
  app.use(adminBookingsRouter);
  app.use(adminTeamRouter);
  app.use(adminCommsRouter);
  app.use(adminServiceRequestsRouter);
  app.use(adminPayoutsRouter);
  app.use(adminAgentsRouter);
  app.use(adminOutletsRouter);
  app.use(adminSaleListingsRouter);
  app.use(adminSearchRouter);
  app.use(adminInboxRouter);
  app.use(adminDashboardRouter);
  app.use(adminNotificationsRouter);
  app.use(adminSettingsRouter);
  app.use(merchantRouter);
  app.use(vehiclesRouter);
  app.use(driversRouter);
  app.use(outletsRouter);
  app.use(saleListingsRouter);
  app.use(saleFeesRouter);
  app.use(garageRouter);
  app.use(partsCatalogRouter);
  app.use(partsProductsRouter);
  app.use(partsStoreRouter);
  app.use(adminPartsRouter);
  app.use(partsOrdersRouter);
  app.use(catalogRouter);
  app.use(customerAccountRouter);
  app.use(customerBookingsRouter);
  app.use(serviceRequestsRouter);
  app.use(bookingsRouter);
  app.use(paymentsRouter);
  app.use(payoutsRouter);
  app.use(notificationsRouter);
  app.use(dashboardRouter);

  app.use(notFoundHandler());
  app.use(errorHandler());

  return app;
}
