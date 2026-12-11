# R6 - App shells Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** put the three apps in their new frames: customer header with service tabs and a short footer, merchant bottom tabs / slim rail derived from what the merchant offers plus a PWA manifest, and the Ops grouped menu with role scoping, Ctrl-K over a new `GET /admin/search`, and a side panel for lookups.

**Architecture:** shells only - the pages inside keep rendering v1. The v2 components (R5) become importable as `@cral/ui/v2`. The tab and menu rules are pure functions with vitest tests (merchant `nav-sections.ts` neighbour, admin `ops-menu.ts`); the components only render them. Search is one read-only API module whose result kinds are filtered by the same role + queue rules the target pages' routes enforce.

**Tech Stack:** existing only. Express + Knex + Zod + Vitest/Supertest; Vite + React apps; `packages/ui` v2.

**Spec:** `docs/superpowers/specs/2026-12-06-cral-redesign-design.md` section 5 (5.1 front door tabs, 5.2 app shell and tabs, 5.3 menu, search, side panel); `docs/plans/redesign.md` R6 entry, Review focus 4 and 5.

**Status of the design:** the R5 preview is **not yet approved by the owner**. Everything here follows that unapproved preview; keep shell styling in the shell files (no page restyles) so it is cheap to adjust.

## Global Constraints

- Brand fixed: colours from `tokens.ts` / `v2.css` vars, Archivo / Instrument Sans / IBM Plex Mono self-hosted, status = glyph + word, -14 deg skew only for paid/boosted (none in a shell).
- Copy: English only, short, vague. No T&C detail (fees, deposit, cancellation, claims, commission) on screen.
- Merchants never see the commission % or a hirer's deposit - not in tabs, More, manifest.
- Merchant copy uses `-` only, no em or en dashes. Merchant page titles stay "Merchant: ...".
- Icons, not emojis (Phosphor stays inside merchant pages; shells use the v2 `Icon`).
- Never fabricate a trust signal: a tab badge is only a count of things waiting on this person.
- Contract first (`openapi/admin-search.yaml` before the route). IDs prefixed ULID, errors `ApiError`. Search is a capped top-N, not a list: no paging params at all (never offset).
- Tap targets >= 44 px, visible focus, WCAG AA, reduced-motion fallback (v2.css already covers `cr-` classes).
- Customer first-route JS stays under 150 KB gz (R1 baseline `/` 115 KB); a shell may not make it worse by more than a few KB.
- Live flows keep working: hire, drivers, buy and sell, M-Pesa pay, the launch switch (R2) hiding garage/parts/towing.
- No service worker. No new framework, no fourth portal.

## Review Focus

1. **A merchant who offers several things, while data is loading** - counts arrive at different times; the tab order must not reorder as counts change, only when an offering is added. Test: same offerings with different counts give the same tab ids (Task 3).
2. **A reviewer whose queues do not include a page** - the menu must not show a link whose API answers 403; and `/` must not land on a page the role cannot open. Test: reviewer with queues `["renters"]` sees Review > Renters only (Task 4).
3. **Search by a phone typed the Kenyan way** (`0712 345 678`, `+254712345678`, `254712345678`) finds the same person. Test: three spellings, one hit (Task 2).
4. **Search text with `%` or `_`** must not match everyone. Test: `q=%%` returns no person hits (Task 2).
5. **A narrow role searching** must not get hits for pages it cannot open (finance searching a `CB-` ref). Test: finance gets `[]` for a booking ref (Task 2).

---

### Task 1: `@cral/ui/v2` export and link-capable nav pieces

**Files:**
- Modify: `packages/ui/package.json` (add `"exports": { ".": "./src/index.ts", "./v2": "./src/v2/index.ts" }`; keep `main`/`types`)
- Modify: `packages/ui/src/v2/BottomTabs.tsx`, `packages/ui/src/v2/index.ts` (drop the "not exported yet" note), `packages/ui/src/v2/v2.css`
- Create: `packages/ui/src/v2/NavTabs.tsx`

**Interfaces:**
- Produces: `LinkLike = ComponentType<{ href: string; className?: string; "aria-current"?: "page"; children: ReactNode; onClick?: () => void }>`
- `BottomTabItem` gains `href?: string`. `NavProps` gains `linkAs?: LinkLike`. An item with `href` renders through `linkAs` (default plain `<a>`); an item without one stays a button calling `onChange(id)`. `value` still marks `aria-current="page"`.
- `NavTabs({ items: { id: string; label: string; href: string; icon?: IconName; external?: boolean }[]; value: string | null; label: string; linkAs?: LinkLike; tone?: "light" | "dark" })` - a `<nav aria-label>` of links with the R5 sliding underline bar (measured, like `Tabs`), `aria-current="page"` on the active one, row scrolls sideways inside itself, no tablist roles (these are links). `external` items render a plain `<a>`.

