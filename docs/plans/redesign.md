# Phase 7 - Redesign: customer site, merchant app, Ops console

> **For build sessions:** one PR per fresh session, on **Opus 5.5**
> (`claude-opus-5-5`), sub-agents allowed. Read this file's entry for your
> PR, the spec, and only the files the entry names. Before coding, write
> your PR's own step plan with `superpowers:writing-plans` (TDD, small
> commits). Hand off to `shipper` when done (CLAUDE.md). **Fable**
> (`claude-fable-5-2`) reviews each PR's plan before you build, and the
> finished diff before hand-off.

**Goal:** a customer site that is fun and fast on a mid-range Android
phone, and merchant and Ops portals that feel like apps, all on CRAL's
brand.

**Spec:** `docs/superpowers/specs/2026-12-06-cral-redesign-design.md`
(approved 2026-12-06). It is the source for every "why" below.

**Tech:** the existing stack only. Three separate Vite + React apps,
`packages/ui`, Express + Knex API. No new framework.

## Global constraints (every PR)

- Brand is fixed: colours, Archivo / Instrument Sans / IBM Plex Mono
  (self-hosted), status glyph + word, the -14° skew only for paid/boosted,
  once per surface, plated refs.
- **Copy: English only, short, vague.**
  - Never put terms-and-conditions detail on screen: fee rules,
    cancellation, deposit or claims rules, commission, penalties.
  - Give the action and the price, and link the terms once where it
    matters.
- **Never fabricate a trust signal.** No fake counts, ratings, badges or
  "people viewing" lines.
- Merchants never see the commission % or a hirer's deposit.
- Live flows keep working in every PR: hire (cars, trucks, machinery),
  drivers, buy and sell, M-Pesa pay.
- **Performance:**
  - Customer first-route JS under 150 KB gzipped.
  - LCP under 2.5 s on Lighthouse mobile (slow 4G), and under 4 s on 3G.
  - A PR may not make either worse.
- Motion has a reduced-motion fallback: UI motion under 300 ms, the
  plate "stamp" and booking road up to about 600 ms.
- WCAG AA contrast, visible focus, tap targets of at least 44 px.
- Every data screen has loading, empty, error and offline states.
- Contract first for any endpoint. Money in integer cents. Prefixed-ULID
  IDs. Cursor pagination. Audit rows in the same transaction.
- Merchant portal copy uses `-` only, no em or en dashes. Pages set
  `usePageTitle`.

## Review focus (where users get hurt if we're careless)

1. **The launch switch closing too much:** a payment callback or an
   existing order for garage, parts or towing must keep working while the
   switch is off. PR R2 tests this.
2. **A shared listing link** for a hidden or deleted listing should give
   the plain page, not an error or someone else's data. PR R4 tests this.
3. **The M-Pesa prompt timing out or failing mid-booking** after the
   redesign should still show a clear "try again". PR C3 tests this.
4. **A merchant who offers several things** keeps a stable tab order, so
   the menu doesn't jump around. PR R6 tests this.
5. **Ops staff with a narrow role** see only their own menu groups and
   their own Inbox queues. PR R6 and PR O1 test this.

---

## Foundations

### R1 - Customer route splitting and the performance baseline
- **Why:** the customer build is one 775 KB chunk (222 KB gzipped).
- **Files:**
  - `apps/customer/src/routes.tsx`
  - `apps/customer/vite.config.ts`
  - copy the merchant app's `React.lazy` + `Suspense` + `manualChunks`
    pattern (`apps/merchant/src/App.tsx`, `apps/merchant/vite.config.ts`).
- **Done when:**
  - Every route except Home is lazy.
  - Vendor code is its own chunk.
  - First-route JS is measured and written in this file under "Baseline".
  - A Lighthouse mobile LCP is recorded the same way.
  - No visual change.

### R2 - Launch switch (ships to production early)
- **API:**
  - `platform_settings` key `launch.services`, shaped
    `{ garage: bool, parts: bool, towing: bool }`.
  - In-memory cache with a TTL of about 30 s, cleared on write.
  - Env default: on for local and dev, off in production.
  - Public `GET /launch`.
- **Off means:** only the public browse and create routes for that
  service answer 404.
  - Payment callbacks, existing orders and requests, and merchant and admin
    routes stay open.
  - `apps/api/src/routes/sitemap.ts` drops `/towing`, `/garage` and
    `/parts` while each is off.
- **Ops:** a "Services" switch card in Settings, owner role only, audited
  in the same transaction.
- **Customer:**
  - `apps/customer/src/lib/services.ts` takes each service's live or coming
    status from `GET /launch`.
  - Garage, parts and towing routes show the Coming soon page when off.
- **Merchant:** those offerings are hidden in onboarding and the menu when
  off.
- **Contracts:** a new `openapi/launch.yaml`, and the admin settings
  contract.
- **Tests:**
  - Off: browse is 404, while the callback and an existing order still
    work.
  - The sitemap leaves out services that are off.
  - Only the owner role can change the switch, and the change is audited.
- **Before shipping to production (owner step):** the build session never
  queries production. The owner lists any open garage or parts orders and
  towing requests on production before the release; they keep working
  while the switch is off.
- **Owner step for dev:** `LAUNCH_SERVICES_DEFAULT=on` in
  `/srv/cral-dev/.env` (dev runs `NODE_ENV=production`), or flip the
  switch in dev Ops.
- **Built (2026-12-06):** step plan
  `docs/superpowers/plans/2026-12-06-r2-launch-switch.md`; decisions in
  `docs/decisions/services.md` "Launch switch".

### R3 - Notify me
- **Data:** a table `launch_interest` (`lin_`) with service, phone or
  email, consent text version, and `created_at`. One row per contact per
  service.
- **Public API:** `POST /launch/interest`, rate-limited.
- **Customer:** the Coming soon page carries the form and one consent line,
  "We'll message you once when it launches".
- **Ops:** a count per service, shown only to staff, and a launch-day send
  through Comms with an opt-out line.
- **Tests:**
  - A duplicate contact is accepted quietly.
  - The rate limit holds.
  - The count is never public.
- **Built (2026-12-06):** step plan
  `docs/superpowers/plans/2026-12-06-r3-notify-me.md`; decisions in
  `docs/decisions/services.md` "Notify me". Retention (deleting contacts
  after the launch message or an opt-out) is not built yet: owner call.

### R4 - Share previews and head tags
- **Listing URLs** (`/cars/:id`, `/trucks/:id`, `/machinery/:id`,
  `/drivers/:id`, `/buy/:id`):
  - nginx sends the HTML request to an API route that returns the built
    `index.html` with title, description and `og:image` filled in.
  - The API reads the deployed `index.html`, with its current hashed
    assets, on every deploy.
  - All listing text is escaped.
  - A missing or hidden listing returns the plain shell.
- **Marketing pages:** head tags are written per route at build time.
- **Infra:** a note in `docs/decisions/deploy.md` with the nginx snippet.
  Vercel is retired, or it gets no previews (owner step).
- **Tests:**
  - An escaped title.
  - A hidden listing returns the plain shell.
  - The plain shell is never an error page.
- **Built (2026-12-06):** step plan
  `docs/superpowers/plans/2026-12-06-r4-share-previews.md`; contract
  `openapi/share.yaml`; decisions in `docs/decisions/deploy.md` "Share
  previews" (nginx owner step) and `customer-portal.md`.
  - Open: `og:image` is the original photo, not resized; WhatsApp may skip
    very large ones.
  - Owner step: the nginx snippet in `deploy.md`, and
    `CUSTOMER_INDEX_HTML` if nginx serves the build from elsewhere.

