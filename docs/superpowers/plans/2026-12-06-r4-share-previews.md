# R4 Share previews and head tags - Implementation Plan

> **For agentic workers:** executed natively by the Opus build session
> (owner asleep, phases pre-authorised). Steps use `- [ ]`.

**Goal:** a shared listing link (`/cars/:id`, `/trucks/:id`,
`/machinery/:id`, `/drivers/:id`, `/buy/:id`) shows a title, description
and photo in WhatsApp; marketing pages carry their own head tags in the
static HTML.

**Architecture:** the customer `index.html` gets one marked head block
(`<!-- cral:head -->` ... `<!-- /cral:head -->`) holding title,
description, canonical and Open Graph tags. A new public API route
`GET /share/{kind}/{id}` reads the built `apps/customer/dist/index.html`
(re-read when its mtime changes) and replaces that block with the
listing's tags, every value HTML-escaped. Anything not a live public
listing gets the file's bytes unchanged, status 200. A small Vite plugin
writes `dist/<route>.html` per marketing route at build time with the
same block replaced. nginx (owner step) sends only the five listing
patterns to the API, falling back to the static shell if the API errors.

**Tech:** Express route + Vitest/Supertest; Vite plugin in
`apps/customer/vite.config.ts`. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-06-cral-redesign-design.md`
section 7 "SEO and share previews" and 10a; `docs/plans/redesign.md` R4.

## Global constraints

- Copy English only, short; no T&C detail (fees, deposit, cancellation).
- Never fabricate a trust signal: no "verified"/"checked" claims in
  preview text; a sample listing gets the plain shell (it must not
  preview as a real car).
- Money is integer cents; formatted here as `KES 3,500` (same as the
  customer's `formatMoney`).
- Contract first: `openapi/share.yaml` before the route.
- No user-agent sniffing: every caller gets the same HTML.
- Nothing touches the VPS; nginx is a written owner step.

## Review focus

1. Hidden/paused/deleted/unknown/sample listing, or a malformed id:
   plain shell, 200, no other listing's data. (Task 2 tests.)
2. A `<script>`, quote or `&` in make/model/name: inert, escaped. (Task 2.)
3. Customer rebuilt without API restart: new hashed assets served
   (mtime re-read). (Task 2 test rewrites the fixture.)
4. Built `index.html` missing (dev box has no customer build): 503 with a
   tiny text body, nginx falls back to the static shell. (Task 2 test.)
5. Kind/path mismatch (a truck id under `/cars/`): plain shell, so a
   preview never carries a URL the app redirects away from. (Task 2.)

---

### Task 1: Contract + head block in `index.html`

**Files:** create `openapi/share.yaml`; modify `apps/customer/index.html`.

- [ ] `openapi/share.yaml`: `GET /share/{kind}/{id}`, `kind` enum
  `cars|trucks|machinery|drivers|buy`, `id` string; `200 text/html`
  (always, filled or plain); `503 text/plain` when the built shell can't
  be read. Description says: public, no auth, not called by apps, nginx
  maps listing URLs here; plain shell for anything not public; values
  escaped; `Cache-Control: no-cache`.
- [ ] `index.html` head block, default (home) values:
  title `Cral - Cruz Ride Auto Limited`; description "Hire a car, truck,
  machinery or driver in Kenya, or buy a car. Owners checked by CRAL, pay
  by M-Pesa."; `og:site_name` Cral, `og:type` website, `og:title`,
  `og:description`, `og:url https://cral.co.ke/`, canonical, and
  `twitter:card summary`. No default `og:image` (no brand image in
  `public/` yet).

### Task 2: API share route (TDD)

**Files:** create `apps/api/src/lib/share-shell.ts`,
`apps/api/src/routes/share.ts`,
`apps/api/src/routes/__tests__/share.test.ts`; modify `app.ts`,
`.env.example`.

**Interfaces (`lib/share-shell.ts`):**
- `escapeHtml(s: string): string` (`& < > " '`).
- `interface HeadTags { title: string; description: string; url: string; image?: string | null }`
- `renderHead(html: string, tags: HeadTags): string | null` - replaces
  the marked block, null if markers missing.
