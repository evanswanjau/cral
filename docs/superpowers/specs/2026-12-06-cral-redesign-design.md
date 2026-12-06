# CRAL redesign: customer site, merchant app, Ops console (design, draft 3)

Status: approved by the owner 2026-12-06 (Fable reviewed three rounds). Owner-agreed points are marked
**[owner]**; the lead designer's calls are marked **[call]** and can be
overruled.

## 1. Why

- The customer site works but doesn't excite. The owner wants it "really
  dope": interactive and fun, while still unmistakably CRAL.
- The merchant portal and the Ops console should feel like **apps**, not
  web pages. Ops today has 22 flat menu items and "feels like there's a
  lot going on".
- Hire, driver hire and car buying/selling are live and must keep
  working throughout. Garage, parts and towing are built but not
  launched.

## 2. Goals, non-goals, anti-goals

**Goals**
- A customer site people enjoy using on a mid-range Android phone on
  paid data.
- Merchant and Ops apps where the next job is always obvious.
- One component system in `packages/ui` that all three apps share
  visually, while each app stays a separate Vite app (CLAUDE.md).
- Per-service launch control for the not-yet-launched services.

**Non-goals**
- New business features. The redesign re-skins and re-arranges real
  flows; it doesn't add rails, prices or rules. **Named exceptions**, each
  contract-first in `/openapi`:
  - the launch switch and `GET /launch` (section 6);
  - "Notify me" (section 6);
  - Ops cross-entity search for Ctrl-K (by ref, phone, name);
  - Ops per-queue counts for Inbox;
  - share metadata for listing URLs (section 7, SEO).
- A fourth app, a meta-framework, or one shared React app across the
  portals.

**Anti-goals** (failure even if it "works")
- Slower or heavier pages than today on 3G.
- Any trust signal nothing real backs: badges, ticks, counts, ratings,
  "X people viewing" (CLAUDE.md). Fun must never fake activity.
- Showing a merchant the commission % or a hirer's deposit, anywhere.
- Breaking a live flow (hire, drivers, buy/sell, M-Pesa pay) mid-redesign.
- A site that looks half-built because "coming soon" is everywhere.

## 3. What's live where **[owner]**

| Service | Local + dev | Production |
|---|---|---|
| Car, truck, machinery hire | live | live |
| Driver hire | live | live |
| Buy and sell cars | live | live |
| Garage, parts, towing | live, fully redesigned | "Coming soon" only; public browse and new requests closed until the owner launches each |

**Today's state, to fix first:** `apps/customer/src/lib/services.ts`
marks towing, garage and parts `status: "live"`, so they are public
wherever that build runs. Production's state has to be checked before the
switch ships.

## 4. Brand: fixed vs open

**Fixed** (brand PDF, `tokens.ts`, `design.md`):
- Colours.
- Fonts: Archivo display (wdth 110), Instrument Sans UI, IBM Plex Mono for
  refs and timestamps, all self-hosted.
- Status vocabulary: pending / review / verified / rejected / boosted, glyph
  + word, never colour alone.
- The -14° red skew means paid/boosted only, once per surface.
- Plated refs (`H-…`, `CB-…`, `S-…`).

**Open** **[owner]**: component style, layout, motion, menus,
illustration, micro-interactions.

## 5. Direction per app

### 5.1 Customer site **[owner agreed, from the Fable review]**

**Front door**
- The hero stays a search: the 2026-11-26 call was "I immediately want to
  hire".
- A slim service tab row above it: Cars · Trucks · Machinery · Drivers ·
  Buy a car · Sell your car.
- Switching tabs **morphs** the search in place. Fields slide, the headline
  word swaps, and the page doesn't reload.

**Coming soon**
- Garage, parts and towing get one quiet row below the fold, never
  full-size tiles.
- Each opens a "Coming soon" sheet with **Notify me** (section 6).

**Hire search** (Airbnb grade, Kenya-tuned)
- County and town chips, and type chips. **No map**: listings are
  county-level and addresses are landmark-based. A map may come later, for
  towing only.
- Cards load **one photo**. The rest load on the first swipe or tap,
  because of data cost.
- Boosted cards are the **only angled element** in results, so paid
  placement reads at a glance.

**Car and driver detail**
- Big photos.
- Only checked facts in the "about the owner/driver" block. No ratings
  unless real volume exists.

**Booking**
- **Live price slip**: a receipt builds line by line as dates change,
  with the total in Plex Mono.
- **Booking as a road**: the progress line is a road with real stops
  (asked → owner said yes → paid → handover → returned).

**Confirmation**
- The booking ref renders as a **Kenyan number plate** and "stamps" on.
  This is a styled ref only, not a trust claim.

**Buy a car**
- Carvana-style steps that end at **"Book a viewing"**, never checkout.
  Kenyans view and negotiate.
- The sale ref plate is shown.

**Sharing:** a **WhatsApp share** on every listing and car for sale.