### R5 - `packages/ui` v2 and the approval preview
- **Build** the new components in `packages/ui`, shown in its preview app
  (`npm run dev -w packages/ui`, port 5180):
  - buttons, chips, cards with a lazy photo strip, sheet and side panel,
    tabs and bottom tabs;
  - the plate ref (with the "stamp"), the booking road, the price slip;
  - empty, error and offline states;
  - the status badge, kept.
- **Add 6 to 8 screen mock-ups** in the preview, using real tokens:
  - customer home, hire search, car detail and booking, buy-a-car;
  - merchant Today;
  - Ops Inbox and the grouped menu.
- **Owner approves on screen.** Then record approach B in
  `docs/decisions/design.md`: the approved preview is the source of truth.
- **No app screens change in this PR.**
- **Built (2026-12-06), awaiting owner approval:** step plan
  `docs/superpowers/plans/2026-12-06-r5-ui-v2.md`. v2 lives in
  `packages/ui/src/v2/` (its own entry, not exported to the apps yet);
  Owner approved 2026-12-07; approach B is recorded in `design.md`.

#### How to review R5 (owner)

- **Run:** `npm run dev -w packages/ui`, then open
  `http://localhost:5180`. The index lists the seven screens and the
  components page.
- **The bar at the top:** Device (Phone 390, Phone 360, Desktop 1280),
  Data (loaded, loading, empty, error, offline, slow, where a screen has
  them) and Reduce motion (everything lands at once).
- **What to look at:**
  - *Home:* switch the service tabs; the headline word rolls and only the
    fields that change slide. Coming soon is one quiet row; open one.
  - *Hire search:* county, town and type chips; the boosted card is the
    only angled thing; cards load one photo until you swipe or press an
    arrow.
  - *Car detail:* change the dates or add a driver; the price slip builds
    and the total rolls. WhatsApp share.
  - *M-Pesa:* step the preview state through Sent, Still waiting, Timed
    out and Paid; on Paid the booking ref stamps on as a plate and the
    road moves to Paid.
  - *Buy a car:* three steps ending at Book a viewing, never a checkout.
  - *Merchant Today:* today's earnings in shillings, the next pickup with
    Enter pickup code (any 4 digits), what needs fixing; bottom tabs on a
    phone, a rail on desktop.
  - *Ops Inbox:* switch the preview role to see menu and queue scoping;
    Ctrl-K (Cmd-K) searches; a ref opens the side panel.
- **Decisions to confirm on screen** (from the plan's Fable round):
  v2 uses wdth 110, controls 52/44/36, radii 4/8/12 and text ink
  `#1A1F2B`; v2 screens drop the skewed red masthead rule, so the only
  skew is paid placement.
- **On approval:** record approach B in `docs/decisions/design.md` (the
  approved preview is the source of truth), then R6.
- All data is sample data; photos are the repo's licensed seed photos
  (credits shown in the preview).

### R6 - App shells
- **Customer:** a new header with the service tabs, and a footer with
  English-only short copy.
- **Merchant:**
  - Bottom tabs on mobile and a slim rail on desktop.
  - Tabs are derived in
    `apps/merchant/src/components/portal/nav-sections.ts`.
  - Order: Today, then the top two offerings in sign-up order (changing
    only when an offering is added), then Payouts or Fees, then More.
  - A PWA manifest and icon. No service worker.
- **Ops:**
  - The grouped menu: Inbox, Review, Orders, Money, People, Comms, with
    Settings pinned. Each role sees only its own groups.
  - Ctrl-K uses a new contract-first `GET /admin/search?q=` (ref, phone,
    name).
  - The side panel is used for lookups.
- **Tests:**
  - Merchant tab order stays stable.
  - Ops role scoping.
  - Search finds a booking by `H-` ref and a person by phone.

## Customer (after R5 approval)

- **C1 - Home and hire search.**
  - The search hero, with the morphing tabs for Cars, Trucks, Machinery,
    Drivers, Buy and Sell.
  - Coming-soon services in one quiet row below the fold.
  - County, town and type chips. No map. (Built without town chips: the
    catalog has no town field. A data PR first.)
  - Boosted results carry the skew.
- **C2 - Car, truck and machinery detail.** Big photos, checked facts
  only, and a WhatsApp share button.
  - **Built (2026-12-07):** step plan
    `docs/superpowers/plans/2026-12-07-c2-detail.md` (with Fable's plan
    review); decisions in `customer-portal.md` "Listing detail on v2".
    `/cars/:id`, `/trucks/:id`, `/machinery/:id` on v2 from the preview's
    Car detail; booking panels unchanged until C3. The API now reports an
    accepted paper past its expiry as not cleared.
  - Open: no score or reviews on the page until the owner sets a volume
    (spec: "No ratings unless real volume exists"); the phone bar shows
    the rate, not the preview's total, until C3 moves dates out of the
    panel; `index.css`'s `.cral-spec-grid` is now unused (left for the
    perf session, which owns that file).
- **C3 - Booking and pay.** The live price slip, the booking road, the
  plate on confirmation, and every M-Pesa state (sent, waiting, timed out,
  try again, paid).
  - **Built (2026-12-07):** step plan
    `docs/superpowers/plans/2026-12-07-c3-booking-pay.md` (with Fable's plan
    review); decisions in `customer-portal.md` "Booking and pay on v2",
    `bookings-payouts.md` (pre-submit totals) and `payments.md` (the pay
    screen). New public `GET /catalog/vehicles/{id}/quote`, priced by
    `createBooking`'s own functions.
  - First-route JS (gz, Baseline method): `/cars/:id/book` 132.5 KB,
    `/cars/:id` 125.0 KB (C2: 123.8), `/bookings/:id` 130.5 KB.
  - Open: `POST /bookings/{id}/pay` doesn't store its keyed response (owner's
    call, `payments.md`);
    `TruckRouteFields` and `PhoneVerify` not restyled.
- **C4 - Drivers.** The driver list, detail and booking, in the new
  components.
  - **Built (2026-12-07):** step plan
    `docs/superpowers/plans/2026-12-07-c4-drivers.md` (with Fable's plan
    review); decisions in `drivers.md` "C4 on v2". New public
    `GET /catalog/drivers/{id}/quote`, priced by `createBooking`'s own
    functions; the client's `driverQuote` is gone.
  - First-route JS (gz, Baseline method): `/drivers` 128.1 KB,
    `/drivers/:id` 128.4 KB.
  - Open: no phone bar on the driver's page; the date, time and Sort
    pills not restyled.
- **C5 - Buy and sell.**
  - Buying: Carvana-style steps that end at "Book a viewing".
  - Selling: "sell your car" links into the merchant portal (one login).
  - **Built (2026-12-07):** step plan
    `docs/superpowers/plans/2026-12-07-c5-buy-sell.md` (with Fable's plan
    review); decisions in `car-sales.md` "Buy pages on v2". Client only:
    the steps post the existing viewing endpoint.
  - First-route JS (gz, Baseline method): `/buy` 130.8 KB,
    `/buy/:id` 131.3 KB.
  - Open: old `.cral-buy-*` rules left in `index.css`; `/viewings` is C6.
- **C6 - Account area.** Trips, viewings, documents, notifications and
  the account page.
  - **Built (2026-12-07):** step plan
    `docs/superpowers/plans/2026-12-07-c6-account.md` (with Fable's plan
    review); decisions in `customer-portal.md` "Account area on v2".
    Client only.
  - First-route JS (gz, Baseline method): `/bookings` 119.5 KB,
    `/bookings/:id` 128.3 KB, `/account` 117.8 KB.
  - Open: no 2FA or close-account on the customer site; v1 `CodeInput`
    still used (no v2 code field).
