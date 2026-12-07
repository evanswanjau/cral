# C1 - Home and hire search Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> **CRAL rule:** build sessions never run `tsc`, `eslint`, the tests or the build. "Run" steps below are done by the `shipper` agent's `npm run gate`; the build session writes the test first, then the code, and hands off. Perf measurement (Task 6) is done by a sub-agent, not the build session.

**Goal:** Redesign the customer Home (search hero with morphing service tabs, one quiet Coming soon row) and `/hire` results (county and type chips, v2 one-photo cards, every data state) on the approved R5 preview, inside the perf budget.

**Architecture:** Pure rules live in small `.ts` modules with node tests (`lib/home-search.ts`, `lib/coming-soon.ts`, `components/hire/hire-chips.ts`, `components/hire/listing-card-props.ts`). Screens are rebuilt from `@cral/ui/v2` components; `RollText` moves from the preview into v2 so the app and the preview share it. Screen CSS ports the preview's `pv-hero`/`pv-search`/`pv-soon`/`pv-filters` rules into app CSS files, `@container` turned into `@media`.

**Tech Stack:** Vite + React 18 + TS, TanStack Query, React Router 6, `@cral/ui/v2`, Vitest (node env, `react-dom/server` for markup checks).

**Spec:** `docs/superpowers/specs/2026-12-06-cral-redesign-design.md` §5.1, §6, §7; `docs/plans/redesign.md` C1; source of every screen value: `packages/ui/preview/screens/Home.tsx` and `HireSearch.tsx` (approved 2026-12-07, approach B).

## Global Constraints

