# R1 - Customer route splitting Implementation Plan

> **For agentic workers:** executed natively in one session (Opus 5.5), Fable reviews this plan and the finished diff. Steps use checkbox (`- [ ]`) syntax.

**Goal:** cut the customer app's first-route JS by making every route except Home lazy and splitting vendor code into its own chunk, with no visual change.

**Architecture:** copy the merchant pattern. `React.lazy` per page in `apps/customer/src/routes.tsx`, a `Suspense` with a quiet fallback around `SiteShell`'s `<Outlet />` and a second one for the four full-page auth screens, and `manualChunks` sending `node_modules` to a `vendor` chunk in `apps/customer/vite.config.ts`.

**Tech Stack:** Vite 5, React 18, React Router 6.28 (`createBrowserRouter`).

**Spec:** `docs/superpowers/specs/2026-12-06-cral-redesign-design.md` section 7; phase plan `docs/plans/redesign.md` entry R1.

## Global Constraints

- Customer first-route JS under 150 KB gzipped; LCP under 2.5 s Lighthouse mobile (slow 4G), under 4 s on 3G. A PR may not make either worse.
- No visual change in R1. Live flows (hire, drivers, buy and sell, M-Pesa pay) keep working.
- Build sessions do not run tsc/eslint/tests/gate; one `vite build` of `apps/customer` to measure is allowed. `shipper` runs the gate.
- No AI attribution in commits or PRs.

## Review Focus

1. **Deep link to a lazy page (e.g. `/cars/:id` shared on WhatsApp):** masthead paints at once, the page chunk follows; no blank screen. Covered by Suspense inside `SiteShell`, not around the whole router.
2. **Navigating between pages:** the fallback keeps the content area's height so the footer does not jump up to the masthead. Fallback is an empty block with `flex: 1` and `minHeight: "60vh"`, no text, no spinner.
3. **A chunk that fails to load after a deploy** (old tab, hashed file gone): falls into the existing keyed `ErrorBoundary` in `SiteShell` (Suspense sits inside it), so the masthead stays and navigating clears it. No new reload logic in R1 (flagged as follow-up).
4. **Auth screens outside `SiteShell`** (`/sign-in`, `/create-account`, `/forgot-password`, `/reset-password`) are lazy too, so they need their own `Suspense`; wrap each element in one shared `<Lazy>` helper so a missing boundary cannot throw.
5. **`tools/check-links.mjs`** reads `path:` literals from `routes.tsx`; the route objects keep their `path` strings unchanged so the gate's link check still sees every route.

There are no customer-app unit tests; verification is the build output, the link checker (run by the gate), and a dev-server click-through.

---

### Task 1: Lazy routes and Suspense

**Files:**
- Modify: `apps/customer/src/routes.tsx`
- Modify: `apps/customer/src/components/site/SiteShell.tsx`

**Interfaces:**
- Produces: `routes: RouteObject[]` (unchanged export, same paths, same nesting).

- [ ] **Step 1:** In `routes.tsx` keep eager: `SiteShell`, `Home`, `RequireAuth`, and the tiny redirect components (`HireRedirect`, `LegacyBrowseRedirect`, `LegacyBookRedirect`, `Navigate`) - a lazy redirect would add a round trip for a component of a few lines. Every page under `pages/` except `Home` becomes `const X = lazy(() => import("./pages/X.js").then((m) => ({ default: m.X })))`; `StoreOrders` and `StoreOrderPage` both come from `StoreOrderPage.js`.
- [ ] **Step 2:** In `SiteShell.tsx` wrap `<Outlet />` in `<Suspense fallback={<div aria-busy="true" style={{ flex: 1, minHeight: "60vh" }} />}>` inside the existing `ErrorBoundary`.
- [ ] **Step 3:** For the four auth routes outside `SiteShell`, wrap each element in `<Suspense fallback={null}>` (the auth pages are full-page; a blank frame for one chunk is quieter than a placeholder).
- [ ] **Step 4:** Commit: `Customer: lazy-load every route except Home`.

### Task 2: Vendor chunk and measurement

**Files:**
- Modify: `apps/customer/vite.config.ts`
- Modify: `docs/plans/redesign.md` (Baseline, Status)

- [ ] **Step 1:** Before Task 1, on the untouched tree: `npm run build -w apps/customer` (vite build only if tsc blocks) and record the entry chunk's raw and gzipped size from Vite's output.
- [ ] **Step 2:** Add `build.rollupOptions.output.manualChunks: (id) => (id.includes("node_modules") ? "vendor" : undefined)` with the merchant's comment.
- [ ] **Step 3:** Rebuild. First-route JS for Home = gzipped size of the entry chunk + `vendor` + any chunk the entry statically imports (read `dist/index.html` modulepreload links). Expected: under 150 KB gzipped; if not, record the real number and say so.
- [ ] **Step 4:** Lighthouse mobile LCP: run `npx lighthouse` against `vite preview` if Chrome and lighthouse are available locally (API calls will fail, so it measures the shell + Home); otherwise record "not measured" and why.
- [ ] **Step 5:** Fill "Baseline" in `docs/plans/redesign.md` with before/after numbers and set R1's status row to built.
- [ ] **Step 6:** Commit, then Fable diff review, then hand off to `shipper` (branch `feature/redesign-r1-route-split`).

## Changes after Fable's plan review (2026-12-06)

- `vendor` holds only React, React DOM, scheduler, React Router and `@tanstack/*`; every other library (the icons) stays with the pages that use it. A catch-all vendor chunk measured about 110 KB gzipped on its own.
- `main.tsx` listens for `vite:preloadError` and reloads once (10 s guard in `sessionStorage`, skipped offline): `React.lazy` keeps a failed chunk load, so a tab open across a deploy would otherwise be stuck on the error screen.
- `App.tsx` turns on `future.v7_startTransition`, so a navigation keeps the old page up until the next page's code arrives; the fallback shows only on a deep link. Fallback is an empty block `minHeight: 100vh`.
- Auth screens use one `<Auth>` Suspense helper (fallback `null`).
- Home prefetches `HireSearch` and `CarDetail` when idle (skipped on Data Saver), so the first tap on 3G isn't dead.
- Measurement: sizes for `/`, `/hire` and `/cars/:id` from a `--manifest` build; Lighthouse (median of 3, slow 4G default mobile and a 3G profile) on local `vite preview` before and after, same conditions, plus `cral.co.ke` as the live reference. The API is not running locally, so Home renders without data; the numbers compare the split, not a real visit. There is no dev customer site (`dev-app.cral.co.ke` is not up), so the real-site after-number waits for a deploy.
- Baseline build ran first, with `npx vite build` (no `tsc`).
