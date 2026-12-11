import type { LaunchKey } from "./launch.js";

/**
 * Which garage, parts and towing paths sit behind the launch switch (R2,
 * `docs/decisions/services.md` "Launch switch"), in one table so a test
 * can hold `routes.tsx` to it (Phase 7 C7).
 *
 * Gated: the public pages that browse or start something. Coming soon
 * with Notify me while the service is off.
 *
 * Never gated: a customer's own requests, orders and cars, and
 * `/checkout` (a payment in progress lives in its state). An order or
 * payment that exists must keep working if a service is switched off;
 * the API closes new ones itself.
 */
export interface ServicePath {
  path: string;
  service: LaunchKey;
  gated: boolean;
}

export const SERVICE_PATHS: readonly ServicePath[] = [
  { path: "/garage", service: "garage", gated: true },
  { path: "/towing", service: "towing", gated: true },
  { path: "/parts", service: "parts", gated: true },
  { path: "/parts/c/:slug", service: "parts", gated: true },
  { path: "/parts/p/:id", service: "parts", gated: true },
  { path: "/cart", service: "parts", gated: true },
  { path: "/garage/requests/:id", service: "garage", gated: false },
  { path: "/garage/orders/:id", service: "garage", gated: false },
  { path: "/my-cars", service: "garage", gated: false },
  { path: "/my-cars/:id", service: "garage", gated: false },
  { path: "/my-parts", service: "parts", gated: false },
  { path: "/checkout", service: "parts", gated: false },
  { path: "/parts-orders", service: "parts", gated: false },
  { path: "/parts-orders/:id", service: "parts", gated: false },
];

/** The service a path is gated on, or null when it is never gated. */
export function gatedService(path: string): LaunchKey | null {
  const hit = SERVICE_PATHS.find((p) => p.path === path);
  return hit?.gated ? hit.service : null;
}

/** What `LaunchGate` shows: nothing yet, the Coming soon page, or the page. */
export function gateView(launch: { ready: boolean; open: boolean }): "hold" | "coming-soon" | "page" {
  if (!launch.ready) return "hold";
  return launch.open ? "page" : "coming-soon";
}