**Money moments** (STK prompt, waiting, paid, receipt)
- Calm, Revolut/M-Pesa-like screens.
- Explicit states for "prompt sent", "still waiting", "timed out", "try
  again" and "paid".

### 5.2 Merchant app ("my business in my pocket")

**Home is "Today"**
- Today's earnings in shillings, never the commission %.
- The next pickup or viewing.
- One primary action.
- What needs fixing: documents, rejected items.

**App shell**
- Mobile: bottom tabs.
- Desktop: a slim left rail.
- Installable to the home screen: PWA manifest and app icon only.
- No offline service worker, since stale caches are a risk. Offline is
  shown by the app's own "you're offline" state.

**Tabs follow what the merchant offers** **[call, after Fable]**.
- There is no stored merchant type. Tabs are derived from the same flags
  the portal already computes in
  `apps/merchant/src/components/portal/nav-sections.ts` (`sells_only`,
  `garage_only`, driver-only, listing counts).
- Shape: **Today · their top two offerings · Payouts (or Fees for a
  seller) · More**. Everything else is under More.
- Examples:
  - Fleet owner: Today · Bookings · Vehicles · Payouts · More.
  - Driver only: Today · Jobs · Profile · Payouts · More.
  - Seller only: Today · Cars for sale · Viewings · Fees · More.
- No separate "Switch". A mixed merchant's top two come from their
  counts.
- Garage, parts and towing items appear only where launched (section 6),
  or always on local/dev.

**Shopify-like clarity**
- Lists with filters.
- Detail opens in a full-height sheet on mobile and a side panel on
  desktop.

**Switch to buying:** stays in the profile menu (one login, two portals).

### 5.3 Ops console (Linear + Stripe, staff-friendly)

**Menu**: six groups plus pinned Settings. Each role sees only its own
groups.

