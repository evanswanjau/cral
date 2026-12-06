# R2 Launch Switch Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** one switch per service (garage, parts, towing) that closes only the public browse and create routes while off, so production can show "Coming soon" without cutting any live money flow.

**Architecture:** `platform_settings` key `launch.services` read through a 30 s in-memory cache (`lib/launch.ts`), with an env default. A `requireLaunched(service)` middleware is mounted per route on the browse/create routes only; routers stay mounted. Public `GET /launch`; owner-only `GET/PUT /admin/settings/launch` (audited in the same transaction, cache cleared on write). Customer, merchant and Ops apps read the switch.

**Tech Stack:** Express + Knex + Zod + Vitest/Supertest; Vite + React + TanStack Query.

**Spec:** `docs/superpowers/specs/2026-12-06-cral-redesign-design.md` sections 3 and 6; `docs/plans/redesign.md` R2.

## Global Constraints

- Copy English only, short, vague. Merchant copy uses `-` only. Pages set `usePageTitle`.
- No fabricated trust signals. Contract first. Audit row in the same transaction.
- Live flows keep working: hire, drivers, buy and sell, M-Pesa pay.
- Customer first-route JS stays under 150 KB gz; Home may not grow materially (the launch query is tiny, no new deps).
- Nothing touches production. The "list open orders on production" step becomes an owner step.

## Review Focus

1. Switch off while a customer has an open garage order, parts order or towing request: their order pages, pay, confirm, cancel and the M-Pesa callback all still work. Test: Task 2 "off keeps existing" cases.
2. A merchant who already has premises or a parts shop when the switch is off keeps Premises/Products/Jobs/Parts orders in the menu (hiding only applies to a sign-up pick with no data behind it). Test: Task 6 `navSections`/offering unit case.
3. Parallel test files share one test DB: the launch tests must never leave a switch off in the shared `launch.services` row. Test seam: `setLaunchSettingsKeyForTests()` (Task 1).
4. A non-owner Ops role (`admin_reviewer`, `admin_support`, …) calling `PUT /admin/settings/launch` gets 403 and writes no audit row. Test: Task 3.
5. `GET /launch` failing on the customer site (offline / API down): the site falls back to the build's static registry (all live), not a blank page. Covered by the hook's `placeholderData`/fallback in Task 5; checked by eye.

---

### Task 1: `lib/launch.ts` - read, cache, write

**Files:**
- Create: `apps/api/src/lib/launch.ts`
- Test: `apps/api/src/lib/__tests__/launch.test.ts`
- Modify: `.env.example` (add `LAUNCH_SERVICES_DEFAULT=` with a comment)

**Interfaces (produces):**
- `export const LAUNCH_SERVICE_KEYS = ["garage", "parts", "towing"] as const; export type LaunchService = (typeof LAUNCH_SERVICE_KEYS)[number];`
- `export type LaunchServices = Record<LaunchService, boolean>;`
- `export const LaunchServicesSchema` (zod strict object of three booleans).
- `export function launchDefault(): boolean` - `LAUNCH_SERVICES_DEFAULT` `"on"`/`"off"` wins; unset: `false` when `NODE_ENV === "production"`, else `true`.
- `export async function getLaunchServices(): Promise<LaunchServices>` - cached ~30 000 ms; a missing row or a missing/non-boolean key falls back to `launchDefault()` per key.
- `export async function isLaunched(s: LaunchService): Promise<boolean>`
- `export async function putLaunchServices(input: LaunchServices, admin: { adminId: string; requestId: string | null; ip: string | null }): Promise<LaunchServices>` - one transaction: read before, upsert row, `writeAuditEntry` (`action: "settings.launch_services_updated"`, `entityType: "platform_setting"`, `entityId: <key>`, before/after); then `clearLaunchCache()`.
- `export function clearLaunchCache(): void`
- `export function setLaunchSettingsKeyForTests(key: string): void` - also clears cache.

