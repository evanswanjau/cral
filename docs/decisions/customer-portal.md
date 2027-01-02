# Customer portal (`apps/customer`)

The detailed status, gaps and decisions are in
[`docs/plans/customer-portal.md`](../plans/customer-portal.md) - read it
before working here. This file keeps the rules that cross into other
portals.

- **A renter's booking is a real `bookings` row** the merchant sees in
  their Bookings screen; `POST /bookings` prices server-side
  (`bookings-payouts.md`). Payment is an STK push (`payments.md`).
- **Renters get their own notifications.** `notifications.merchant_id` is
  nullable and `user_id` exists; `notify()` takes exactly one of
  `merchantId` / `userId`. Confirming, declining or merchant-cancelling a
  booking writes the hirer an in-app row (`GET /me/notifications`,
  `openapi/customer-notifications.yaml`). Renter documents (ID, licence
  with expiry) use `documents.user_id` the same way.
- **Hire groups** (PR H1 of `docs/plans/hire-that-works.md`, 2026-11-26):
  the catalog takes `group=cars|trucks|machinery`, cars = sedan + SUV +
  van, so "any type" on the cars page never lists a truck or a machine.
  `GET /catalog/hire-summary` gives each group's live count and cheapest
  price in that listing's own unit (quote-first listings counted, never
  priced); `GET /catalog/counties?group=` counts one group. Machines carry
  a `machine_type` filter.
- **Renter papers by hire type** (PR H5, owner's decision 3, 2026-11-26):
  the national ID always; the driving licence only when the renter drives
  (a self-drive vehicle with no driver of the owner's, and none added).
  A chauffeured truck, a machine with its operator or a driver-only hire
  needs the ID alone. One rule, `apps/api/src/lib/renter-papers.ts`, read
  by the request gate (`documents_required`), the pay gate
  (`papers_not_cleared`: no STK push until Ops has cleared them), the
  pickup gate (`hirer_documents_not_accepted`, now a backstop) and the
  merchant's `id_verified`. The booking carries a `documents` block, and
  Trip detail shows "Papers being checked - pay once cleared" in place of
  Pay. The Ops nav shows how many renters are waiting.
- **Trip detail says how long the dates are held** (hire safety HS4,
  2027-01-02; the rules are in `bookings-payouts.md`). The words are
  `apps/customer/src/lib/hold-view.ts`; the facts are the API's (`hold`,
  `dates_held`, `close_reason`, `can_cancel`, `money_back`). "Nothing was
  charged" shows on a released trip only when `money_back` is `none`. A
  request waiting behind another renter never says who. Deadlines are
  written by `@cral/types#nairobiDeadline`, the same as in the messages.
  Not from a canvas: v2 trip cards.
- **The exact pickup address shows once the hire is paid in full**, not when
  it is confirmed, and is read live. Null for a truck (its route shows), a
  driver alone, and a booking that was called off. An owner who set none:
  the county and "Contact CRAL support for the exact place."
- **The pickup code is never shown in the customer app**: only a hash
  exists and the code goes out by email; trip detail shows the handover's
  state. For a booking with no car of the merchant's (a driver alone),
  the code goes to the driver by SMS instead, and trip detail has a
  "Start the job" card where the renter **types** the code the driver
  reads out (DR4, `drivers.md`) - the app still never displays one.
- **Renters see a driver's full name** and photo (DR2, when the
  merchant added one; else the first letter) and nothing else about
  them (`drivers.md`). The photo carries no "verified" mark.
- Auth screens share the merchant auth layout; a renter's reset link opens
  on the customer site.
- "List your car" sends people to the merchant app; the customer copy was
  dropped.
- Several screens were built without a canvas file (marketing pages, C8
  trips/account/notifications, towing, truck forms); see `design.md`.
- Deployed twice: `cral.co.ke` (production, VPS) and
  `app-cral.vercel.app` (tracks `develop`, talks to the dev API) - see
  `deploy.md`.