- **C7 - Garage, parts and towing.** Redesigned, live on local and dev,
  Coming soon on production through R2.
  - Split into C7a garage (with `/my-parts` and the request and order
    pages parts requests share), C7b parts store, C7c towing; plan
    `docs/superpowers/plans/2026-12-07-c7-garage-parts-towing.md`.
  - Launch switch: public browse and start pages are gated; a customer's
    own request, order, car and checkout pages never are (R2). Table in
    `lib/service-routes.ts`, tested against `routes.tsx`.

## Merchant

- **M1 - Today.** Earnings in shillings, the next pickup or viewing, one
  primary action, and what needs fixing.
- **M2 onward - one PR per tab:** Bookings and Jobs, Vehicles, Drivers,
  Cars for sale and Viewings and Fees, Premises, Parts, Payouts, Settings
  and Notifications, then Onboarding.

## Ops

- **O1 - Inbox.**
  - Counts per queue, scoped by role, through a new contract-first
    `GET /admin/inbox`.
  - It replaces the Dashboard.
- **O2 onward - one PR per group:** Review (keeps full-page review screens),
  Orders, Money, People, Comms, Settings.

## Baseline (filled in by R1)

Measured 2026-12-06 by R1. JS sizes are gzip -9 of the built files,
counted as the entry chunk plus everything it imports statically, plus
the route's own chunk and its imports (from a `--manifest` build). CSS
(5 kB gz) and fonts (Archivo alone is about 90 KB woff2) are not counted.

- **First-route JS:**
  - Before R1: one 775 kB chunk, **221 kB gz**, for every route.
  - After R1: `/` (Home) **115 kB gz** (entry 36 + `vendor` 79);
    `/hire` 130 kB; `/cars/:id` 125 kB. Under the 150 KB budget.