- [ ] Step 1: failing tests (each uses its own key `launch.services.test-<ulid>`): default all-on in test env; row `{garage:false}` gives `{garage:false, parts:true, towing:true}`; cached value survives a direct DB update until `clearLaunchCache()`; `putLaunchServices` writes the row, one `audit_log` row with that entity id and action, and the next `getLaunchServices()` returns the new value without a manual clear. `launchDefault()` with `NODE_ENV=production` and no override is false; `LAUNCH_SERVICES_DEFAULT=on` makes it true.
- [ ] Step 2: run `npx vitest run src/lib/__tests__/launch.test.ts -w apps/api` - FAIL (module missing).
- [ ] Step 3: implement.
- [ ] Step 4: run - PASS. Commit.

### Task 2: gate the public browse and create routes; `GET /launch`; sitemap

**Files:**
- Create: `apps/api/src/middleware/require-launched.ts`, `apps/api/src/routes/launch.ts`, `openapi/launch.yaml`
- Modify: `apps/api/src/app.ts` (mount `launchRouter`), `apps/api/src/routes/sitemap.ts`, `apps/api/src/modules/parts-store/routes.ts`, `apps/api/src/modules/parts-orders/routes.ts`, `apps/api/src/modules/garage/routes.ts`, `apps/api/src/modules/service-requests/routes.ts`; note the 404 in `customer-parts.yaml`, `customer-garage.yaml`, `customer-services.yaml`.
- Test: `apps/api/src/routes/__tests__/launch.test.ts`, extend `apps/api/src/routes/__tests__/sitemap.test.ts`

**Interfaces:**
- `export function requireLaunched(service: LaunchService): RequestHandler` - when off, `next(new ApiError(404, …))` with the unknown-route envelope from `notFoundHandler()` (`type: "not_found"`, `code: "route_not_found"`), so a closed route looks like any unknown route.
- `GET /launch` -> `200 { services: { garage: bool, parts: bool, towing: bool } }`, `Cache-Control: no-store`, no auth.