- Brand fixed; values from `packages/ui/src/v2/v2.css` tokens (`--cr-*`), never guessed. Archivo wdth 110, control heights 52/44/36, radii 4/8/12, ink `#1A1F2B`.
- -14° skew only on paid/boosted, once per surface. Home has no skew at all (the old hero's red skewed rule goes).
- Copy: English only, short, vague; no T&C detail (fees, deposit, cancellation, commission). No fabricated trust signal (no "verified" badge on v2 cards, no counts nothing backs).
- Perf: customer first-route JS < 150 KB gz; LCP < 2.5 s slow 4G, < 4 s 3G; may not get worse than Baseline (Home 117 KB gz after R6; local LCP 3.27 s slow 4G).
- Motion under 300 ms, reduced-motion fallback for every animation (`prefers-reduced-motion: reduce` and the `.cr-reduce` class v2 already uses).
- WCAG AA, visible focus, tap targets ≥ 44 px, status glyph + word.
- Keep R1 splitting: Home stays eager, everything else `React.lazy`; nothing new in `vendor`.
- Loading, empty, error, offline (and slow) state on every data region.

## Decisions (deviations from the preview, each flagged in the PR)

1. **No town chips.** The catalog has county only (`openapi/customer-catalog.yaml` has no town field). Faking towns breaks "never fabricate". Flagged as needing a data/API PR.
2. **"Where" is a county select**, not free text: the API filters by county. Options are the counties with a live listing for that tab (`getGroupCounties`, `getDriverCounties`), "Anywhere" first.
3. **Trucks tab: Load from, Deliver to** (no date): truck search takes `county` and `to_county` and no dates (existing H4 rule).
4. **Machinery tab: Where, Machine, From, Until**: the catalog takes a date window or nothing, so one date alone would land on "Pick both dates".
5. **Drivers "For"** (1 day / 3 days / A week) becomes `to = from + (n - 1)` days (inclusive, `hireDays`), only when From is set.
6. **Type chips are single-select** (Cars, Trucks, Machinery; tap the selected one to go back to All): the API takes one `group`.
7. **Boosted on `/hire`:** hire listings have no boost (boosts exist only for sale listings), so no hire card is skewed today. Cards take `boosted` from the mapper, which returns `false`; the skew rule is tested on `ListingCard` itself.
8. **Home's listing row** is titled "New on CRAL" (newest first), not the preview's "Ready this week", which the catalog can't back.
9. **Home drops** `BuyHomeSection`, `TrustStrip`, the service doors and the "Register as a merchant" link (the preview has none; Buy a car and Sell your car are tabs, launched garage/parts/towing are masthead tabs). Masthead loses its transparent-on-Home mode (the v2 hero is light).
10. **Type-specific filters** on `/hire` (dates, Filters sheet, Load, Machine, Sort) keep their current controls in a row under the chips; the preview doesn't show them. Their restyle is flagged, not built.
11. **Quote-first listings** show "Price by quote" on the v2 card (`ListingCard` gets `priceCents: number | null`); a sample listing keeps its Sample tag (`ListingCard` gets an optional `badge`).

## Review Focus

1. **Launch switch off, Coming soon row:** with garage/parts/towing off, the row shows them as buttons that open a sheet; no link to `/garage`, `/parts`, `/towing` is rendered anywhere on Home. Test in Task 2.
2. **Switch on (dev):** a launched service is not in the Coming soon row (it is a masthead tab); with all three on, the row is not rendered. Test in Task 2.
3. **Chip URL round trip:** a county chip toggles only `county` and keeps type, dates and filters; a type chip keeps county and dates and drops type-only filters; a reload restores it. Tests in Task 4.
4. **Home search to results:** each tab's submit builds the exact params the results page reads (`type`, `county`, `from`, `to`, `to_county`, `machine_type`, `make`, `price`), dropping empty ones and never sending a lone date. Tests in Task 1.
5. **Skew leak:** an unboosted card never carries `is-boosted` or the "Boosted" label; the hire mapper never returns `boosted: true`. Tests in Task 3.

---

### Task 1: Home search rules

**Files:**
- Create: `apps/customer/src/lib/home-search.ts`
- Test: `apps/customer/src/lib/__tests__/home-search.test.ts`
- Modify: `apps/customer/vitest.config.ts` (add `esbuild: { jsx: "automatic" }` so later tests can render TSX from `@cral/ui/v2`)

**Interfaces:**
- Produces:
  - `type HomeService = "cars" | "trucks" | "machinery" | "drivers" | "buy" | "sell"`
  - `HOME_SERVICES: Record<HomeService, { tab: string; icon: IconName; lead: string; word: string; cta: string; fields: FieldKey[] }>` and `HOME_ORDER: HomeService[]` (preview order: cars, trucks, machinery, drivers, buy, sell; tab labels "Cars", "Trucks", "Machinery", "Drivers", "Buy a car", "Sell your car"; lead/word/cta verbatim from the preview: "Hire a car / Search cars", "Hire a truck / Get truck quotes", "Hire a machine / Search machinery", "Hire a driver / Find drivers", "Buy a car / See cars for sale", "Sell your car / List your car").
  - `type FieldKey = "where" | "from" | "until" | "pickup" | "drop" | "machine" | "days" | "make" | "budget"`; field order per tab: cars `[where, from, until]`, trucks `[pickup, drop]`, machinery `[where, machine, from, until]`, drivers `[where, from, days]`, buy `[make, budget]`, sell `[]`.
  - `DAYS_OPTIONS = [{value:"1",label:"1 day"},{value:"3",label:"3 days"},{value:"7",label:"A week"}]`
  - `homeSearchHref(svc: HomeService, v: Partial<Record<FieldKey, string>>): string`
  - `addDays(day: string, n: number): string` (YYYY-MM-DD, UTC arithmetic)

- [ ] **Step 1: Write the failing tests** (`home-search.test.ts`)

```ts
it("cars: county and a full window", () =>
  expect(homeSearchHref("cars", { where: "Nairobi", from: "2026-12-10", until: "2026-12-12" }))
    .toBe("/hire?type=cars&county=Nairobi&from=2026-12-10&to=2026-12-12"));
it("cars: a lone date is dropped", () =>
  expect(homeSearchHref("cars", { from: "2026-12-10" })).toBe("/hire?type=cars"));
it("trucks: load from is county, deliver to is to_county, no dates", () =>
  expect(homeSearchHref("trucks", { pickup: "Kiambu", drop: "Mombasa", from: "2026-12-10" }))
    .toBe("/hire?type=trucks&county=Kiambu&to_county=Mombasa"));
it("machinery: machine type and window", () =>
  expect(homeSearchHref("machinery", { where: "Nakuru", machine: "excavator", from: "2026-12-10", until: "2026-12-11" }))
    .toBe("/hire?type=machinery&county=Nakuru&from=2026-12-10&to=2026-12-11&machine_type=excavator"));
it("drivers: For 3 days ends two days after From", () =>
  expect(homeSearchHref("drivers", { where: "Nairobi", from: "2026-12-30", days: "3" }))
    .toBe("/drivers?county=Nairobi&from=2026-12-30&to=2027-01-01"));
it("drivers: For without From sends no dates", () =>
  expect(homeSearchHref("drivers", { days: "7" })).toBe("/drivers"));
it("buy: make and budget band", () =>
  expect(homeSearchHref("buy", { make: "Toyota", budget: "1-2m" })).toBe("/buy?make=Toyota&price=1-2m"));
it("sell: the merchant sign-up with selling picked", () =>
  expect(homeSearchHref("sell", {})).toMatch(/\/create-account\?offer=selling$/));
it("keeps the preview's six tabs in order", () =>
  expect(HOME_ORDER.map((s) => HOME_SERVICES[s].tab)).toEqual(["Cars", "Trucks", "Machinery", "Drivers", "Buy a car", "Sell your car"]));
```

- [ ] **Step 2: Implement `home-search.ts`.** Empty values are never set. `sell` returns `sellYourCarHref()`. Param order as in the tests.
- [ ] **Step 3: Commit** `C1: home search rules and tests`

### Task 2: Coming soon row rules

**Files:**
- Create: `apps/customer/src/lib/coming-soon.ts`
- Test: `apps/customer/src/lib/__tests__/coming-soon.test.ts`

**Interfaces:**
- Consumes: `LaunchServices`, `LaunchKey` from `lib/launch.ts`.
- Produces: `comingSoonRow(launch: LaunchServices): Array<{ key: LaunchKey; label: string; icon: IconName; line: string }>` in the order garage, parts, towing, only the keys that are off. Labels from the preview; lines are the preview's minus its "checked" claims (copy rule): Garage "Book a garage, price agreed first.", Parts "The right part for your car.", Towing "A tow when you need one." (flagged: "checked" dropped until the service is live and checking is real).

- [ ] **Step 1: Write the failing tests**

```ts
it("launch off: all three, as coming", () =>
  expect(comingSoonRow({ garage: false, parts: false, towing: false }).map((x) => x.key)).toEqual(["garage", "parts", "towing"]));
it("a launched service leaves the row", () =>
  expect(comingSoonRow({ garage: true, parts: false, towing: true }).map((x) => x.key)).toEqual(["parts"]));
it("all launched: empty, so the row is not drawn", () =>
  expect(comingSoonRow({ garage: true, parts: true, towing: true })).toEqual([]));
it("no item carries a link: coming soon is a sheet, never a route", () =>
  comingSoonRow({ garage: false, parts: false, towing: false }).forEach((x) => expect(x).not.toHaveProperty("href")));
```

- [ ] **Step 2: Implement.** - [ ] **Step 3: Commit** `C1: coming soon row rules`

### Task 3: v2 pieces for the app (ListingCard, RollText) and the card mapper

**Files:**
- Modify: `packages/ui/src/v2/ListingCard.tsx` - `priceCents: number | null` (null renders `<span class="cr-money">Price by quote</span>` and no unit); optional `badge?: ReactNode` rendered in `.cr-card__media` top-left (`.cr-card__badge`).
- Create: `packages/ui/src/v2/RollText.tsx` (moved from `preview/bits.tsx`, classes renamed `pv-roll*` -> `cr-roll*`); export from `v2/index.ts`; move its CSS from `preview/preview.css` to `v2.css`, adding `@media (prefers-reduced-motion: reduce)` and `.cr-reduce` rules that set `animation: none` and `transition: none`. Preview `Home.tsx` imports it from v2.
- Modify: `packages/ui/src/v2/v2.css` - `.cr-card__badge` (absolute, top 10 left 10).
- Create: `apps/customer/src/components/hire/listing-card-props.ts`
- Test: `apps/customer/src/components/hire/__tests__/listing-card.test.ts`

**Interfaces:**
- Produces: `listingCardProps(v: CatalogVehicleSummary): { title: string; place: string; facts: string[]; priceCents: number | null; priceUnit: string; photos: Photo[]; boosted: false; sample: boolean }`. Title `"Make Model Year"` (machines without year, as `VehicleCard`); place = `county ?? "Kenya"`; facts = `specLine(v).split(" · ")` + `crewNote(v)` non-empty; priceCents = `v.quoted ? null : unitRate(v).amount`; priceUnit = `HIRING_UNIT_LABEL[v.hiring_unit]`; photos = one `{ src: photoSrc(primary_photo_url), alt: title }` or `[]`.

- [ ] **Step 1: Write the failing tests**

```ts
it("no catalog listing is boosted: hire has no paid placement", () =>
  expect(listingCardProps(vehicle({})).boosted).toBe(false));
it("a quote-first truck has no price", () =>
  expect(listingCardProps(vehicle({ category: "truck", quoted: true })).priceCents).toBeNull());
it("one photo only", () =>
  expect(listingCardProps(vehicle({ primary_photo_url: "/u/a.jpg" })).photos).toHaveLength(1));
it("ListingCard is skewed only when boosted", () => {
  const plain = renderToStaticMarkup(createElement(ListingCard, base));
  const paid = renderToStaticMarkup(createElement(ListingCard, { ...base, boosted: true }));
  expect(plain).not.toContain("is-boosted"); expect(plain).not.toContain("Boosted");
  expect(paid).toContain("is-boosted"); expect(paid).toContain("Boosted");
});
it("a null price reads Price by quote", () =>
  expect(renderToStaticMarkup(createElement(ListingCard, { ...base, priceCents: null }))).toContain("Price by quote"));
```

- [ ] **Step 2: Implement.** - [ ] **Step 3: Commit** `C1: v2 ListingCard price-by-quote and badge, RollText in v2, card mapper`

### Task 4: Hire chips rules

**Files:**
- Create: `apps/customer/src/components/hire/hire-chips.ts`
- Test: `apps/customer/src/components/hire/__tests__/hire-chips.test.ts`

**Interfaces:**
- Consumes: `typeChangeHref`, `HireType` from `hire-params.ts`.
- Produces:
  - `countyChips(counties: string[], selected: string, n = 6): string[]` - the first `n` (busiest first, as the API orders), with `selected` prepended when it is set and not among them.
  - `withCounty(params: URLSearchParams, county: string): URLSearchParams` - a copy with `county` set, or removed when `county` equals the current one (toggle) or is empty; every other key kept.
  - `typeChipHref(current: HireType, tapped: Exclude<HireType,"all">, params): string` - `typeChangeHref(tapped === current ? "all" : tapped, params)`.
  - `windowQuery(params: URLSearchParams): Pick<CatalogSearchParams, "county" | "from" | "to">` - `county` if set, `from`+`to` only as a pair. All, Cars and Machinery results build their query from it.

- [ ] **Step 1: Write the failing tests**

```ts
it("county chip sets only county", () =>
  expect(withCounty(new URLSearchParams("type=cars&from=2026-12-10&to=2026-12-11&seats_min=5"), "Nairobi").toString())
    .toBe("type=cars&from=2026-12-10&to=2026-12-11&seats_min=5&county=Nairobi"));
it("tapping the selected county clears it", () =>
  expect(withCounty(new URLSearchParams("county=Nairobi&type=cars"), "Nairobi").toString()).toBe("type=cars"));
it("type chip keeps county and dates, drops type-only filters", () =>
  expect(typeChipHref("cars", "trucks", new URLSearchParams("type=cars&county=Nairobi&from=2026-12-10&to=2026-12-11&seats_min=5")))
    .toBe("/hire?type=trucks&county=Nairobi&from=2026-12-10&to=2026-12-11"));
it("tapping the selected type goes back to All", () =>
  expect(typeChipHref("trucks", "trucks", new URLSearchParams("type=trucks&county=Kiambu"))).toBe("/hire?county=Kiambu"));
it("window query sends the API's own keys, and a date only as a pair", () => {
  expect(windowQuery(new URLSearchParams("county=Nairobi&from=2026-12-10&to=2026-12-11"))).toEqual({ county: "Nairobi", from: "2026-12-10", to: "2026-12-11" });
  expect(windowQuery(new URLSearchParams("from=2026-12-10"))).toEqual({});
});
it("the selected county stays visible", () =>
  expect(countyChips(["Nairobi","Mombasa","Kiambu","Nakuru","Kisumu","Machakos","Kajiado"], "Kajiado")).toEqual(["Kajiado","Nairobi","Mombasa","Kiambu","Nakuru","Kisumu","Machakos"]));
```

- [ ] **Step 2: Implement.** - [ ] **Step 3: Commit** `C1: hire chip rules`

### Task 5: Screens

**Files:**
- Rewrite: `apps/customer/src/pages/Home.tsx`; create `apps/customer/src/pages/home.css` (port of `pv-hero`, `pv-hero__tabs`, `pv-hero__h`, `pv-hero__word`, `pv-search*`, `pv-section*`, `pv-soon*`, `pv-grid` from `preview.css` as `cral-home-*`; `@container (min-width: 900px)` -> `@media (min-width: 900px)`, `600px` likewise; add `data-count="4"` rules: 2x2 on a phone, 4 columns from 900 px; `pv-field-in` gets the reduced-motion off-switch).
- Create: `apps/customer/src/components/home/ComingSoonRow.tsx` (row + v2 `Sheet` with the R3 form).
- Modify: `apps/customer/src/components/launch/NotifyMeForm.tsx` - v2 `Field` + `Button`, same API call, errors and `LAUNCH_CONSENT` line; `onDone?: () => void`. The Coming soon page keeps using it.
- Rewrite: `apps/customer/src/components/hire/HireListingLayout.tsx` on v2; create `apps/customer/src/components/hire/hire.css` (port of `pv-filters`, `pv-page-h`, `pv-count`, `pv-picklist`, `pv-grid`).
- Modify: `AllResults.tsx`, `CarResults.tsx`, `TruckResults.tsx`, `MachineryResults.tsx` - drop their county `Dropdown` (the layout owns county chips), use `windowQuery`, replace `onOpen(v)` with `hrefFor(v): string`.
- Modify: `apps/customer/src/components/site/Masthead.tsx` - always solid and sticky (drop transparent Home mode and the scroll listener); `apps/customer/src/index.css` - drop `.cral-front-hero` and `.cral-search*` rules.
- Delete (unused after the rewrite): `components/hire/HireSearchBox.tsx`, `components/subsite/TrustStrip.tsx`, `components/buy/BuyHomeSection.tsx`, and `components/subsite/ServiceDoors.tsx` if nothing else imports it.

**Home** (follows preview `Home.tsx`):
- v2 `Tabs` (label "Services", idBase "home", icons from `HOME_SERVICES`), `h1.cr-display` with `<RollText text={lead}/> <RollText text={word} className="cral-home__word"/>`.
- Form `role="tabpanel"`, fields rendered by key in a single list (`key={fieldKey}`), so a field two tabs share keeps its DOM node and its value and does not animate; only newly mounted fields run the 220 ms slide-in. One `values` state object keyed by `FieldKey`.
- Where options: `getGroupCounties("cars" | "machinery")` / `getDriverCounties()` by tab, "Anywhere" first; disabled with only "Anywhere" while loading or on error (search still works). A picked county the new tab lacks is ignored once that tab's list arrives. Pickup: trucks counties; Drop: `COUNTIES`. Machine: `MACHINE_TYPES` with "Any machine". Make: `getSaleFacets().makes` ("Any make"), fetched only while the Buy tab is open. Budget: `PRICE_BANDS` ("Any budget"). Dates: `min={earliestPickupDay()}`; Until `min={from || min}`; a From after Until clears Until.
- Sell: the preview's note "List it in the merchant portal. Same login." and the CTA as an external link (`window.location.assign`).
- "New on CRAL" row: `searchCatalog({ group, sort: "newest", limit: 3 })`, group = the tab's (cars default for drivers/buy/sell), "See all" to `/hire?type=<group>`; 3 v2 card skeletons while loading; hidden on error or empty. Cards lazy (no `priority`): the LCP stays the headline.
- `ComingSoonRow` under it with `useLaunch()`; nothing rendered until `ready`.
- `useSeo` and `prefetchHireFlow` kept.

**Hire** (follows preview `HireSearch.tsx`):
- Sticky filter block: `h1` (the type's title, e.g. "Cars on hire") with the real listed count; `ChipRow` "County" (`countyChips`, `Chip icon="pin"`, then an "All counties" button opening a v2 `Sheet` pick list of every county the API returns); `ChipRow` "Type" (Cars, Trucks, Machinery, `typeChipHref`); then the type's own `bar` and Sort, unchanged controls (decision 10). Trucks label the county row "Load from".
- Results: count line; grid of v2 `ListingCard` from `listingCardProps`, `badge` = `<SampleTag/>` for a sample, `priority` on the first two, `onOpen` prevents default and `navigate(hrefFor(v), { state: { hireSearch } })`.
- States: loading = 6 card skeletons (v2 `Skeleton`), with v2 `SlowBar` after 3 s; offline (`useOnline()` false and no data) = v2 `OfflineState` with retry; error = v2 `ErrorState` with retry; empty with filters = v2 `EmptyState` "Nothing listed in {county or Kenya} yet" with "Show all types" (when a type is set) and "Search all counties" (when a county is set); empty with no filter = the same title, no actions. "Show 24 more" = v2 `Button variant="secondary"`; a later page failing keeps the cards and offers Try again.
- Copy: the ledes shrink to one short line each, no "checked by a person".

- [ ] **Step 1: Build Home, ComingSoonRow, NotifyMeForm, Masthead.** - [ ] **Step 2: Build the hire layout and the four results.** - [ ] **Step 3: Delete the dead files.** - [ ] **Step 4: Commit** `C1: Home and hire search on v2`

### Task 6: Measure and document

**Files:**
- Modify: `docs/plans/redesign.md` (Status: `C1 | built (2026-12-07)`; Baseline: "After C1" line with first-route JS for `/` and `/hire` and Lighthouse slow 4G and 3G LCP for Home, median of 3, same method as R1).
- Modify: `docs/decisions/customer-portal.md` (Home and `/hire` bullets: what C1 changed, decisions 1-11 in short), `docs/decisions/design.md` (one line: `RollText` is a v2 component).

- [ ] **Step 1:** A sub-agent builds `apps/customer` with `--manifest`, sums gzip -9 of entry + statics + route chunk for `/` and `/hire`, and runs Lighthouse 12 mobile x3 on `vite preview` of `/` (slow 4G and 3G), then stops the server and deletes nothing but its own temp files.
- [ ] **Step 2:** If Home LCP is worse than 3.27 s slow 4G and the CSS is the cause, split `v2.css` so the Home route's rules load first; otherwise record the numbers and leave it.
- [ ] **Step 3:** Write the docs. Commit `C1: docs - status, baseline after C1, customer-portal decisions`.

## Fable plan review (2026-12-07) - what changed

1. Sticky on `/hire`: only the two chip rows stick, under the masthead (111 px below 960 px, 67 px from 960 px); the h1, the type's bar, Sort and tags scroll away.
2. Kept from H3/H4: removable tags and "Clear all", the "Pick both dates to see what's free." note, the "N+ matches" line under cursor paging (never a total).
3. `RollText` re-measures on `document.fonts.ready` and with a `ResizeObserver` on its measure span (Archivo swaps in after first paint).
4. Empty `/hire`: with a filter beyond county and type set, "No {noun} match" with "Clear filters" and the type's own hint; else "Nothing listed in {county or Kenya} yet" with "Show all types" / "Search all counties".
5. The "All counties" sheet sets the county (`pickCounty`), never toggles; tested.
6. Drivers "For" defaults to 1 day when unset (`homeSearchHref` treats a missing `days` as "1"); tested.
7. `home.css` and `hire.css` carry their own reduced-motion block (v2's off-switch matches `cr-` only); fields there at first paint never slide.
8. The first "New on CRAL" card has `priority` (on a phone it is in view); Task 6 measures with the API up.
10. `/hire` links: trucks keep `routeQuery` with `from_county`, All keeps its per-type carry; `onOpen` leaves ctrl/meta/shift/middle clicks to the browser; the layout reads `params` for `state.hireSearch`.
11. `ListingCard` gets `priceNote` ("from KES x / km" under "Price by quote" for a km or tonne truck).
12. County chips: `getCounties()` for All, `getGroupCounties(type)` otherwise, same query keys as before.
13. The Coming soon row is tested as markup: buttons, and no `href` to `/garage`, `/parts` or `/towing`.
14. The Notify me sheet's content loads on first tap (`React.lazy`). `sales-api` stays static on Home (it was there before C1 via `BuyHomeSection`; no regression).
15. The selected hero tab scrolls into view on a phone, the tab row fades at its edges, and the Sell CTA is a real link.

## Fable diff review (2026-12-07) - what changed

- Offline first load on `/hire` (a paused query) shows the offline state, not "nothing listed"; the empty title names the type ("No cars listed in Kenya yet").
- The Notify me sheet is bundled with Home after all (plan fix 14 reversed): a lazy chunk failing on a flaky line would have replaced Home with the error screen.
- v2 `Field` errors carry `role="alert"`; the Notify me field drops the email-only keyboard hint.
- Home: content centred in a 1200px inner box with the hero tint full width; the h1 eases from 44px to fit "Hire a machine" on a 360px phone; the tab fade is phone-only and right edge only; "New on CRAL" shows only on Cars, Trucks and Machinery and keeps the last row while the next loads.
- `/hire`: the chip row holds its height while counties load; a truck search with only Load from says "Loading from X."
- Dead code: `TYPE_OPTIONS` and `changeType` in `hire-params.ts`; the old hero search and buy-block CSS in `index.css`.
- Not done (NIT): scrolling to the top of results on a county change.