- **LCP (Lighthouse 12 mobile, median of 3):**
  - Local `vite preview` of Home, no API running (Home renders without
    data; the LCP element is a section heading, so this compares the split,
    not a real visit):
    - Slow 4G (Lighthouse default): **3.80 s before, 3.27 s after.**
    - 3G (300 ms RTT, 700 Kbps, 4x CPU): **8.11 s before, 6.49 s after.**
  - Live reference, `cral.co.ke` (production, before R1, real data):
    9.38 s slow 4G, 20.42 s 3G.
  - Both are over the 2.5 s / 4 s budget. What's left is not JS size:
    fonts, the API wait and photos. Later PRs own that.
  - After R6 (shell header with v2 `NavTabs`): entry 38 + `vendor` 79
    KB gz, first-route JS about 117 KB. Entry CSS grows from about 5 to
    10.5 KB gz (`v2.css`, render-blocking); C1 should split it if LCP
    needs the room.
  - **After C1 (2026-12-07, same method, no API):** Home JS 113 KB gz
    (entry 35.6 + `vendor` 77.5), `/hire` 127 KB; entry CSS 11.2 KB gz.
    LCP slow 4G median **5.22 s** (LCP element: the hero headline), against
    **5.14 s** for `develop` at R6 measured the same day the same way (3G:
    6.69 s on `develop`). So C1 is level with R6 (within run noise); the
    3.27 s R1 figure predates R6's render-blocking `v2.css` and is not
    comparable. FCP equals LCP: the time goes to the render-blocking entry
    CSS, then the fonts (Archivo 90 KB) and JS it leads to. `v2.css` was
    not split in C1: Lighthouse puts the saving at about 0.3 s, far short
    of the 2.5 s budget. A perf PR owns it (P1, below: it measured the
    CSS split as no gain and preloads the fonts instead).
  - **After P1 (2026-12-07, same method, no API; before and after run
    interleaved on two `vite preview` ports, `develop` at C1 vs P1):**
    - Slow 4G median: LCP **3.71 s before, 3.49 s after**; FCP 2.47 s
      before, 1.78 s after.
    - 3G median: LCP **7.48 s before, 6.99 s after**; FCP 5.77 s before,
      3.75 s after.
    - This session's `develop` figure (3.71 s) is lower than the 5.22 s
      above: same build and method, different machine load. Compare
      within one session only.
    - What P1 does: the built HTML preloads Archivo and Instrument Sans
      (latin) and preconnects to the API origin, so the fonts download
      with the JS instead of after the first render finds them. The gain
      above is the font preload alone: with no API running, the
      preconnect has nothing to connect to, so its effect is unmeasured.
    - Tried and dropped (measured, no gain or worse): preloading IBM Plex
      Mono and the logo too (they take bandwidth from the JS, LCP 3.7 s);
      starting the font downloads from the entry script (FCP 2.4 s);
      a 35 KB Archivo subset (no change: font bytes are not the limit);
      splitting or deferring `v2.css` (the app paints only after its JS
      runs, and the 11 KB CSS always lands before the 117 KB JS).
    - What remains, and why 2.5 s is out of reach here: LCP is bound by
      the first render, not by CSS or fonts. After the JS arrives, the
      first render is about 380 ms of main-thread work (style and layout
      most of it), which Lighthouse multiplies by 4, so about 1.5 s. Its
      LCP estimate also counts every request that ends before the
      observed paint, and headless Chrome's software GPU holds that paint
      about 600 ms after the render. Reaching 2.5 s needs the headline in
      the HTML before the JS (a build-time prerender of Home's first
      screen) or a lighter first render of Home; both are beyond P1.
  - Not measured: a dev customer site (`dev-app.cral.co.ke` isn't up), so
    the real-site after-number waits for R1 to reach production.

## Status

| PR | Status |
|----|--------|
| R1 | built (2026-12-06) |
| R2 | built (2026-12-06) |
| R3 | built (2026-12-06) |
| R4 | built (2026-12-06) |
| R5 | built (2026-12-06), owner-approved 2026-12-07 |
| R6 | built (2026-12-06), follows the approved R5 preview |
| C1 | built (2026-12-07); LCP over budget since R6, see Baseline |
| C2 | built (2026-12-07); `/cars/:id` first-route JS 123.8 KB gz |
| P1 | built (2026-12-07): font preload (measured) and API preconnect (unmeasured); Home LCP slow 4G 3.71 s to 3.49 s, still over budget, see Baseline |
| C3 | built (2026-12-07); `/cars/:id/book` first-route JS 132.5 KB gz |
| C4 | built (2026-12-07); `/drivers/:id` first-route JS 128.4 KB gz |
| C5 | built (2026-12-07); `/buy` 130.8 KB, `/buy/:id` 131.3 KB first-route JS gz |
| C6 | built (2026-12-07); `/bookings` 119.5 KB, `/bookings/:id` 128.3 KB, `/account` 117.8 KB first-route JS gz |
| C7 | built (2026-12-07): C7a garage; `/garage` 128.9 KB, `/garage/requests/:id` 125.1 KB, `/garage/orders/:id` 129.1 KB, `/my-parts` 123.6 KB first-route JS gz; C7b1 parts cart, checkout and orders built (2026-12-07), `/cart` 119.0 KB, `/checkout` 135.5 KB, `/parts-orders/:id` 131.9 KB; C7b2 parts shop and product built (2026-12-07), `/parts` 133.3 KB, `/parts/p/:id` 124.6 KB; C7c towing built, `/towing` 124.1 KB. Launch switch holds: browse pages gated, own pages open (route-table test) |
| M1 | built (2026-12-07): `/` is Today on v2; `next_handover` added to `GET /merchant/dashboard`; "earned today" has no API figure (owner money call), shows net next payout and paid this month |
| M2 | built (2026-12-07): Bookings and Jobs (`/bookings`, `/bookings/:id`) on v2; every page through the cursor; driver-only reads as jobs; no API change |
| M3a | built (2026-12-07): Vehicles list and Add a vehicle frame on v2; every page through the cursor; "Verified" only from `verification_badge` |
| M3b | built (2026-12-07): the vehicle page (`/vehicles/:id`) on v2; the API's seven submit checks; take-home from `netFromGross`; the unbacked badge request hidden |
| M4 | built (2026-12-07): Drivers (`/drivers`, `/drivers/:id`, `/drivers/new` frame) on v2; every page through the cursor; licence expiry asked on upload while editable; live-with-expired-licence never verified |
| M5a | built (2026-12-07): Cars for sale list, listing page frame and sheets, add frame, Fees on v2; listing fee from the API, never assumed free |
| M5b | built (2026-12-09): the sale listing's photos and logbook, boost, viewing requests and the sold picker on v2; boost copy says "can show" in the strip (up to four, random); no "viewed" or "outside CRAL" claim; viewing answers checked before sending |
| M6a | built (2026-12-09): Premises (`/premises`, `/premises/:id`, `/premises/new` frame) on v2; every page through the cursor; visit only from the record; photo remove hidden where the API refuses, asks first; locked edit sends phone, hours, services |
| M6b | built (2026-12-09): Quote requests (`/garage/requests`, `/garage/requests/:id`) on v2, garage and parts; every page through the cursor; take-home only on sent or accepted quotes, slip total from the API; say no and withdraw ask first; parts never say garage or job. Split: jobs moved to M6c |
| M6c | built (2026-12-09): Garage jobs and parts orders (`/garage/orders`, `/garage/orders/:id`) on v2, extra work, "Your work on this car"; every page through the cursor; money by status (none on unpaid, cancelled, refunded; problem shows paid and held, no keep); an expired extra blocks ready, Withdraw only; parts never say garage or job |
| M7a | built (2026-12-09): Products (`/products`, `/products/:id`, `/products/new` frame) on v2; an edit sends only changed fields (a price edit no longer sends a live product back to CRAL); prices keep cents; API `status=with_cral`, stock filters skip removed; every page and the stock history through the cursor. Split: CSV import to M7a2 |
| M7a2 | built (2026-12-09): CSV import (`/products/import`) on v2; same call and body, no key; preview from the API with error rows first and update rows saying the price changes at once; a save that may have landed sends the seller to Products before trying again |
| M7b | built (2026-12-09): Parts orders (`/parts-orders`, `/parts-orders/:id`) and the premises Delivery card on v2; money by status from API fields only (none on refunded orders or lines, no keep figure on an open problem, "after refunds" on a settled partial refund); refund asks first with one Idempotency-Key per attempt bound to the picked items; a blank delivery fee is refused, free loads as Free, cents kept; every page through the cursor |
| M8 | built (2026-12-09): Payouts (`/payouts`, `/payouts/:id`) on v2; display only, API figures with cents, nothing summed on the client, never a rate or deposit; every run through the cursor, tiles and footer from page one; a run's own destination (a bank run never reads M-Pesa); scheduled past its day reads "Waiting to be sent"; query key per sheet open and message; garage and parts lines open their orders |
| M9a | built (2026-12-09): Settings frame, Business / My profile and Payouts (`/settings`, `?tab=business`, `?tab=payouts`) on v2; same calls and payloads except phone verification (offered on a locked profile, start call only, masked number from the API); "Approved" only from `approved_at`; no payout timing, fee or commission claim, run days say "added to a payout run"; bank and phone gaps as hints |
| M9b | built (2026-12-09): Settings Security and Notifications tabs and the Notifications feed (`?tab=security`, `?tab=notifications`, `/notifications`) on v2; same calls and bodies (2FA off is the password only); the 2FA line names the 2FA number and every sign-in; close account promises no listing or payout outcome; locked SMS rows claim SMS only with a verified phone, each switch named; the feed reads every page, counts and urgent from page one; v1 SaveBar and `set*` / `nt*` styles deleted |
| M10a1 | built (2026-12-09): the shared sale, premises and product fields on v2 (`components/form/` added); payload mappers moved unchanged to `lib/sale-view.ts` and `lib/premises-view.ts` and pinned by tests; labels linked, errors described, "" first in every select, locked fields disabled; copy unchanged. Split for size |
| M10a2 | built (2026-12-09): the vehicle and driver fields, `DriverPhoto`, `RateField`, `Combobox` and a `Switch` on v2; payload rules moved unchanged to `lib/vehicle-form-view.ts` and `lib/driver-view.ts` and pinned by tests; `rateSplit` tested equal to the old fee sums and used for display only; "CRAL's service fee" wording in RateField and the price sheet; Add a vehicle, Add a driver and VehicleSheets have no v1 imports left |
| M10b1 | built (2026-12-09): the onboarding frame (top bar, v2 Stepper with a new optional `reached` prop, assist banner, footer), step 1 "What you offer" and the three short step-3 screens on v2; same calls, payloads and commit points; a failed load shows an error (was a blank page), and under assist a 401 or 409 `onboarding_submitted` leaves for `/assist?ended=1`; leaving an assist clears this device's draft; save words only after a sync; Log out and Exit never disabled; support email and WhatsApp from `lib/support.ts`; earnings example, "Free to list", "no cut of the sale", "It's free" and time claims dropped. Split for size: Your details moved to M10b2 |
| M10b2 | built (2026-12-10): onboarding Your details on v2; same fields, sanitisers, patches and calls; `detailsBlockers` empty exactly when v1's `requiredFilled` was (fixture-tested, assist cases: verified phone still needed, payout not asked); company flips to bank (runs on the 1st); payout timing as Settings says it ("added to a payout run on Mondays / on the 1st of each month"), no same-day or working-days claim; masked number from the start call; under assist the phone is read-only, no Send code, no payout inputs; Send, Confirm and Resend off offline; labels and errors linked, 44 px radio cards |
| M10c1 | built (2026-12-10): onboarding's vehicle step on v2 (fleet list, vehicle form on the shared `VehicleDetailsFields` in the v2 `.m-form` grid, `PhotoUpload`); same calls and draft keys; the form's gate matches v1's `requiredFilled` (fixture-tested); Remove asks first in a Sheet and waits for the server; a failed Save shows an error; Save, Remove and photo slots off offline; the "What you earn" aside and its "nothing is charged while the vehicle sits idle" lines dropped (the rate field shows the shillings); no middle dot, ellipsis or minus sign; the M10a `Combobox`/`RateField` re-exports deleted. Split for size: Documents, Review, Done and the v1 style deletes are M10c2 |
| M10c2 | built (2026-12-10): onboarding Documents, Review and Done and the verify-email card on v2; same calls and payloads; Review checks everything the API checks, in `assertCompleteForSubmission`'s order (`submitBlockers`, tested against the API file, each rule alone and in pairs, terms last) and shows the first with a way to its step; document Remove waits for the server (404 is gone, except under assist); a failed upload, expiry save or submit shows the API's words for an explained 4xx only; Done's "what happens next" by offering, each line backed by a real review and its notification; "Usually within two working days", "Nothing to pay to list...", "Document review - free" and "the verified badge" dropped; under assist no email card, terms or Submit; files and Submit off offline, Back never; `onboarding/styles.ts` and `primitives.tsx` deleted |
| M10d | built, in review (2026-12-10): merchant Sign in (with the 2FA step), Create account, Forgot and Reset password and the assist landing on v2 (props-only views in `components/auth/`, rules in `lib/auth-view.ts`); same calls and payloads; 2FA expiry clears the challenge, resend replaces it, locked and wrong-password words kept; the API's words only for an explained 4xx; one alert; network buttons off offline, the way back never; autoComplete values and the one-time-code boxes kept; "Continue with Google" and its OR rule dropped (never connected); "No sign-up fee ... We only earn when you do" now "Free to sign up"; assist "links work once" now "works for one hour"; `auth/styles.ts` and `primitives.tsx` deleted, the unused `PhoneInput` kept in its own file. M11 shell sweep deferred: `portal/styles.ts` |
| O1 | built, in review (2026-12-10): Ops Inbox (`/inbox`) on v2 from the R5 preview (no canvas); contract-first `GET /admin/inbox` (counts and oldest time per queue, no names or amounts), scoped on the server by role and queue from one table (`packages/types/src/ops-access.ts`), tested per role; each count is its module's own SQL rule; merchants (and, for the owner, agent sign-ups) out of the total; no polling; every role but sales lands on the Inbox, sales still on My merchants; `/dashboard` redirects; the preview's "Recent" table dropped (no endpoint, PII and money) |
| O2a | built, in review (2026-12-10): the review kit (checklist row, sections, strip, dock, next step, toast, activity, confirm sheets on the v2 `Sheet`, scan viewer on `useDialog`) and the vehicle case (`/vehicles/:id`) on v2, not from a canvas or preview screen; rules in `lib/review-view.ts` (tested: explained-4xx words, re-read after any failure incl 409, actions off offline and while pending, `canConfirm`, `canWaive`, photo minimums equal to the API's); same calls and payloads; `MerchantFile` renders the v2 kit inside its v1 page until People; `money()` dashes only a missing amount |
| O2b | built, in review (2026-12-10): one v2 list frame (`review/QueueList.tsx`, rules in `lib/queue-view.ts`) for the six Review queues, not from a canvas or preview screen; same calls plus each endpoint's own cursor for "Show more" (Renters too, past its first 25); "Showing N of T" only with the API's total while more pages exist; one named link per row, labelled chips, every state, 64 px rows; vehicles "newest first" (the API's order), "With you" only for your own case, bucket counts only without "Only mine", overdue line from the rows shown; v1's late-SMS claim dropped (nothing sends one); Review next opens the longest-waiting open case shown; drivers, outlets and sale-listings lists, totals and Inbox counts take only submitted rows (API, tested), so every counted row is reachable; `*_STATUS` / `S` exports kept for v1 pages until O2c / O2d / Orders |
| O2c | built, in review (2026-12-10): driver, outlet (with the visit record, same `visited_on`/`visited_by` payload, a flag clears it) and renter files on v2, not from a canvas or preview screen; shared `review/CaseParts.tsx`, rules in `lib/review-cases.ts` (tested); same calls, payloads and query keys; Approve on a driver and an outlet now asks first in a confirm sheet (owner's call); a failed renter document decision now shows (was silent); the API's words only for an explained 4xx, then the case and list are re-read; decisions and checklist answers off offline and while anything is pending (the vehicle case's answers too, closing a save race), Open scan and Back stay on; photos say "Couldn't load" or "Offline"; `OUTLET_STATUS` and the unused `rateLine` deleted |
| O2c2 | built, in review (2026-12-10): parts Case, Reports and Reviews on v2, not from a canvas or preview screen; rules in `lib/review-cases.ts`, props-only report and review items in `review/PartsItems.tsx` (tested); same calls, arguments and query keys; Approve on a product now asks first in a confirm sheet (owner's call); take down and the seller pause in a v2 note sheet; a failed review removal now shows (was silent); the API's words only for an explained 4xx, then re-read; everything off offline and while anything is pending; the commission stays in shillings, Ops only; "Paused by CRAL" only from `ops_paused`; lists say "Showing 100 of N" instead of a bare total; `PRODUCT_STATUS` deleted (`S` kept for `parts-orders/Queue`) |
| O2d | built, in review (2026-12-10): car sales Case, Reports and Viewings on v2 (split from Disputes and Money for size), not from a canvas or preview screen; rules in `lib/review-cases.ts`, props-only report and viewing items in `review/SalesItems.tsx` (tested); same calls, arguments, query keys and `Idempotency-Key`s (the sale-record decision untouched); Approve on a sale listing now asks first in a confirm sheet (owner's call) with the car, its `S-` ref and the API's asking price; the API's words only for an explained 4xx, then re-read; everything off offline and while anything is pending; reports and viewings get every state and "Showing 100 of N"; `kes` deleted from `sales-api.ts` (`SALE_STATUS` / `S` kept for Disputes and Money) |
| O2d2 | built, in review (2026-12-10): sales Disputes and Money on v2, not from a canvas or preview screen; rules in `lib/review-cases.ts`, props-only sale and invoice items in `review/SalesItems.tsx` (tested); same calls, arguments, query keys, cursor and waive `Idempotency-Key` (the sale-record decision untouched, still no key); waive owner only via `canWaive`; money only from API figures (`formatKes` of each amount and the summary's own totals, nothing summed); each invoice named by its `kind`, listing fees and boosts say they lapse, the lede and Open tile say what the API counts (words only, no amount or rule change); every state, one alert per page, note or reason kept on failure, re-read; `SALE_STATUS` / `S` deleted from `sales/Queue` |
| O2e | built, in review (2026-12-10): three Inbox queues, contract first (`openapi/admin-inbox.yaml`, 15 keys): car sale reports `open` and disputed car sales (`admin_reviewer` + `sales`), parts reports `open` (`admin_reviewer` + `parts`); each count exported beside its list from the list's own status map, tested per role and against its list (settled reads, bounds on the shared DB); all three in the total; rows open `/sales/reports`, `/sales/disputes`, `/parts/reports` (their pages' waiting view by default, tested on the API); the three pages re-read the Inbox after an in-list decision. Viewings and parts reviews in the Inbox: **not built, owner to confirm** (nothing waits on Ops: reviews go live on submit, viewings wait on the seller; say if you want a queue anyway, it needs a seen marker or a 24 h-unanswered rule) |
| O3a | built, in review (2026-12-10): Ops Bookings list and detail on v2 (Orders group; plan `docs/superpowers/plans/2026-12-10-o3-orders.md`), not from a canvas or preview screen; split from Services for size (O3a2); same calls, params and query keys (`fetchBookings` plus its cursor for "Show more" past the first 25, `fetchBookingDetail`); Declined, Expired and Cancelled filters added (the API already takes them, client only); one named link per row, every state, 404 "That isn't on file"; money only from API fields with cents (v1 rounded), commission in shillings Ops only, no deposit (none on the wire); labelled by status: the API rewrites commission and owner's share on close (0 on decline, expiry and an owner's early cancel; the late-fee split on an owner's late cancel), so a closed booking shows "Commission on record" and "Owner's share on record" with "A closed booking shows what it records after closing." and never "Owner nets" or "Paid" (a payment that went through says how the booking ended and that refunds aren't shown here); Nairobi dates; read only, as v1; rules in `lib/orders-view.ts` (tested) |
| O3a2 | built, in review (2026-12-10): Services (towing) list and case on v2, not from a canvas or preview screen; same calls, bodies and query keys (`fetchServiceRequests` plus its cursor for "Show more"; "Open" sends no `status`, tested as URLs; v1's quote check and `amount_cents` expression byte for byte), no `Idempotency-Key` (owner item); new client-only confirm sheets on tow quote (echoes `formatKes` of the cents sent: "4999.5" is KES 4,999.50, "1e5" KES 100,000; a blank amount reads "Subject to discussion"), decline (note sheet, 1 to 1000 as the API, kept on failure) and complete (the renter isn't emailed); a failure closes the sheet, shows one alert and re-reads the case, list and Inbox; quote panel only when `quoted_at` is set (v1 showed one on a request declined before any quote); quote labelled by status ("Quoted price", "Agreed price", "Quote on record"; the API keeps it on close), no paid words, no commission or deposit (towing has no payment rail); Nairobi times; rules in `lib/orders-view.ts` (tested) |
| O3b | built, in review (2026-12-10): Garage jobs list and case on v2, not from a canvas or preview screen; same calls, params, body, cursor and query keys, one `adm-` `Idempotency-Key` per attempt as v1; the release / refund choice moves into a settle sheet (two radios, a required note of 5 to 2000), where release names the API's `merchant_net` and refund names no figure and says a payment already sent back isn't sent again; after a failed settle the page stays locked until the job is read again, and one already settled says so instead of an alert; money labelled by status ("Paid by the customer" only with `paid_at`; refunded and cancelled read "Order total" and "Garage's share on record"), commission in shillings Ops only; list totals no longer sit under "PAID" when unpaid; Nairobi times; role scoping unchanged (support and finance); rules in `lib/garage-view.ts` (tested) |
| O3c | built, in review (2026-12-10): Parts orders list and case on v2, not from a canvas or preview screen; same calls, body, query keys (plus the list's cursor) and one `adm-` `Idempotency-Key` per attempt as v1; settling now asks first in a sheet (client only) listing the parts to refund and to release with the API's own line amounts, no total (v1's client "Refund now" sum dropped), the required note of 3 to 2000; the delivery fee is said to be due back only when every part ends refunded and it is above 0 (the API's `settleIfDone` rule); a failed settle keeps the ticks and the note and re-reads first; money labelled by status ("Paid by the customer" only with `paid_at`, "Order total after refunds" once completed with a refunded part, "on record" on refunded and cancelled); commission in shillings Ops only; Nairobi times; role scoping unchanged (support and finance); `S`, `STORE_ORDER_STATUS` and `kes` deleted; rules in `lib/parts-orders-view.ts` (tested) |
| O4 | built, in review (2026-12-10): Ops payouts queue and run on v2 (Money group; plan `docs/superpowers/plans/2026-12-10-o4-o7-money-people-comms-settings.md`), not from a canvas or preview screen; same calls, empty body, query keys (plus the list's cursor) and one `Idempotency-Key` per open sheet, the run page keyed by id; no mark paid, hold or cut now; `sendable` is the figure everywhere, `net` only on the run when it differs; Pay asks in a sheet that re-reads the run first and names the account, never a bank; a retry needs "I checked the statement. It did not go."; after a failed press Pay is locked until a plain read lands (fails closed, "Check again"), at least 60 s when the press proved nothing, and the next try then needs the statement tick (kept across leaving the page, a reload and other tabs of the browser); what happened is told by the attempts, never the status alone; words for every refusal code; nothing says sent or paid unless the status proves it; the 10 s re-read stops after 2 minutes; links only where `canOpenOps` allows; 403 words on the shared list and case states; `payouts/status.ts` deleted; rules in `lib/payouts-view.ts` and the `lib/payout-pay.ts` reducer with `lib/payout-mark.ts` (tested). Reviewed 2026-12-10: no musts, nine findings then five, all applied |
| O4b | built, in review (2026-12-10): Ops sign-in on v2 (password step, code step), not from a canvas or preview screen; same two calls, bodies, session and landing as v1, no API change; words for a wrong pair (never which), a disabled account, a wrong or expired code, a rate limit, no connection and a server error; one focused `role="alert"`; the page now says why a session ended ("You were signed out after 20 minutes idle."), kept in memory when the API refuses a refresh; Ops has no resend call, so Start over texts a new code; rules in `lib/sign-in-view.ts` and `lib/signed-out.ts` (tested) |
| O5a | built, in review (2026-12-10): Ops Merchants list and the sales agent's My merchants list on v2 (People group), not from a canvas or preview screen; same calls, params, bodies and query keys (plus `"pages"`), no API change; agent filter and names owner only, agents see only their own rows (API-scoped); Merchants pages past v1's 25 with "Showing N of T", counts drivers, drops "Back to vehicle review"; My merchants shows a failed sign-up link (v1 hid it) and puts each resend's result on its row ("We sent a new invite" only when the API says `invite_sent`, which it awaits); `QueueList` filters optional; rules in `lib/people-view.ts` (tested); reviewed 2026-12-10 (no musts, seven notes applied: Resend locked until the list is read again, its own rate-limit words, a re-read only after an unexplained failure, one status region per row, readable reasons on disabled buttons) |
| O5b | built, in review (2026-12-10): Ops merchant file on v2, not from a canvas or preview screen; same seven calls, bodies, keys, query key, invalidations, `?from=` and checklist-first gate, no API change; Reopen review now asks first in a sheet (client only) that says they aren't told; Approve and Request changes say "We also try SMS and email"; "Message merchant" owner only (v1 sent reviewers to a 403), fleet and driver rows links only where `canOpenOps` allows; 403 and 404 words; a failed press closes its sheet, keeps the note, locks the page until one plain read ends (up to 45 s for the press, then 35 s for the read) and never says "failed" unexplained; "Verified" only where the API says so; payout details as v1 showed them; `review/styles.ts`, `DRIVER_STATUS` and the v1 colour maps in `console/status.ts` deleted; rules in `lib/merchant-file-view.ts` (tested) |
| O5c | built, in review (2026-12-10): Ops Add merchant and the agent's Fill in onboarding panel on v2, not from a canvas or preview screen; same three calls, bodies and keys (confirm sends none), validation, roles and new-tab link, no API change; a lost answer to Add searches My merchants and holds Add until the list is read ("Check again"); "We emailed X a link" only with `invite_sent`; refusals on their fields, one focused alert, offline told without blocking; the owner's code and the link in component state only, the link dropped when the panel closes (a plain click on it, or Close) or at its `expires_at`; `agents/ui.tsx` deleted; rules in `lib/agent-forms-view.ts` and the `lib/assist-panel-state.ts` reducer (tested). Reviewed 2026-12-10: no musts, eight notes applied |

**Owner items from O3 (Orders; not blockers unless marked):**

- **SECURITY/MONEY: fixed, in review (2026-12-10, owner-approved).** A
  garage refund could pay the same M-Pesa payment back twice: money
  already returned as `order_duplicate` or `order_closed` was sent again
  as `order_refunded` when Ops refunded a problem. Now a payment is never
  refunded more than it took, whatever the reasons
  (`docs/decisions/payments.md`, `lib/refund-room.ts`,
  `garage/__tests__/double-refund.test.ts`). Parts item refunds on a
  checkout paid twice had the same fault; fixed with it. The read-only SQL
  for payments already over-refunded is in `payments.md`. **Owner items,
  not built:** A. mark a failed refund settled by hand, so it can't be
  paid again; B. a booking or merchant invoice paid twice never gets the
  second payment back; C. a Co-op 5xx is treated as refused, and a late
  success after it is dropped.
- Confirm the new client-only sheets: tow quote send, tow decline, tow
  complete (O3a2), parts-order settle (O3c); the garage settle becomes a
  sheet (O3b).
- Services quote / decline / complete take no `Idempotency-Key` (no money
  moves; `admin-service-requests/routes.ts` says why). Leave as is?
- Parts refund preview: v1's client-summed "Refund now" went in O3c (its
  fee rule differed from the API's). A total back needs an API preview
  field, contract first.
- Garage resolve never calls `req.idempotency.complete()`
  (`garage/routes.ts:347`), so a retry after a lost response gets 409
  `order_not_in_problem`, not the stored answer. No double refund from
  this (the `move(["problem"])` guard holds). API follow-up.
- Bookings, services (O3a2) and parts (O3c) now show cents where v1
  rounded to whole shillings; refunds still go out in whole shillings.
  Display only.
- **Tow quote email shows odd cents oddly (O3a2, API copy):** the quote
  email prints `(amount / 100).toLocaleString("en-KE")`, so a quote of
  KES 4,999.50 reaches the renter as "KES 4,999.5". No amount changes.
- **Ops can't see a garage refund (O3b, API):** the admin job sends no
  refund, so the page can't say whether it reached the customer or which
  payments were skipped (only the resolve audit row lists them).
  Contract-first follow-up. Also: when every payment was skipped, the
  garage is told "the customer was refunded" and the customer is told
  nothing; and an extra-work quote still open when a problem is raised
  stays open after the job is settled.
- Garage jobs has no Cancelled filter (v1 had none; the API takes it).
  Add it?
- **Ops can't see a parts refund (O3c, API):** the admin parts order sends
  no refund. If the payment limit caps or skips one, the part still reads
  refunded and still comes off the shop's share; only the `refund.limited`
  audit row says so. Contract-first follow-up.
- A parts problem the shop refunded itself leaves no Ops note, so the
  settled order shows only what the customer said (O3c, API).
- Parts orders has no "Sent" filter (v1 had none; the API takes
  `in_progress`). Add it?
- **Declining an accepted tow (O3a2):** v1 and the API let Ops decline a
  request the renter already accepted; the renter is then emailed "We
  can't take this one". Kept; say if an accepted job should only be
  completed.
- The admin booking API sends no refund: a declined, expired or cancelled
  booking whose payment went through says "Refunds aren't shown here".
- **Ops can't see a kept late fee or the refund owed (O3a, API):** the
  `bookings` row holds `refund_amount` and `cancellation_fee_amount`
  (written on decline, expiry and cancel, `bookings/service.ts`), but
  `GET /admin/bookings/:id` sends neither. Follow-up: a contract-first PR
  adds both to `openapi/admin-bookings.yaml` and the detail; the screen
  then shows them instead of "Refunds aren't shown here".
  Booking cancel / refund / dispute (and the Disputes page, still
  `built: false`) is a later phase.

**Owner items from O5c (not blockers):**

- A wrong owner's code is sent twice: the console retries any 401 after a
  token refresh (`apps/admin/src/lib/api.ts`), and the API answers a wrong
  code with 401, so one typo can spend two of the five tries. As in v1. Fix:
  don't retry on `otp_incorrect`.
- The owner's-code boxes ask the phone for a texted code (the shared
  `CodeInput`'s `autocomplete="one-time-code"`), so the agent's phone may
  offer the agent's own sign-in code. As in v1.

**Owner items from O5b (not blockers):**

- Reopening an approval tells the merchant nothing, though their listings
  come off the site and payouts stop. Tell them? (A later API change.)
- The file shows the payout account number in full to every reviewer with
  the `merchants` queue, as v1 did. Mask it?
- "Cut now" (API only, no screen) still pays a merchant whose approval is
  reopened; only the daily run skips them (`docs/decisions/payments.md`).

**Owner items from O4 (Money; the screen doesn't wait on them, switching payouts on does):**

- **MONEY, before payouts are switched on:** a failed payout may have been
  paid; the account and the bank on a run can differ; Pay and cut now
  never re-check the merchant; Pay should carry the last attempt it
  expects (`docs/decisions/payments.md`, open owner items a to d). Not
  built.
- **MONEY:** a payment attempt never handed to the bank, or unanswered
  after 7 days, is never asked about again and blocks a retry. The page
  says "Tell the owner" past a day. Not built.
- **SECURITY:** one owner item, in its own PR before O7b.

**Sale-records `Idempotency-Key`: built, in review (2026-12-10)** -
contract, route (after `requireAdmin`, replay returns the stored
response), `sales-api.ts` (`idem()`, one key per click) and API tests
(missing key 400, replay with no second invoice or audit row, another
body 409); no decision, body, fee or void rule changed.
Owner items from its review (not changed, every keyed route): the
idempotency scope uses the route pattern (`:recordId`), not the real id,
so the same key and body on another record would replay the first
record's answer (the portals send a fresh key per call, so they can't hit
it; fix: hash `req.originalUrl` into the scope); a throw after commit
(enqueue, re-read) gives 500 and releases the key, so a retry gets 409
`sale_record_not_disputed`, not a replay.

**Was queued after O2e:** `POST /admin/sale-records/:id/decide` ("record"
raises a sale-fee invoice) takes no `Idempotency-Key`: a contract-first
API PR adds it (`openapi/admin-sales.yaml`, route, `sales-api.ts`, the
stale "Nothing here moves money" comment). No double invoice is possible
today (row lock, status guard, one live invoice per record); O2d keeps
the call as is and disables the button while pending. Parts review
remove (`POST /admin/parts/reviews/:id/remove`) has no key either; it is
audited and moves no money.

**Owner items from O2c2 (not blockers):**

- Parts reports and reviews read one page of 100 (v1's call, kept; the
  API has a cursor). Past 100 the page now says so ("Showing 100 of N",
  "Showing the first 100") instead of v1's total over a short list.
  "Show more" there needs a new query key; with O2e or on request.
- The parts case doesn't say whether this approval is the product's
  first, which is the one that counts toward the seller's 20
  (`first_approved_at` isn't on the wire, and `live_at` is no stand-in: a
  trusted seller's product goes live on submit without an approval), so
  the approve sheet says "Only a product's first approval counts toward
  20" and, at 19, "If this is its first approval, it makes 20. At 20,
  this seller's new products go live without review." Exposing
  `first_approved_at` would let it say which.
- Lifting a seller's parts pause stays one click with no sheet (v1);
  pausing asks for a note.

**Owner items from O2d (not blockers):**

- Sale reports and viewing requests read one page of 100 (v1's call,
  kept; both endpoints have a cursor). Past 100 the page says so;
  "Show more" needs a new query key, with O2e or on request.
- For O2d2 (seen while reading the API, not changed): `/sales/money`'s
  v1 lede says "CRAL's fee on each car sold, owed by the seller within 7
  days", but `GET /admin/sale-invoices` also lists listing-fee and boost
  invoices (`kind`), and their unpaid ones never go overdue (they lapse)
  yet count in the "Open" tile's count and total. v1 shows no kind. O2d2
  can name each row's kind from `kind` and reword the lede; whether the
  Open total should mix the three is the owner's call (no amount or rule
  changes in O2d2). **O2d2 fixed the words only**: each row names its
  kind, an unpaid listing fee or boost says it lapses, and the lede and
  Open tile say Open holds not-yet-due sale fees plus every unpaid
  listing fee and boost. What Open counts is unchanged and still the
  owner's call.

**Owner items from O2d2 (not blockers):**

- Sales and disputes reads one page of 100 (v1's call, kept; the API has
  a cursor). Past 100 the count says "Showing the first 100".
- The Open tile still mixes sale fees with listing fees and boosts (see
  above); splitting it needs an API change to `summary`.

**Owner items from the merchant PRs (not blockers):**

- **SECURITY (M9a, API, not fixed in M9a):** `patchOnboarding`
  (`apps/api/src/modules/merchant/service.ts:314`) has no
  `onboarding_submitted` check, so a locked merchant can
  `PATCH /merchant/onboarding {phone}` directly, verify it by OTP, and
  move the M-Pesa payout number without review; the same route also takes
  names, IDs and bank fields. Settings no longer calls it; onboarding
  still does before submission. Follow-up: reject those keys after
  submission (409 `profile_locked`), contract first.
- "Earned today" has no API figure: Today shows the next payout and
  paid this month instead (M1). A money call.
- `counts.requests` includes `quoted` (waiting on the hirer), so Today's
  "Answer N booking requests" and the Bookings tab badge overstate (M1).
- The rate field says "per day" for trucks and machines: the API needs
  `daily_rate` on every listing whatever its unit (M3a, M3b).
- The verified badge request records intent only (no payment, no Ops
  queue), and its review-history event says "M-Pesa request sent"; the
  page hides the request until it is built (M3b).
- Deleting a listing that has had bookings fails (`ON DELETE RESTRICT`)
  with a server error, not a clear 409 (M3b).
- The driver submit notification still says "Reviews take up to two
  working days" (no SLA enforces it), as the vehicle copy does (M3a, M4).
- A live driver can't renew an expired licence from the portal: the API
  would patch `licence_expiry` on upload and return them to the catalog
  before review. Needs an API review gate (M4).
- "This is me" on Add a driver reads only the first 100 drivers (M4).
- A refunded garage or parts order still returns the snapshot
  `take_home` to the merchant (the page hides it), and an order's
  `total`/`take_home` are set at accept, before payment (M6c).
- A refunded parts store order keeps its `take_home` (and `total`) on
  the wire (`settleIfDone` and `cancelUnsent` leave the money columns);
  payouts are safe (`payableOrders` takes completed only), so it is
  display only: the merchant screens hide it (M7b).
- Unpaid garage and parts orders never expire (`garage.md` "Not
  built"), so "Waiting for payment" can sit forever (M6c).
- Parts order notifications round money (`kesText` in
  `parts-orders/fulfilment.ts` and `settlement.ts`: "KES 4,055 to you")
  while the screens show exact cents (KES 4,054.50). API copy unchanged;
  an owner call (M7a).
- **Payouts, money (M8, stop-and-report, not built):** the payout rail
  sends whole shillings (`lib/disbursements.ts` `Math.floor(cents / 100)`),
  so a run's net in cents, shown exactly on screen, can exceed what lands
  by under KES 1. The receipt PDF, payout notifications and the support
  email round (`formatAmount`, `Math.round`, `payouts/service.ts:130`), so
  they can differ from the screen by up to 50 cents. Showing the sent
  amount needs an API field; a money call.
- **Payouts, schedule (M8):** `payoutPosition`'s `nextDate` falls back to
  the next Monday when no run is cut, also for monthly and bank merchants
  (paid on the 1st), so the "Next payout" tile's date can be wrong. A
  schedule rule, API side.
- **Payouts, API copy shown verbatim (M8):** the paid-this-month note says
  "1 runs"; the Clearing note says "vehicles still out on hire" for
  drivers and garages; the processing footnote says "The bank usually
  confirms" on an M-Pesa run; the paid footnote says "completed hires"
  for garage and parts lines; `destinationFor` always says mpesa and falls
  back to U+2014 (the screen no longer shows `summary.destination`); the
  statement CSV's "M-Pesa code" header shows on bank runs; the scheduled
  footnote states the clearing rule (the screen hides it on scheduled
  runs). The failed footnote's "CRAL support is looking into it" has no
  backing process.
- **A closing account is not paid (M9a):** `cutDuePayoutRuns` takes
  `u.status = 'active'` only, so a `pending_deletion` merchant's money
  waits until they keep the account, and their listings stay up. v1
  promised neither; Settings now says "No new payout runs are scheduled while it is
  closing" (Finance's cut-now in Ops has no status check) and nothing
  about listings. A money call.
- **2FA codes go to the old number after a phone change (M9b, API):**
  an approved profile phone change moves `users.phone` but not
  `two_factor_phone`, so sign-in codes keep going to the old handset until
  the merchant turns 2FA off and on. Settings names the 2FA number from
  `GET /auth/2fa`, so it at least shows the old one.
- **Closing account and payouts (M9b):** the Security tab now says "No
  new payout runs are scheduled while your account is closing. Close it
  after your last payout." and drops v1's "Hires already running still
  finish and still pay out" and "Listings come down". Whether a closing
  merchant should still be paid (and listings hidden) is the money call
  in the M9a item above. The deletion email (`requestAccountDeletion`)
  was aligned in M9b (no listing or payout promise).
- **Account documents never uploaded read `pending` on the wire (M9a,
  API):** `getProfile` defaults `review_state` to `pending`; the screen
  shows "Needed" when `document_id` is null.
- **Statement months sum every run (M9a):** `listStatements` adds each
  run's net in the month whatever its status (scheduled, failed), so a
  month's "net" can include money not sent. Display only.
- **Payout queries are never answered in the product (M8):** nothing sets
  `payout_queries.status = 'answered'` or `response` (no Ops path); the
  screen shows "With CRAL support" and never claims a reply time.
- **Onboarding earnings example dropped (M10b1):** step 1 showed "what one
  car can earn, KES X a month, after CRAL's service fee" from a made-up
  rate and quantity. Gone until the owner gives a backed figure (a real
  rate and a real month); the pills and the garage and selling "how it
  works" cards stay.
- **Under assist the server can hold a company paid by M-Pesa (M10b, API):**
  an agent's "Registered company" sends `owner_type` only (the
  `payout_method` flip is an assist-forbidden key), so the row stays
  `payout_method = mpesa`. The owner's screen forces the bank path for a
  company but sends the draft's `mpesa`, and `assertCompleteForSubmission`
  checks the M-Pesa path when `payout_method` isn't `bank`; only
  `PUT /merchant/payout-settings` refuses 422 `mpesa_not_allowed_for_company`
  (`merchant/service.ts:765`). A company could submit with an M-Pesa
  payout. Follow-up, API side: flip `payout_method` to `bank` when
  `owner_type` becomes `company`, or refuse it at submit.
- **Payout timing words (M10b):** onboarding's "Same-day, to a Safaricom
  line", "M-Pesa arrives the same day" and "1 - 2 working days" are unbacked
  (runs are cut weekly or monthly and paid by Finance). M10b2 dropped them
  and says what Settings says (M9a): money is "added to a payout run on
  Mondays" (M-Pesa, the `payout_schedule` default) or "on the 1st of each
  month" (bank, every company; `payoutDueOn`). Never a "paid on" day.
- **The onboarding M-Pesa "other number" is never paid to (M10b2, API):**
  Your details still offers "Same as my phone number" off with an M-Pesa
  payout number (`payout_same`, `payout_detail`; v1's payload and
  `assertCompleteForSubmission` check it), but `merchantPayoutDestination`
  pays M-Pesa runs to `users.phone` only, and Settings' `PUT
  /merchant/payout-settings` resets `payout_same = true`. The field's hint
  now says "M-Pesa payouts go to your phone number above." Follow-up,
  with an API change: drop the other-number field and `payout_detail`
  from onboarding (client, PATCH schema and the submit check).
- **"Reviews take up to two working days" in API copy (M10c, API):** the
  vehicle and driver event bodies a merchant reads on the vehicle and
  driver pages promise a review time nothing backs (no SLA):
  `merchant/service.ts:1283` (onboarding submit), `vehicles/service.ts:736`
  and `:755`, `drivers/service.ts:604`, and the demo seeds. The screens
  dropped the same claim (M3a, M10c). Follow-up, API side: drop the
  sentence.
- **Insurance expiring today passes the date field but not submit (M10c2,
  API):** `assertNotPast` (`lib/dates.ts`, the vehicle PATCH) compares
  calendar days, so today is accepted, but `assertCompleteForSubmission`
  compares instants (`new Date(insurance_expiry) < new Date()`), so a
  cover that runs out today stops the submit. Review mirrors the submit
  ("runs out today"). Follow-up, API side: one rule for both.
- **Remove under assist (fixed in M10c2, client):** the API 404s an
  assist's delete of a file the agent did not upload. Documents and
  `PhotoUpload` no longer read that 404 as "removed": they reload the
  draft and drop the row only if the file is gone, else say it can't be
  removed in this assist session.
- **An assist link can be opened again within its hour (M10d, API):**
  the assist token is a 1-hour bearer token with no single-use check;
  the page drops the fragment from the address bar, but the same link
  opened again (another tab, another device) signs in as the agent until
  the hour is up or a newer assist replaces it. The landing now says "works
  for one hour", not "once". Follow-up, if wanted: a one-time exchange
  (the link carries a code the API swaps for the token once).