- [ ] Step 1: Add `exports`; check `apps/*` import only `@cral/ui` (no deep paths) - `grep -rn "@cral/ui/" apps` returns nothing.
- [ ] Step 2: Implement `linkAs`/`href` in `BottomTabs`/`Rail` and `NavTabs` + `.cr-navtabs*` CSS (reuse `.cr-tab`/`.cr-tabs__bar` look; `tone="dark"` for the transparent home masthead: white text, white bar).
- [ ] Step 3: Add `NavTabs` and a link-mode `BottomTabs` to `preview/pages/Components.tsx`.
- [ ] Step 4: `npx tsc --noEmit -p packages/ui` clean. Commit `R6: @cral/ui/v2 export, link tabs and nav`.

### Task 2: `GET /admin/search` (contract first)

**Files:**
- Create: `openapi/admin-search.yaml`
- Create: `apps/api/src/modules/admin-search/{routes.ts,service.ts}`, `apps/api/src/modules/admin-search/__tests__/admin-search.test.ts`
- Modify: `apps/api/src/app.ts` (mount `adminSearchRouter`)

**Interfaces:**
- `GET /admin/search?q=` - `requireAdmin()` (any role). `q`: trimmed, 2-80 chars, else 400 `validation_error` field `q`.
- Response `200 { data: SearchHit[] }`, at most 5 per kind, in kind order booking, vehicle, sale, merchant, person.
- `SearchHit = { kind: "booking" | "vehicle" | "sale" | "merchant" | "person"; id: string; ref: string | null; title: string; detail: string | null; status: string | null }`
  - booking: ref `CB-…`, title "<make> <model>", detail hirer full name, status booking status.
  - vehicle: ref listing `H-…`, title "<make> <model> <year>", detail registration, status listing status.
  - sale: ref `S-…`, title "<make> <model> <year>", detail null, status listing status.
  - merchant: ref null, title company name or "first surname", detail user phone, status "approved" | "pending".
  - person: ref null, title users.full_name, detail phone, status null.
- Who sees which kind (`admin_super` sees all; else role AND queue, same as the page routes):
  booking `admin_support` + queue `bookings`; vehicle `admin_reviewer` + `vehicles`; sale `admin_reviewer` + `sales`; merchant `admin_reviewer` + `merchants`; person `admin_reviewer` + `renters`. Exported as `SEARCH_ACCESS` and `canSee(admin: AdminContext, kind)`.
- What `q` means (first match wins):
  - `^H-?\d{6}-?\d{3}$` (any case) -> normalise to `H-YYMMDD-NNN`; the vehicle with that `listing_ref` and its 5 newest bookings.
  - `^CB-?\d{6}-?\d{3}$` -> booking by `ref` (also old `CB-1234` shape: `^CB-?\d{3,5}$`).
  - `^S-?\d{6}-?\d{3}$` -> sale listing by `ref`.
  - `normalizePhone(q)` (lib/identifier.ts) non-null -> users with that phone: person hit, plus the merchant whose `user_id` is that user.
  - otherwise name: `ILIKE '%q%'` with `%`, `_`, `\` escaped, on `users.full_name` (person) and on merchants' `company_name`, `first_name || ' ' || surname`, and the owner's `full_name` (merchant).
- No audit row (read-only GET, same as every admin list).

- [ ] Step 1: Write `openapi/admin-search.yaml` (path, params, `SearchHit`, 400/401 envelopes).
- [ ] Step 2: Write failing tests (seed with `createTestAdmin`, `createVerifiedTestUser`, a merchant + vehicle with `listing_ref` `H-<today>-9xx` unique per run, a booking with ref `CB-…`):
  - `finds a booking by its car's H- ref` - support with `["bookings"]`: `data` contains `{ kind: "booking", ref: <CB ref> }`.
  - `finds a booking by its CB- ref typed without hyphens` - `q=cb2609…` finds it.
  - `finds a person by phone, any spelling` - reviewer with `["renters"]`: `0712…`, `+254712…`, `254712…` each return one `person` hit with that id.
  - `scopes kinds by role and queue` - finance searching the CB ref gets `data: []`; reviewer with `["renters"]` gets no `vehicle` hit for the H- ref; super gets vehicle and booking.
  - `treats % and _ as text` - reviewer `["renters"]`, `q=%%` returns no person hits.
  - `rejects a 1-char q` 422 field `q`; no token 401.