Gated (mounted first in each route's chain, before `authenticate()`):
- garage: `POST /me/garage-requests`
- parts: `GET /parts/products`, `GET /parts/products/:productId`, `GET /parts/products/:productId/reviews`, `POST /me/parts-requests`, `POST /me/checkouts/preview`, `POST /me/checkouts`
- towing: `POST /services/towing`

Left open on purpose: every `/me/*` read and action on an existing request/order/checkout (incl. `/me/checkouts/:id/pay`, accept quote, extras, confirm, problem, cancel, reviews of a bought item), product photos (order pages show them), `POST /parts/products/:id/reports`, `/catalog/*` reference data, `/me/cars`, all `/merchant/*`, all `/admin/*`, both payment callbacks.

- [ ] Step 1: failing tests in `launch.test.ts`, using `setLaunchSettingsKeyForTests` + a direct row insert + `clearLaunchCache()`:
  - `GET /launch` all on by default; reflects a row with towing off.
  - all off: `GET /parts/products` 404, `GET /parts/products/:id` 404, `POST /services/towing` (signed-in) 404, `POST /me/garage-requests` 404, `POST /me/parts-requests` 404, `POST /me/checkouts/preview` 404, `POST /me/checkouts` 404; each body has `error.code === "route_not_found"`.
  - off keeps existing: a towing request filed while on, then switch off: `GET /me/service-requests/:id` 200 and `POST /me/service-requests/:id/cancel` 200; `GET /me/garage-requests`, `GET /me/garage-orders`, `GET /me/parts-orders` 200; `POST /payments/daraja/callback` and `POST /payments/coopbank/callback` do not answer 404 (send the same body the existing callback tests use for an unknown checkout); `GET /catalog/part-categories` 200.
  - sitemap: all on lists `/towing`, `/garage`, `/parts`; with garage off, `/garage` is absent and the other two present.
- [ ] Step 2: run - FAIL.
- [ ] Step 3: write `openapi/launch.yaml` (`GET /launch`, schema `LaunchServices`, 404 note listing the gated routes); add the middleware, router, gates, sitemap filter (`STATIC_PATHS` entries get an optional `service?: LaunchService`, filtered by `getLaunchServices()`).
- [ ] Step 4: run launch + sitemap + service-requests + parts-store + garage tests - PASS. Commit.

### Task 3: Ops endpoint - owner only, audited

**Files:**
- Create: `openapi/admin-settings.yaml` (`GET` and `PUT /admin/settings/launch`), `apps/api/src/modules/admin-settings/routes.ts`
- Modify: `apps/api/src/app.ts`
- Test: `apps/api/src/modules/admin-settings/__tests__/launch-settings.test.ts`

**Interfaces:**
- `GET /admin/settings/launch` - any signed-in admin (`requireAdmin()`), returns `{ services: LaunchServices }` (Ops sees state).
- `PUT /admin/settings/launch` - `requireAdmin({ role: "admin_super" })`, body `{ services: LaunchServices }` (strict), returns `{ services }`. No `Idempotency-Key` (moves no money; repeating it is harmless), same as `PUT /admin/settings/sale-fee-bands`.

- [ ] Step 1: failing tests (own test key): super PUT `{garage:false,parts:true,towing:true}` -> 200, `GET /launch` immediately shows garage false (cache cleared), one `audit_log` row `settings.launch_services_updated` with before/after; `admin_reviewer`, `admin_support`, `admin_finance` PUT -> 403 and no new audit row; renter token -> 401; bad body (`garage: "yes"`, missing key, extra key) -> 422; reviewer GET -> 200.
- [ ] Step 2: run - FAIL. Step 3: implement. Step 4: PASS. Commit.

### Task 4: Ops "Services" switch card

**Files:**
- Create: `apps/admin/src/pages/settings/ServicesTab.tsx`, `apps/admin/src/lib/launch-api.ts`
- Modify: `apps/admin/src/pages/Settings.tsx` (tab `services`, label "Services", after Invoicing)

Card: three rows (Garage, Parts, Towing), each "Live" / "Coming soon" with a switch. Non-owner: read-only rows and one line "Only the owner can change this." Owner: toggling asks to confirm ("Take garage live?" / "Close garage to new customers?"), PUT, invalidate `["launch-settings"]`. Loading, error states. No test file (admin app has no component tests); checked by build.

- [ ] Implement, commit.

### Task 5: customer reads `GET /launch`

**Files:**
- Create: `apps/customer/src/lib/launch.ts` (`fetchLaunch()`, `useLaunch(): LaunchServices` - TanStack Query key `["launch"]`, `staleTime` 30 s, falls back to all-on while loading or on error), `apps/customer/src/components/routing/LaunchGate.tsx`, `apps/customer/src/pages/ComingSoon.tsx`
- Modify: `apps/customer/src/lib/services.ts` (add `withLaunch(services, launch): Service[]` turning an off garage/parts/towing entry into a `ComingService` and `useServices(): { live: LiveService[]; coming: ComingService[] }`), `Footer.tsx`, `ServiceTabs.tsx`, `ServiceDoors.tsx` default, `Home.tsx`, `routes.tsx`, `pages/parts/MyParts.tsx` (hide the new-request form while parts is off).

Gate with `<LaunchGate service=… />` (renders `ComingSoon` when off, else the page): `/towing`, `/garage`, `/parts`, `/parts/c/:slug`, `/parts/p/:id`, `/cart`, `/checkout`. Not gated: `/garage/requests/:id`, `/garage/orders/:id`, `/my-parts` list, `/parts-orders*`, `/my-cars*`.

Fallback is "all live" only while loading or on error, deliberately: the API is the guard (closed routes 404), the client is display. ComingSoon copy: service label, "Coming soon", one line "We're getting it ready.", link home. `usePageTitle`. Notify me form is R3.

- [ ] Unit test `withLaunch` in `apps/customer/src/lib/__tests__/services.test.ts` if the customer app has a vitest setup; otherwise rely on typecheck. Implement, commit.

### Task 6: merchant hides off offerings

**Files:**
- Create: `apps/merchant/src/lib/launch.ts` (`useLaunch()`, same shape and fallback)
- Modify: `apps/merchant/src/lib/use-offering.ts`, `apps/merchant/src/components/onboarding/steps/WhatYouOffer.tsx`

Rules:
- Onboarding step 1: `garage` hidden while garage is off and `parts` hidden while parts is off, unless already picked (so it can be unticked).
- Menu: while garage is off, `showPremises` comes only from real premises (`outlets.counts.all > 0`), not the sign-up pick; `garageOnly` with no premises falls back to the normal branch. While parts is off, `showProducts` comes only from a real parts shop.
- A merchant with premises or a parts shop keeps the full menu (existing orders).

Extract the rule as a pure `applyLaunch(input: OfferingInput, has: { premises: boolean; partsShop: boolean }, launch): OfferingInput` in `nav-sections.ts`; unit test it in `apps/merchant/src/components/portal/__tests__/nav-sections.test.ts` if a merchant vitest setup exists.

- [ ] Implement, commit.

### Task 7: docs

- `docs/plans/redesign.md`: R2 status built; replace the production-listing step with an owner step.
- `docs/decisions/services.md`, `garage.md`, `parts.md`, `admin-ops.md`: the switch, what it closes, who flips it.
- `docs/decisions/deploy.md`: `LAUNCH_SERVICES_DEFAULT` (owner step: `on` in `/srv/cral-dev/.env`; leave unset in `/srv/cral/.env`).

## Owner steps (report)

1. Before the first production deploy carrying R2: list open garage/parts orders and towing requests on production (R2 closes new ones only; existing ones keep working).
2. Add `LAUNCH_SERVICES_DEFAULT=on` to `/srv/cral-dev/.env` (dev runs `NODE_ENV=production`), or flip the switches in dev Ops.

## Fable plan review (folded in)

- Coming soon for towing and garage still shows a signed-in customer's own requests (`YourTowRequests`, `YourGarageRequests`): the quote email links to `/towing`.
- `/checkout` is not gated on the client (a paying checkout lives in component state); the API already closes create and preview.
- `vitest.config.ts` pins `LAUNCH_SERVICES_DEFAULT=on`; `/launch` is `no-store`.
- Client fallback: last known value from localStorage, else off for display (never advertise a closed service); gated routes show a loader until the first answer.
- Merchant: `showPremises` = real outlets, or a garage pick while garage is on, or a parts pick while parts is on (`garage_only` also means parts-only). `/join/garages` and `/join/parts` and a remembered `?offer=` for an off service are ignored/closed.
- Owner role = `admin_super` (no separate owner role); recorded in `admin-ops.md`.
- Dev VPS runs `NODE_ENV=production`, so dev starts closed after the merge until the owner sets `LAUNCH_SERVICES_DEFAULT=on` in `/srv/cral-dev/.env` or flips the switch in dev Ops (owner step; dev only, not customer-facing).

## Fable diff review (fixed)

- Audit-row assertions count per admin (rows are append-only); 404 test labels its own calls; Co-op callback added.
- `putLaunchServices` caches the value it wrote (no stale re-read race).
- `LaunchGate` lazy-loads Coming soon (Home chunk unchanged); `/checkout` shows Coming soon in its form stage only; onboarding waits for the switch before applying `?offer=`.
- Accepted as is: a first-ever visit shows garage, parts and towing as closed until `GET /launch` answers (never advertise unconfirmed); Coming soon has no noindex (the sitemap drops those pages).