- `readShell(): Promise<string | null>` - reads
  `CUSTOMER_INDEX_HTML` or the default `<repo>/apps/customer/dist/index.html`
  (repo found by walking up from `import.meta.url` until `apps/customer`
  exists; works from `src/` under tsx and from bundled `dist/server.js`);
  caches by mtime; null when unreadable.
- `setShellPathForTests(p: string | null)`.

**Route:** `GET /share/:kind/:id`. Lookups through the existing public
gates only: `baseCatalogQuery()` (vehicles, path must equal the
sitemap's `listingPath(type,id)`), `basePublicDriverQuery()`,
`basePublicSaleQuery()`. `m.is_sample` true -> plain. Id must match
`^(veh|drv|sal)_[0-9A-HJKMNP-TV-Z]{26}$` for its kind, else plain without
a query. Any lookup error -> plain (logged). Copy:
- vehicle: title `{make} {model} {year} for hire`; description
  `In {county}. From KES {n} a {unit}.` (unit rate as `unitRate`), or
  `In {county}. Ask for a price.` when quoted.
- driver: title `{display name}, driver for hire`; description
  `In {county}. From KES {n} a {day|hour|trip}.` (first set rate).
- sale: title `{make} {model} {year} for sale`; description
  `In {county}. KES {n}{, negotiable}.`
- title suffix ` - Cral`; og:image = `PUBLIC_API_URL` (default
  `https://api.cral.co.ke`) + first photo path, omitted with no photo;
  url = `CUSTOMER_SITE_URL` (default `https://cral.co.ke`) + path.
- Headers: `Content-Type: text/html; charset=utf-8`,
  `Cache-Control: no-cache`.

**Tests (`share.test.ts`, fixture shell written to a temp file):**
- live car: 200, title/description/og:image/og:url filled, hashed asset
  `<script>` from the fixture kept.
- title escaping: make `<script>alert(1)</script>` -> body has no
  `<script>alert`, has `&lt;script&gt;`.
- paused car, unapproved merchant, deleted (unknown id), malformed id,
  sample merchant, truck under `/cars/`: body equals the fixture bytes,
  status 200, no other id in the body.
- live driver and live sale listing filled; paused sale -> plain.
- fixture rewritten with new asset hash -> next response carries it.
- missing shell -> 503 text/plain.
- real `apps/customer/index.html` contains both markers exactly once.

### Task 3: Marketing head tags at build time

**Files:** create `apps/customer/src/lib/seo-pages.ts`,
`apps/customer/build/head-tags.ts`; modify `vite.config.ts`, the eight
marketing pages (`Home`, `HowItWorks`, `HowWeProtectYou`, `Corporate`,
`About`, `Help`, `Contact`, `Legal`).

- `seo-pages.ts`: `MARKETING_PAGES: Record<path, { title: string | null; description: string }>`,
  short English copy, no T&C detail. Pages read `title`/`description`
  from it (one source; build and runtime can't drift).
- `head-tags.ts`: same block replacement as the API (escape, markers);
  plugin `marketingHeads()` in `generateBundle`/`writeBundle` emits
  `dist/how-it-works.html`, ... (flat files; `/` stays `index.html`
  with home tags filled).
- Verification: `npm run build -w apps/customer`, grep
  `dist/about.html` for its title and the hashed script.

### Task 4: Docs

- `docs/decisions/deploy.md`: "Share previews (R4)" - how the API finds
  the shell per deploy, env keys, nginx snippet as owner step (listing
  regex locations proxied to `127.0.0.1:4100/share/...` with
  `proxy_intercept_errors` + fallback to `/index.html`; `try_files $uri
  $uri.html /index.html` for marketing pages); Vercel gets no previews.
- `docs/decisions/customer-portal.md` short note; `docs/plans/redesign.md`
  R4 built + status table.

### Task 5: Fable diff review, fix, hand off to `shipper`.