- [ ] Step 3: Implement service + routes; mount in `app.ts`.
- [ ] Step 4: Run `npm run test -w apps/api -- admin-search` - PASS. Commit `R6: GET /admin/search (contract, service, tests)`.

### Task 3: Merchant tabs, rail and PWA manifest

**Files:**
- Create: `apps/merchant/src/components/portal/tab-bar.ts`, `apps/merchant/src/lib/__tests__/tab-bar.test.ts`
- Create: `apps/merchant/src/components/portal/AppNav.tsx` (rail + bottom tabs + More sheet), `apps/merchant/public/manifest.webmanifest`, `apps/merchant/public/icon-192.png` (resized from `icon-512.png`)
- Modify: `apps/merchant/src/layouts/AppLayout.tsx` (swap `SideNav` for `AppNav`), `apps/merchant/src/responsive.css`, `apps/merchant/index.html` (manifest link, `theme-color` `#0F23A8`), `apps/merchant/src/main.tsx` or AppNav (import `@cral/ui/v2`)
- Keep: `SideNav.tsx` deleted only if nothing else imports it; `ProfileMenu` unchanged ("Switch to buying" stays).

**Interfaces:**
- Consumes: `OfferingInput`, `NavCounts`, `NavItem`, `navSections`, `isDriverOnly`, `fleetKind`, `FLEET_WORDS` from `nav-sections.ts`.
- Produces:
  - `type Offering = "fleet" | "drivers" | "garage" | "parts" | "selling"`
  - `OFFERING_ORDER: Offering[] = ["fleet", "drivers", "garage", "parts", "selling"]` (sign-up order, `OFFER_ORDER` collapsed: cars/trucks/machinery -> fleet).
  - `offerings(input: OfferingInput): Offering[]` - fleet when `vehicleCount > 0` or the merchant falls in `navSections`' default (fleet) branch; drivers when `isDriverOnly`; garage when `showPremises`; parts when `showProducts`; selling when `showSales`. In `OFFERING_ORDER`, never by count.
  - `interface Tab { id: string; label: string; to: string; icon: IconName; badge?: number }`
  - `merchantTabs(input: OfferingInput, counts: NavCounts): { tabs: Tab[]; more: NavItem[] }` - `tabs` = Today (`/`, home) + first two of the offerings' candidates + Payouts (`/payouts`) or Fees (`/sales/fees`) when `offerings` is exactly `["selling"]` + More (`id: "more"`, no `to`). `more` = `navSections(...)` minus Dashboard and minus every item a tab already covers (by `to`).
  - Candidates per offering: fleet `Bookings /bookings` (badge `bookingCount`), `<FLEET_WORDS label> /vehicles`; drivers `Jobs /bookings` (badge `bookingCount`), `Profile /drivers` (badge `driverActionCount`); garage `Quotes /garage/requests` (badge `quoteRequestCount`), `Jobs /garage/orders` (badge `garageJobCount`); parts `Orders /parts-orders` (badge `partsOrderCount`), `Products /products` (badge `productActionCount`); selling `For sale /sales` (badge `saleActionCount`). Deduped by `to`. (No merchant-wide Viewings page exists yet, so seller-only reads Today · For sale · Fees · More; Viewings joins when its M-PR builds the page.)
  - Badge only from the waiting counts above; never the vehicle total.
  - `activeTab(pathname: string, tabs: Tab[]): string` - longest `to` prefix match (`/` only exact), else `"more"`.

- [ ] Step 1: Failing tests in `tab-bar.test.ts`:
  - fleet owner -> ids/labels `Today, Bookings, Vehicles, Payouts, More`; trucks-only -> `Trucks`.
  - driver only -> `Today, Jobs, Profile, Payouts, More`.
  - seller only -> `Today, For sale, Fees, More`.
  - `keeps the order when counts change` - fleet+garage+selling with `vehicleCount` 1 vs 40 and every count 0 vs 9: same `tabs.map(t => t.id)`.
  - `changes only when an offering is added` - fleet then fleet+selling: tabs unchanged (selling falls to More); garage-only then garage+fleet: fleet's tabs take the top two.
  - `more never repeats a tab` - no `more[i].to` equals a tab `to`.
  - `no commission or deposit anywhere in the shell` - for every offering combination, no tab or More label matches `/%|commission|deposit/i`, and `public/manifest.webmanifest` text doesn't either.
  - `activeTab` - `/bookings/bk_1` -> bookings tab; `/` -> today; `/settings` -> more.
