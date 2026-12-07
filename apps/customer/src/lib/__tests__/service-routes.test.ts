import { isValidElement, type ReactElement } from "react";
import type { RouteObject } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { SERVICE_PATHS, gateView, gatedService } from "../service-routes.js";
import { routes } from "../../routes.js";
import { LaunchGate } from "../../components/routing/LaunchGate.js";

/**
 * Phase 7 C7: the launch switch (R2) still holds. Public garage, parts and
 * towing pages are behind `LaunchGate`; a customer's own requests, orders,
 * cars and checkout never are (`services.md` "Launch switch").
 */

function flatten(list: RouteObject[]): RouteObject[] {
  return list.flatMap((r) => [r, ...(r.children ? flatten(r.children) : [])]);
}
const all = flatten(routes);
const find = (path: string) => all.filter((r) => r.path === path);
const gateOf = (r: RouteObject): string | null => {
  const el = r.element;
  if (!isValidElement(el) || el.type !== LaunchGate) return null;
  return (el as ReactElement<{ service: string }>).props.service;
};

describe("the launch switch route table", () => {
  it("gates every public browse or start page on its own service", () => {
    expect(SERVICE_PATHS.filter((p) => p.gated).map((p) => [p.path, p.service])).toEqual([
      ["/garage", "garage"],
      ["/towing", "towing"],
      ["/parts", "parts"],
      ["/parts/c/:slug", "parts"],
      ["/parts/p/:id", "parts"],
      ["/cart", "parts"],
    ]);
  });

  it("never gates a customer's own requests, orders, cars or checkout", () => {
    for (const path of ["/garage/requests/:id", "/garage/orders/:id", "/my-cars", "/my-cars/:id", "/my-parts", "/checkout", "/parts-orders", "/parts-orders/:id"]) {
      expect(gatedService(path)).toBeNull();
    }
  });

  it("an unknown path is not gated", () => expect(gatedService("/hire")).toBeNull());
});

describe("routes.tsx follows the table", () => {
  for (const p of SERVICE_PATHS) {
    it(`${p.path} is ${p.gated ? `behind the ${p.service} switch` : "never gated"}`, () => {
      const hits = find(p.path);
      expect(hits).toHaveLength(1);
      expect(gateOf(hits[0]!)).toBe(p.gated ? p.service : null);
    });
  }

  it("no other route is gated", () => {
    const listed = new Set(SERVICE_PATHS.map((p) => p.path));
    for (const r of all) if (gateOf(r)) expect(listed.has(r.path ?? "")).toBe(true);
  });
});

describe("gateView (LaunchGate)", () => {
  it("nothing known yet: hold, never the page", () => expect(gateView({ ready: false, open: true })).toBe("hold"));
  it("off (production): Coming soon with Notify me", () => expect(gateView({ ready: true, open: false })).toBe("coming-soon"));
  it("on (local, dev): the page", () => expect(gateView({ ready: true, open: true })).toBe("page"));
});

describe("every garage, parts and towing route is in the table", () => {
  const prefixes = ["/garage", "/parts", "/cart", "/towing", "/my-cars", "/my-parts", "/checkout", "/parts-orders"];
  it("no service route is left out", () => {
    const listed = new Set(SERVICE_PATHS.map((p) => p.path));
    const service = all.map((r) => r.path ?? "").filter((p) => prefixes.some((x) => p === x || p.startsWith(`${x}/`)));
    expect(service.length).toBeGreaterThanOrEqual(SERVICE_PATHS.length);
    for (const p of service) expect(listed.has(p)).toBe(true);
  });
});