| Group | Items |
|---|---|
| **Inbox** (new, replaces Dashboard) | everything waiting on me, with counts per queue; scoped by role (a reviewer sees review queues, finance sees payouts and invoices, a sales agent sees their merchants' onboarding) |
| **Review** | Vehicles, Drivers, Outlets, Car sales, Parts, Renters |
| **Orders** | Bookings, Services, Garage jobs and parts, Parts orders, Disputes |
| **Money** | Payouts, Invoicing |
| **People** | Merchants, Agent sign-ups ("Add merchant" is a button inside) |
| **Comms** | Bulk Email/SMS, Templates, Logs |
| Settings | pinned bottom |

**Search and keys**
- **Ctrl-K** searches anything by ref (`H-…`, `CB-…`, `S-…`), phone or
  name.
- No other keyboard shortcuts in this redesign.

**Detail and lists**
- **Lookups** (a booking, a payout, a person) open in a **side panel** over
  the list, so staff don't lose their place.
- **Reviews** (checklists, documents, photos) keep a **full page**: they
  need the room.
- Lists are tight, with sticky filters.

**Launch switches** live in Settings: owner role only, audited (section 6).

## 6. Launch switch and "Notify me" **[owner agreed the switch; mechanism is a call]**

**The switch**
- One switch per service (`garage`, `parts`, `towing`), stored in
  `platform_settings` as `launch.services`.
- Read by the API and served on a public `GET /launch` endpoint.

- The value is cached in memory with a short TTL (about 30 s) and cleared
  on write, because `platform-settings.ts` is not built for a per-request
  read.

**Defaults**
- **On** for local and dev, through an env default.
- **Off** in production until the owner flips it.

**Off in production means** (scoped, so no live money flow is cut):
- Only the **public browse and new-request/create routes** for that
  service answer 404. Routers stay mounted.
- Still open: payment callbacks, existing orders and requests, merchant
  routes and admin routes.
- Customer pages redirect to the "Coming soon" sheet.
- Merchant tabs and onboarding options for it are hidden.
- Ops queues stay visible to staff, so data can be prepared.
- Before the first flip, check production for open garage or parts orders
  and towing requests.

**Flipping it**
- Owner role only, in Ops Settings, written to `audit_log` in the same
  transaction.
- No deploy needed.

**Notify me**
- Phone or email, per service, stored in a real table.
- The form carries a consent line ("We'll message you once when it
  launches"), and every message carries an opt-out.
- The count is shown to Ops only, never as a public number.
- When the service launches, Ops can send one SMS or email to the list
  through Comms.

## 7. Cross-cutting requirements

**Performance budget** **[call, after Fable]**
- Today the customer build is one 775 KB chunk (222 KB gzipped) with no
  lazy routes, so **route splitting is the first customer PR**.
- Under 150 KB of gzipped JS for the first route.
- LCP under 2.5 s on Lighthouse mobile (slow 4G), and under 4 s on 3G.
- Images are responsive and lazy.
- No web fonts beyond the three, each subset.

**SEO and share previews** **[call, after Fable]**
- Today `index.html` is a 483-byte shell, so a shared link on WhatsApp
  shows no photo or title.
- **Listing URLs** (`/cars/:id`, `/trucks/:id`, `/machinery/:id`,
  `/drivers/:id`, `/buy/:id`): nginx sends the HTML request to a small API
  route.
  - That route returns the same `index.html` with title, description and
    `og:image` filled in from the listing.
  - Every visitor gets the same page (no user-agent sniffing), and the app
    boots as normal.
- **Marketing pages** (home, how it works, about, help, legal): their head
  tags are written at build time, per route.
- Settled before any customer screen PR.

**Motion**
- Every animation has a reduced-motion fallback.
- No motion blocks input.
- Motion is under 300 ms for UI and up to about 600 ms for the "stamp" and
  the road.

**States to design for every data screen**: loading, empty (a county with few listings says so plainly and offers the other
types; nearby-county suggestions are for a later version),
error, offline, and slow network.

**Accessibility**
- WCAG AA contrast.
- Focus states.
- Tap targets of at least 44 px.
- Status always glyph + word.

**Language and copy** **[owner, 2026-12-06]**
- **English only.** No Swahili, no Sheng, no toggle.
- **Say little.** Short, light copy. Don't over-explain how things work.
- **Never spell out terms-and-conditions detail on screen**: fee rules,
  cancellation rules, deposit and claims rules, commission, penalties.
  The screen gives the action and the price; the detail lives in the
  terms, linked once where it matters.

## 8. How the design is produced (approaches)

- **A. Claude Design canvases first.** This is the current rule in
  `design.md`. Every screen is drawn as a canvas, the owner approves it,
  and builders pull the source.
  - For: matches the rule.
  - Against: the canvas pull is a fragile browser-scrape, and it's slow for
    around 80 screens.
- **B. Component library first, in the existing `packages/ui` preview
  (port 5180)** **[call, recommended]**. Build the new components and 6–8
  key screen mock-ups there with real tokens. The owner approves on screen,
  and the approved preview becomes the source of truth (a `design.md`
  change, recorded).
  - For: what's approved is real code, nothing gets lost in translation, and
    it's fast.
  - Against: it changes a written rule. The owner must agree.
- **C. Redesign screen by screen straight in the apps.**
  - Rejected: no shared system, so the three apps drift apart.

## 9. Who does what **[owner]**

| Role | Who |
|---|---|
| Design direction and plan | the lead designer (Opus, this conversation) |
| Review of design and plan, gap-finding | **Fable** (`claude-fable-5-2`) |
| Build sessions, one PR each | **Opus 5.5** (`claude-opus-5-5`), may use sub-agents |
| Ship (gate, commit, PR to develop) | `shipper` (Haiku), unchanged |

Record in `docs/decisions/deploy.md` that Fable reviews plans.

## 10. Order of work (proposed, after Fable)

Foundations are split so no PR is huge. Each item below is one PR and a
roadmap entry in `docs/plans/verticals-roadmap.md` before it is built.

**Foundations**
1. Customer route splitting and the performance baseline (measured
   first-route JS and LCP).
2. Launch switch: `launch.services`, cached read, `GET /launch`, scoped
   404s on public browse and create, and the Ops toggle (owner, audited).
   This also sets garage, parts and towing to Coming soon.
3. Notify me: table, consent, Ops count, and the launch-day send through
   Comms.
4. Share previews: the API-filled `index.html` for listing URLs, and build-
   time head tags for marketing pages.
5. `packages/ui` v2 components and the preview with 6 to 8 key screen
   mock-ups, for owner approval (approach B).
6. App shells: customer header and service tabs, merchant tabs and rail,
   Ops grouped menu with Ctrl-K (search endpoint) and the side panel.

**Then, one PR per step**
- **Customer:** home and search, hire detail and booking, drivers, buy and
  sell, the account area, then garage, parts and towing (local and dev).
- **Merchant:** Today, then each tab.
- **Ops:** Inbox (counts endpoint), then the groups.

## 10a. Carry into the plan (Fable round 3, not blocking)

- **Sitemap:** `apps/api/src/routes/sitemap.ts` lists `/towing`,
  `/garage` and `/parts` statically. PR 2 drops each one while its switch
  is off.
- **Vercel:** `apps/customer/vercel.json` rewrites everything to
  `/index.html`, so share previews won't work on `app-cral.vercel.app`.
  Retire Vercel first (already planned), or accept no previews there.
- **API-filled HTML:**
  - The API needs the built `index.html`, with current hashed asset names,
    on every deploy.
  - Listing text is escaped.
  - A missing or hidden listing returns the plain shell, not an error page.
- **Mixed merchant tabs:** the order is fixed by the offerings chosen at
  sign-up, and changes only when an offering is added, not as counts move.

## 11. Owner decisions (2026-12-06)

1. **Approach B approved.** The component preview the owner approves on
   screen is the source of truth, not canvases (`design.md`).
2. **English only**, short and vague copy, no T&C detail on screen
   (section 7).
3. **Performance:** under 150 KB first-route JS; LCP under 2.5 s on slow
   4G and under 4 s on 3G.
4. **Ship the launch switch (Foundations PR 2) to production early.**

Status: **approved 2026-12-06.**