- [ ] Step 2: Run `npm run test -w apps/merchant -- tab-bar` - FAIL.
- [ ] Step 3: Implement `tab-bar.ts`.
- [ ] Step 4: Run again - PASS.
- [ ] Step 5: `AppNav`: from 761 px a `Rail` (84 px, left, sticky) of `tabs` with `linkAs` = router `Link`; under 761 px `BottomTabs` fixed to the bottom (main gets bottom padding 68 px + safe area). More opens a v2 `Sheet` (phone) / `SidePanel` (desktop) listing `more` as links with their badges, then Help, then "Switch to buying" (same `customerSiteUrl` as ProfileMenu), closing on navigation. The header (logo, ProfileMenu) stays.
- [ ] Step 6: `manifest.webmanifest`: `name` "CRAL Merchant", `short_name` "CRAL", `start_url` "/", `scope` "/", `display` "standalone", `background_color` "#FAFBFC", `theme_color` "#0F23A8", icons 192 and 512 (`purpose: "any"`). `<link rel="manifest">` in `index.html`. No service worker.
- [ ] Step 7: Screenshots at 390 and 1280 (headless CDP helper) on the dev merchant app. Commit `R6: merchant bottom tabs, slim rail, More, PWA manifest`.

### Task 4: Ops grouped menu, Ctrl-K, side panel

**Files:**
- Create: `apps/admin/src/components/console/ops-menu.ts`, `apps/admin/src/components/console/__tests__/ops-menu.test.ts`, `apps/admin/vitest.config.ts`
- Create: `apps/admin/src/components/console/CommandPalette.tsx`, `apps/admin/src/lib/search-api.ts`
- Modify: `apps/admin/src/components/console/SideNav.tsx` (render `opsMenu`), `Masthead.tsx` (a Search button showing "Ctrl K"), `apps/admin/src/layouts/AppLayout.tsx` (palette + panel; pass `me` not only role; index redirect to first visible link), `apps/admin/src/App.tsx` (index route), `apps/admin/package.json` (`"test": "vitest run"`), `tools/gate.mjs` (test step adds `npm run test -w apps/admin`)

**Interfaces:**
- `type OpsGroupId = "inbox" | "review" | "orders" | "money" | "people" | "comms"`
- `interface Access { roles: AdminRole[]; queue?: string }` (`roles: []` = super only)
- `canOpen(me: { role: AdminRole; assigned_queues: string[] }, a: Access): boolean` - super always; else role in `roles` and (no queue or queue in `assigned_queues`).
- `interface OpsLink { to: string; label: string; superLabel?: string; end?: boolean; access: Access; built: boolean }`
- `OPS_MENU: { id: OpsGroupId; label: string; icon: IconName; links: OpsLink[] }[]` and `OPS_PINNED: OpsLink[]` (Settings):
  - Inbox: `/inbox` Inbox, all roles, `built: false` (O1).
  - Review: Vehicles {reviewer, vehicles}, Drivers {reviewer, drivers}, Outlets {reviewer, outlets}, Car sales {reviewer, sales}, Parts {reviewer, parts}, Renters {reviewer, renters}.
  - Orders: Bookings {support, bookings}, Services {[support, reviewer], services}, Garage jobs and parts {[support, finance]}, Parts orders {[support, finance]}, Disputes (unbuilt).
  - Money: Payouts {finance}, Invoicing (unbuilt).
  - People: Merchants {reviewer, merchants}, My merchants / super "Agent sign-ups" {sales} `end: true`. ("Add merchant" is the button already inside My merchants; the nav item goes.)
  - Comms: Bulk email and SMS, Templates, Logs - `roles: []`.
  - Pinned: Settings `roles: []`.
- `opsMenu(me): { groups: { id; label; icon; links: OpsLink[] }[]; pinned: OpsLink[] }` - built links the person can open; a group with none is dropped.
- `firstLink(me): string` - first link of `opsMenu(me)`, or `/profile` when none.
- `searchAdmin(q: string): Promise<{ data: SearchHit[] }>` (types copied from the contract).

- [ ] Step 1: Failing tests in `ops-menu.test.ts`:
  - super sees groups `review, orders, money, people, comms` (inbox unbuilt) and pinned Settings.
  - reviewer with all review queues sees `review` (+ `orders` > Services only with `services`, + `people` > Merchants only with `merchants`), never `money`/`comms`/Settings.
  - reviewer with `["renters"]` sees only Review > Renters; `firstLink` = `/renters`.
  - finance sees `orders` (Garage jobs and parts, Parts orders) and `money` (Payouts), never `review`.
  - sales sees only `people` > My merchants; `firstLink` = `/my-merchants`.
  - support without `bookings` queue gets no Bookings link.