- Customer PRs are numbered `C*` (C4 booking flow, C8 trips, C9 marketing, C11 Ops renters/bookings). Renter documents: `documents.merchant_id` nullable + `user_id`.
- **One hire search at `/hire`** (PR H4, 2026-11-26,
  `docs/plans/hire-search-first.md`; replaces H3's three listing pages).
  `?type=cars|trucks|machinery`, none = All; titles "Vehicles / Cars /
  Trucks / Machinery on hire". A Type dropdown (not tabs) opened the filter
  bar (type chips since C1, below); each type keeps H3's filters, and All has county and dates only.
  Changing type keeps `county`, `from`, `to` and a sort the type offers,
  and drops the rest. The county is `county` for every type (a truck's
  "from"), sent to `/trucks/:id` as `from_county`.
  - **"All" never sorts or caps by price**: per-day, per-trip and
    quote-first listings have no one price to compare. It offers
    Recommended (newest first), Newest and Best-rated owners; a price sort
    in an All link is ignored. Pick a type for price.
  - Paging is a "Show 24 more" button on the cursor (no infinite scroll).
    Filters past where and when sit behind one "Filters" pill (a bottom
    sheet on a phone) and show as removable tags.
  - The short text for search engines (a paragraph and three questions
    with FAQPage JSON-LD) sits **below** the results.
  - `/cars`, `/cars/search`, `/trucks`, `/trucks/search`, `/machinery`,
    `/machinery/search` and `/browse` redirect to `/hire?type=...` with
    their query. Detail and booking paths (`/cars/:id`,
    `/trucks/:id/request`, ...) did not move. The sitemap lists `/hire`
    and its three typed views (each its own canonical URL), not the old
    paths.
- **Masthead** (Home v3, owner 2026-12-10; `menuItems` in
  `components/site/header-tabs.ts`): Buy and sell, Hire (a dropdown of
  Cars, Trucks and Machinery), Drivers, each with its icon, then any
  launched service. "Earn with CRAL" is a text link, so a page's own
  button is the only solid blue one. On a phone the menu is a second row,
  where Hire goes to `/hire`; Home has no second row. The footer lists
  the services one by one in the same order.
- **Cars for sale** (CS3b, 2026-12-03, `car-sales.md` "Buy pages"):
  `/buy` (the `/hire` page's shape: count, one filter bar of make, price
  band, year, county, gearbox, body and sort, removable tags, "Show 24
  more" on the cursor, a paragraph and three questions below) and
  `/buy/:id`. Home's "Buy and sell cars" block went in C1: buying is
  Home's "Buy a car" tab now.
  "Sell your car" goes to the merchant app's
  `/create-account?offer=selling`, which pre-picks "Cars for sale".
  **Contact the seller** (2026-12-10, replacing viewing requests):
  `car-sales.md` "Contacting the seller".
- **`/drivers` is a search like `/hire`** (DR1, 2026-11-27,
  `docs/plans/drivers-that-work.md`): "Drivers for hire", one bar
  (County, Rate, dates, or a date and two times for hour or trip, Sort
  by price), a count ("5 drivers in Nairobi free on those dates"),
  results, "Show 24 more" on the cursor. The hero, four steps, prices
  and five questions became a paragraph and three questions below the
  results; "Drive for a living?" is last. Drivers stays its own masthead
  tab right after Hire. Server rules in `docs/decisions/drivers.md`.
- **Home is a general front door** (Home v3, approved by the owner on
  screen 2026-12-10; replaces C1's search-first Home and its six tabs).
  It links every service, in the menu's order, and says what CRAL is. The
  search is a sentence, "I want to hire a car in any county"
  (`lib/home-search.ts`); its county list is live counties only, and "any
  county" works without it. "New on CRAL" mixes the newest hire and sale
  listings, half each, with a facts line and no listing ref. Home's copy
  names no payment method, and "Pay through CRAL" is said of hiring only
  (a car buyer pays the seller). Coming soon still follows the launch
  switch, a button opening a Notify me sheet, never a link
  (`lib/coming-soon.ts`); a launched service moves to an "Also on CRAL"
  row above it. "Earn with CRAL" on Home goes to its For business band.
  Brief: `docs/superpowers/plans/2026-12-10-home-v3-customer.md`.
  Still open: LCP is over budget (`docs/plans/redesign.md` "Baseline").
- **A new page opens at its top** (Home v3): `SiteShell` scrolls up on a
  new path. Back and forward, and a change of query alone, don't.
- **`/hire` on v2** (C1): county chips (the six busiest, then "All
  counties" in a sheet) and type chips (one at a time; tap again for All)
  stick under the masthead; v2 one-photo cards; each type's own filters,
  Sort and tags stay below, not yet restyled. No town chips: the catalog
  has county only. No hire card is skewed: hire has no paid placement.
  Quote-first listings read "Price by quote"; samples keep their tag.
  States: card skeletons, a slow bar after 3 s, offline, error, and an
  empty state that says "No X match" when a filter narrowed it.
- **Pages load on demand** (Phase 7 PR R1, 2026-12-06). Every route but
  Home is `React.lazy` in `apps/customer/src/routes.tsx`; `SiteShell`'s
  outlet and `App.tsx` (for the auth screens) are wrapped in `Suspense`.
  `vendor` holds only React, React DOM, React Router and React Query, so
  icons and other libraries stay with the pages that use them; budget is
  under 150 KB gzipped for the first route (`docs/plans/redesign.md`
  "Baseline"). `future.v7_startTransition` keeps the old page up while
  the next one's code loads, so the empty fallback shows only on a deep
  link. A tab left open across a deploy reloads once per build on
  `vite:preloadError` (`main.tsx`); offline, or for Home's idle prefetch
  of the hire search and listing pages (`lib/prefetch-pages.ts`), it
  doesn't. Open: a slow navigation to a page that wasn't prefetched shows
  no progress while it loads; a later PR adds a quiet top bar.
- **Head tags without the app** (Phase 7 PR R4, 2026-12-06).
  `index.html` has one `<!-- cral:head -->` block. Marketing pages'
  title and description live in `src/lib/seo-pages.ts`; the page's
  `useSeo` and the build (`vite.config.ts`, writing `dist/<page>.html`)
  both read it. Listing links (`/cars/:id`, `/trucks/:id`,
  `/machinery/:id`, `/drivers/:id`, `/buy/:id`) get the block filled by
  the API (`GET /share/{kind}/{id}`, nginx in front; `deploy.md` "Share
  previews"). `CarDetail`'s description uses the same words as the
  preview; `DriverBook`'s is a shorter "Driver for hire in X.". Preview copy makes no checked/verified claim, and
  a sample listing previews as the plain shell.
- **Listing detail on v2** (Phase 7 C2, 2026-12-07, from the approved R5
  preview's Car detail; rules in `lib/listing-detail.ts`). `/cars/:id`,
  `/trucks/:id` and `/machinery/:id`: a hero `PhotoStrip` (photo one
  eager and high priority, the rest mount on the first swipe), the
  `H-` ref, title (a machine without its year, as its card), county, the
  facts grid, "Share on WhatsApp", "Checked by CRAL" and "Listed by".
  - **A missing fact is hidden, never a placeholder:** no truck type or
    load, no county, no ref, no photos, no cleared papers each drop their
    row. A truck shows no seats or "Self-drive"; a machine no gearbox.
  - **No score and no review list** (spec: "No ratings unless real volume
    exists"; the preview's owner block has none). The `Vehicle` JSON-LD
    keeps its real `aggregateRating`. The owner decides a volume to bring
    them back.
  - **"Listing reviewed by CRAL"** shows on every non-sample listing: the
    catalog serves only live listings of approved merchants, and a listing
    becomes live only through Ops approval. Its limits: price, unit and
    the driver option change on a live listing without a new review, and
    a re-uploaded paper sits pending while the listing stays live (photo
    re-uploads not checked).
  - **"Checked by CRAL"** lists cleared papers only (no "in review"
    rows); the API reads an accepted paper past its `expires_at` (a
    Nairobi day) as not cleared. One "What we check" link.
  - **The share link is the canonical URL** (`https://cral.co.ke/<kind>/<id>`,
    no dates, route or search), the one R4's preview fills.
  - A sample claims nothing: no review row, no papers, no share, no phone
    bar, the sample notice in place of the panel.
  - Booking panels (`CarRequestPanel`, `TruckRequestPanel`) are today's,
    unchanged, in a chrome-less aside; a phone sticky bar shows the rate
    and takes the renter to the panel ("Pick dates" / "Add your route",
    not from the preview), hidden while the panel is on screen. C3
    redesigns booking.
  - States: loading skeleton in the page's shape and the slow bar after
    3 s, offline (also a first fetch paused offline), not-found (a 404
    only), and a retryable error. A cached listing stays up when a
    refetch fails.
  - Dropped from the v1 page: the "Verified" pill, the registration plate,
    "IN REVIEW" rows, the owner's listing count, "Not given" cells, and
    the CATEGORY and MIN. HIRE cells (the date panel enforces the
    minimum). The tab title keeps "Make Model Year" for every kind, as the
    share preview; the h1 drops a machine's year, as its card.
- **Booking and pay on v2** (Phase 7 C3, 2026-12-07, from the approved R5
  preview's Car detail and Pay screens; plan
  `docs/superpowers/plans/2026-12-07-c3-booking-pay.md`).
  - **The live price slip is the API's quote** (`lib/hire-quote.ts`,
    `bookings-payouts.md`): the detail panel, the phone bar, the booking
    page and the sign-in brand panel all read it; the client formats cents
    and never adds a price. Another owner's driver reads "Driver (separate
    payment)" and "Total, 2 payments". A stale figure (a newer quote
    loading) is dimmed and can't be booked against; a refusal shows the
    API's words; a price that didn't load still lets the request go ("You'll
    see it before you pay").
  - **The choice lives in the address** (`from`, `to`, `driver`;
    `lib/booking-params.ts`), so the panel and the phone bar share one
    query. The phone bar shows the quote's total and "Request to book" once
    priced; a truck's bar still goes to its panel (the route is there).
  - **The booking road** (`lib/booking-road.ts`) replaces `BookingSteps`:
    hire, quote and driver-alone stop names; "Paid" is never ticked on an
    unpaid booking; no road for a declined, expired or cancelled one.
  - **Pay** (`components/booking/PayPanel.tsx`, `PayStage.tsx`): ready,
    sent, still waiting (after 20 s), timed out, failed, cancelled and paid,
    from `GET /bookings/{id}/payment` (`payments.md`); no Pay button until
    that read succeeds. The prompt goes to the last prompted number, else
    the account's phone, with "Change number". Paid stamps the `CB-` ref
    on as a plate with the M-Pesa receipt. "Send request" and Pay are keyed
    attempts (`lib/keyed-attempt.ts`): a double tap is one request.
  - Flagged deviations from the preview: no "Send the prompt again" while
    waiting (the API returns the live prompt), no "Share trip details".
    Not restyled yet: `TruckRouteFields`, `PhoneVerify`, and the rest of
    the trip page (C6).
- **Drivers on v2** (Phase 7 C4, 2026-12-07; plan
  `docs/superpowers/plans/2026-12-07-c4-drivers.md`; decisions in
  `drivers.md` "C4 on v2"). `/drivers` and `/drivers/:id` follow the
  preview's HireSearch and Car detail (it has no driver screen); the
  driver's price slip is `GET /catalog/drivers/{id}/quote`; paying is the
  C3 trip page.
- **Buy and sell on v2** (Phase 7 C5, 2026-12-07; plan
  `docs/superpowers/plans/2026-12-07-c5-buy-sell.md`; decisions in
  `car-sales.md` "Buy pages on v2"). `/buy` and `/buy/:id` follow the
  preview's BuyCar; the car page ends at "Contact the seller"
  (2026-12-10). "Sell your car" links to the merchant portal.
- **Account area on v2** (Phase 7 C6, 2026-12-07; plan
  `docs/superpowers/plans/2026-12-07-c6-account.md`). `/bookings`,
  `/bookings/:id`, `/documents`, `/notifications` and
  `/account` on v2 tokens, not from a canvas or preview screen. Client
  only. The trip page's cards come from `lib/trip-status.ts`
  (`tripStage`, `tripPollMs`, `cancelCopy`, `handoverLine`, all tested);
  a handover still shows a code's state, never the code; no deposit line.
  `PhoneVerify` and `RenterPapers` are v2 too (same props). Lists page on
  the API cursor under a `"list"` key segment, so they don't share a
  cache entry with `Booking.tsx` or the account menu. `/account` is
  "Where you're signed in" only.
  - Open: 2FA settings and closing an account are not in the customer
    app (they are in the merchant portal's Security tab); a customer
    account pending deletion sees no banner here. Owner's call whether
    the customer site gets them.
- **Garage pages on v2** (Phase 7 C7a, 2026-12-07): `/garage`, the
  request and order pages (garage and parts requests), `/my-cars`,
  `/my-cars/:id` and `/my-parts`. Rules in `garage.md` "Garage pages on
  v2". The launch switch table is `lib/service-routes.ts`, checked
  against `routes.tsx` by a test.