- [ ] Step 2: Add admin vitest config + script; run `npm run test -w apps/admin` - FAIL. Then implement `ops-menu.ts` - PASS.
- [ ] Step 3: `SideNav` renders groups as collapsible sections (open when a child is active; Comms behaviour kept), Settings pinned at the bottom, renters-waiting count kept on Renters. Keep the console's existing look (C styles); v2 `Icon` for group icons.
- [ ] Step 4: `CommandPalette`: opens on Ctrl-K / Cmd-K (`preventDefault`) and the Masthead button; `useDialog` focus trap; combobox input + listbox, arrow keys + Enter, 250 ms debounce, nothing sent under 2 chars; states: idle hint "Search by ref, phone or name", loading, empty "Nothing you can open matches", error, offline (`useOnline`).
  - Enter on `vehicle` / `sale` -> navigate full page (`/vehicles/:id`, `/sales/:id`) - reviews stay full page.
  - Enter on `booking` / `merchant` / `person` -> close palette, open v2 `SidePanel` titled with the ref or name, showing kind, ref (mono), title, detail, status (glyph + word via `StatusBadge` when the status maps, else plain text) and an "Open full page" link (`/bookings/:id`, `/merchants/:id`, `/renters/:id`). The list underneath stays where it was.
- [ ] Step 5: `/` index redirect uses `firstLink(me)` (moved into `AppLayout`, since it knows `me`). Agents' path guard unchanged.
- [ ] Step 6: Screenshot at 1280 with the dev API; commit `R6: Ops grouped menu, Ctrl-K search, lookup side panel`.

### Task 5: Customer header and footer

**Files:**
- Create: `apps/customer/src/components/site/header-tabs.ts`
- Modify: `apps/customer/src/components/site/Masthead.tsx`, `Footer.tsx`, `apps/customer/src/index.css` (`.cral-mast` layout only)
- Delete if unused afterwards: `apps/customer/src/components/subsite/ServiceTabs.tsx`, `site/HireMenu.tsx` (check imports first)

**Interfaces:**
- `headerTabs(live: LiveService[]): { id: string; label: string; href: string; icon: IconName; external?: boolean }[]` - fixed first six: Cars `/hire?type=cars`, Trucks `/hire?type=trucks`, Machinery `/hire?type=machinery`, Drivers `/drivers` (if `drivers` live), Buy a car `/buy` (if `selling` live), Sell your car `sellYourCarHref()` external (if `selling` live); then Towing, Garage, Parts only when live (R2 switch). Hire entries show while `hire` is live.
- `activeHeaderTab(pathname: string, search: string): string | null` - `/hire?type=X` -> X; `/cars/*`, `/trucks/*`, `/machinery/*` -> that type; `/drivers*` -> drivers; `/buy*` -> buy; `/towing`, `/garage`, `/parts*`, `/my-parts` -> that service; else null.

- [ ] Step 1: `Masthead` keeps logo, transparent-on-home behaviour, AccountMenu / Sign in, "Earn with CRAL"; the tabs row becomes v2 `NavTabs` (`tone="dark"` while transparent) with a router `Link` adapter. Import from `@cral/ui/v2` (adds v2.css to the customer bundle).
- [ ] Step 2: `Footer` copy, short and English only: a one-line blurb "One place for everything a vehicle needs in Kenya.", phone + email (44 px targets kept), three short columns - Services (the live header tabs), Help (Questions and answers, Contact us, Terms and privacy), CRAL (About us, How it works, Earn with CRAL) - and "© 2026 Cruz Ride Auto Limited, Nairobi". Drops the hire-agreement line (terms detail) and the papers claim paragraph.
- [ ] Step 3: Build the customer app (`npm run build -w apps/customer`) and compare the `/` first-route gz to 115 KB; note the number. Screenshots at 390 and 1280 on home and `/hire`. Commit `R6: customer header with service tabs, short footer`.

### Task 6: Docs, review, ship

- [ ] Step 1: `docs/plans/redesign.md` status R6 built (follows the unapproved R5 preview); `docs/decisions/admin-ops.md` (grouped menu, role + queue scoping, `/admin/search`, side panel for lookups, Add merchant moved inside My merchants, index lands on first link); `docs/decisions/merchant-portal.md` (tab rule, More, PWA manifest no SW, Viewings tab deferred); `openapi` index if one lists files; `deploy.md` gate now runs admin tests.
- [ ] Step 2: Fable reviews the whole diff; fix what it finds.
- [ ] Step 3: Hand off to `shipper` (branch `feature/redesign-r6-app-shells`). Known flakes (`idempotency.test.ts`, shared-DB `users_phone` collision): rerun once.
