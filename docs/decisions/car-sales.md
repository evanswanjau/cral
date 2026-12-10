# Car sales (Phase 6)

Read before touching sale listings, the merchant "Cars for sale" section,
the Ops sale review (CS2), the buy pages and enquiries (CS3) or boosts
(CS4). Queue: [`docs/plans/verticals-roadmap.md`](../plans/verticals-roadmap.md)
Phase 6 and "Car sales - updates". Background and options:
[`docs/plans/car-sales.md`](../plans/car-sales.md). Contract:
`openapi/merchant-sales.yaml`.

## Owner decisions (2026-11-19)

- **Classifieds, no escrow.** Listings and enquiries; buyer and seller pay
  each other directly. CRAL holds no money. (The "no commission" part is
  replaced by the buyer-side design's success fee, CS3e, approved
  2026-11-26 in `docs/plans/buy-and-sell-cars.md`.)
- **Merchants only** in v1, behind the account gate.
- **Free to list at launch.** The fee exists only as
  `platform_settings.sales.listing_fee` (cents), seeded `0` = off. CS4
  built the gate that charges it once it's set (below); it stays 0.

## CRAL doesn't come between buyer and seller (owner, 2026-12-10)

"We as CRAL don't come between the buyer and seller of the car, all we do
is approve the seller, meaning we review the owner and the car, same as how
we do it with car hire." Viewing requests, sale records and disputes, and
the success fee with its overdue lock are being removed. Ops review, the
listing fee, boosts and listing reports stay. No table, column or row is
dropped: old data stays, unused. Sections below marked **Removed** are
history until their code is gone.

### Contacting the seller

- `POST /sale-listings/{id}/contact` (`modules/sale-listings/contact.ts`)
  returns the seller's first name or trading name and their phone. Signed
  in with a verified phone (`phone_required` /
  `phone_verification_required`); a public, non-sample listing that isn't
  the buyer's own. **The only public-side place a seller's phone leaves the
  API.** 20 an hour and 60 a day per buyer; every one writes
  `sale_listing.contact_shown` to `audit_log`; never cached. The number is
  null until the seller has verified it.
- `/buy/:id` shows "Contact the seller" (`components/buy/ContactSeller.tsx`):
  one tap when signed in and verified, sign-in or the phone check first
  otherwise. `/viewings` redirects to `/buy`.
- The listing form tells the seller their number is shown.
- The hourly sweep no longer asks who bought a car or reminds about a sale
  fee.

## Listings (CS1, built 2026-11-19)

Migration `20261124090000_sale_listings`; module
`apps/api/src/modules/sale-listings`; merchant screens `/sales`,
`/sales/new`, `/sales/:listingId`.

- **Own table, not `vehicles`.** `sale_listings` (`sal_`) carries its own
  make/model/year/plate. No fleet link in CS1 ("Sell this car" from a hire
  vehicle is later, if asked).
- **Ref** `S-YYMMDD-NNN` from `sale_ref_daily_counters` (`nextSaleRef`,
  same shape as `CB-` and `H-`), given at create.
- **Asking price** is bigint cents via `addMoneyColumn(..., { big: true })`:
  integer cents stop at KES 21.4M. Read back with `Number()`. The API takes
  and returns the usual `{ amount, currency: "KES" }`.
- **Files** (`sale_listing_files`, `slf_`): photos (4 to 12, images) and one
  logbook (image or PDF, replaced on re-upload), kept out of `documents`
  like outlet photos. Through `createUpload()`, type checked on the bytes.
  Buyers never see the logbook.
- **One open listing per plate**: partial unique index on the normalised
  registration while not `sold`/`withdrawn`; 409
  `registration_already_listed`. A clash with another merchant's hire
  fleet is not checked: the CS2 reviewer checks the logbook.
- **Statuses** `draft / pending / review / action / rejected / live /
  paused / sold / withdrawn`. Merchant moves: submit
  (`draft|action|rejected -> pending`, or `review` when a reviewer already
  holds it), `live <-> paused`, `live|paused -> sold`, any open status but
  `draft -> withdrawn`; drafts are deleted instead. `sold` and `withdrawn`
  are final. Ops moves (`pending -> review -> live|action|rejected`) are
  CS2's; `review_assignee`, `reviewer_note`, `decided_at` and `live_at`
  are its columns.
- **Locks**: everything editable on `draft/action/rejected`. On
  `live/paused` only price, negotiable, viewing area and description
  (`REVIEWED_FIELDS` are what Ops checked); 409 `sale_listing_locked`.
  Nothing changes while Ops has it or once final.
- Every change is a conditional update on the status read, with
  `audit_log` (`entity_type = 'sale_listing'`) in the same transaction.
- **No notification on submit** in CS1. CS2 added the `sale_listing`
  notification subject for the Ops decision (merchant CTA `/sales/:id`).

## Ops review and reports (CS2, built 2026-11-19)

Migration `20261125090000_sale_review`; module
`apps/api/src/modules/admin-sale-listings`; contracts
`openapi/admin-sales.yaml` (Ops) and `openapi/customer-sales.yaml` (the
buyer's report). Console `/sales`, `/sales/:listingId`, `/sales/reports`.

- **Queue `sales`**, `admin_reviewer` (super bypasses), same shape as the
  outlet review on `lib/review-checklist.ts`. Items in
  `platform_settings.sale_review.checklist`, answers in
  `sale_listing_review_checks`: logbook owner is the account holder,
  make/model/plate match the logbook, a lender on the logbook is disclosed
  (`encumbered`), photos show this car's plate (all block), photos clear
  (flag). **A human compares by eye**; the case shows the account holder
  and type next to the logbook. No OCR, no automatic check, and nothing
  shown to buyers as "verified" because of it.
- **Every resubmission re-opens every answer** (the merge context uses
  `submitted_at` plus the newest file of each kind), so a fixed plate or
  new logbook is always checked again.
- **Gates**: every item answered before any decision; approve needs no
  flags, the merchant's account approved, 4+ photos and a logbook; changes
  and reject need a note the merchant reads. Only `pending/review` decide;
  a moved case is 409 `sale_listing_not_in_review`. Approve sets `live`
  and `live_at`. Since Phase 7 O2d the console asks first (a confirm
  sheet with the car, its ref and asking price); the call is unchanged. Conditional update + `audit_log` + `notify()` in one
  transaction.
- **Reports** (`sale_listing_reports`, `slr_`): signed-in user, `live`
  listings only, reason (`scam / not_this_car / wrong_details /
  already_sold / offensive / other`) + optional text, 5 an hour
  (`sale_report` bucket), one open report per user per listing (409
  `already_reported`). Sign-in is required so the limit and the
  one-open rule hold per person.
- **Ops actions on a report**: dismiss (listing untouched); **pause =
  status `action`** with the note, so the merchant can't switch it back on
  and must fix and resubmit through review (CS1's `paused` stays the
  merchant's own switch); **take down = `withdrawn`**, final. Pause and take
  down need a note, apply only to `live/paused`, close every open report on
  the listing as `actioned`, and notify the merchant. The merchant never
  sees who reported; the reporter's name is Ops-only. The merchant's
  listing page shows the note on `withdrawn` too.
- **The buyer's "Report this listing" button ships with CS3's buy pages.**
- **Inbox** (O2e, 2026-12-10): open reports are the `sale_reports` Inbox
  queue (each report counts; oldest by `created_at`), opening
  `/sales/reports`.

## Who sells (onboarding)

- "Cars for sale" is a step-1 option in "What do you offer?" (`selling`).
  There is still **no `offers` column**: like `garage_only`,
  `merchants.sells_only` is set only when selling is picked with nothing
  that needs a vehicle, so submit needs no vehicle. Step 3 is then
  "Cars for sale" (`steps/Selling.tsx`) and submitting lands on
  `/sales/new`. Picked with garage or parts, both flags are set and the
  premises path wins.
- The portal's "Cars for sale" nav item shows when the merchant has a
  sale listing, `sells_only`, or picked selling on this device
  (`offersSelling`).
- The public merchant landing still lists "Car sellers" as coming; their
  join page is for CS3.

## Seed data (CS3a, built 2026-12-03)

`npm run seed:sales -w apps/api [-- --dry-run | --clear | --server]`,
`apps/api/src/scripts/seed-sales.ts` with its data in `seed-sales-data.ts`.

- **What it makes:** 10 approved `sells_only` sellers (5 dealers, 5
  private), `sales.<key>@cral-seed.test`, no phone; 100 `live` listings
  across 10 counties plus 10 others (3 draft, 3 `pending`, 2 `action` with
  an Ops note, 2 `sold`). No `review` listing: that state needs a real
  admin as assignee. Plates `KZX 001S`-`KZX 110S`; refs from
  `nextSaleRef`, so they carry the day the seed ran. Prices about KES
  500,000 to 8.9M; only 2019 or newer can be foreign used (the 8-year
  import rule); 6 live listings are `encumbered`.
- **Built from a fixed-seed generator**, so every run makes the same cars;
  a re-run updates them in place (and resets any state change made by
  hand on a seeded listing).
- **Photos:** 4 per listing from the hire seed's free-licence pool
  (`seed-assets/vehicles/`, Wikimedia Commons, plates blurred, credits in
  its `CREDITS.md`): the model's folder plus its older flat photo. The
  pool holds 4-7 photos per model, so listings of the same model **share
  photos**, each starting from a different one, and the same photos also
  appear on `seed:hire` listings. A photo of its own per listing (as
  `seed:hire` has since PR #132) needs about 400 more photos and is not
  done. Each listing has a placeholder logbook PDF reading "not a real
  document"; one draft has 2 photos and no logbook, as a half-done draft.
- **Safety:** refuses `NODE_ENV=production`, any database but
  `cral_dev`/`cral_test`, `/srv/cral/`, a non-local host without
  `--server` (which also needs `SEED_HIRE_PASSWORD`), and any `SMS_ADAPTER`
  but `console`. `--clear` removes only its sellers and `KZX` listings
  (files from storage after the commit) and refuses while a seller holds
  anything else or a seeded listing has a buyer report. `seed:hire
  --clear` now refuses while seed merchants hold sale listings, since the
  sellers share its email domain.
- **Viewing requests (CS3c):** 15 from 5 seed buyers
  (`sales.buyer1-5@cral-seed.test`, role customer, no phone) on the first
  8 live listings by plate: 6 waiting (2 over a day), 4 confirmed, 2
  declined, 1 cancelled by the buyer, 1 lapsed, 1 done. Each run deletes
  the seed buyers' requests and writes them again dated from now.
  `--clear` removes the buyers too, and refuses while one has asked to
  view a non-seed car.
- **Not seeded:** Ops review-check answers on the live listings.

## Buy pages (CS3b, built 2026-12-03)

Public reads in `apps/api/src/modules/sale-listings/public.ts`, contract
`openapi/customer-sales.yaml`; customer pages `pages/buy/BuySearch.tsx`
(`/buy`) and `pages/buy/BuyCar.tsx` (`/buy/:id`), pieces in
`components/buy/`.

- **One public gate**, `basePublicSaleQuery`: `live` and the merchant
  approved, like `baseCatalogQuery`. The list, the detail, the photo
  route, the facets and the sitemap all read it. A paused, sold or
  pending listing is a 404.
- **Allowlisted columns.** Never the registration plate (the buyer gets it
  from the seller at the viewing and runs the NTSA search then), the
  logbook, the seller's surname, phone or email, the reviewer's note or
  reports. The seller is a first name ("private seller") or a company's
  trading name ("dealer"). `is_sample` carries the sample tag; a sample
  car's page says it can't be bought.
- `GET /sale-listings` filters make, county (case-insensitive), body,
  gearbox, `price_min`/`price_max` (cents), `year_min`; sorts `newest`
  (`live_at`), `price_asc`, `price_desc`; cursor paged, 20 default.
  `GET /sale-listings/facets` gives the total, the lowest asking price
  and counts by make and county. Photos at
  `/sale-listings/:id/photos/:fileId`, kind `photo` only, publicly cached
  an hour. The hire catalog's per-IP `catalog` rate bucket.
- **Price bands** for the filter are fixed in the client
  (`lib/sales-api.ts#PRICE_BANDS`): under 1M, 1-2M, 2-4M, 4-7M, over 7M.
  They are not CS3e's fee bands.
- **Copy:** the car page says "CRAL checked this listing against the
  logbook before it went live." and nothing stronger; "Before you buy"
  (NTSA search, bring a mechanic, never pay to hold a car, transfer on
  the NTSA portal). No "no commission" line anywhere (the success fee is
  CS3e's). The viewing panel is CS3c's "Ask to view this car" (below).
- "Report this listing" is on the car page; signed out it links to
  sign-in and back.
- The sitemap lists `/buy` and every public `/buy/:id`.

## Viewings (CS3c, built 2026-12-03)

Table `sale_viewings` (`svw_`), module
`apps/api/src/modules/sale-viewings/`, sweep
`jobs/sale-viewing-sweep.ts` (hourly). Contracts: buyer in
`customer-sales.yaml`, seller in `merchant-sales.yaml`, Ops in
`admin-sales.yaml`. Screens: customer `components/buy/BuySteps.tsx` (C5; was `AskToView.tsx`) on
`/buy/:id` and `pages/buy/MyViewings.tsx` (`/viewings`, account menu "My
viewings"); merchant `components/sale/SaleViewings.tsx` on `/sales/:id`;
admin `pages/sales/Viewings.tsx` (`/sales/viewings`).

- **Asking:** signed in with a verified phone (`phone_required` /
  `phone_verification_required` run the SMS step in place, as a driver
  request does). A day from today to 30 days ahead (the form offers 14),
  morning / afternoon / evening, an optional note. Live, non-sample,
  not the buyer's own listing. Rate bucket `sale_viewing`, 5 an hour.
- **One open request per buyer per car** (`requested` or `confirmed`),
  a partial unique index; a second is 409 `viewing_already_requested`.
  Several buyers can ask for the same car. Nothing is reserved or paid.
- **States:** `requested -> confirmed | declined | cancelled | lapsed`,
  `confirmed -> cancelled | done`. The seller confirms with a date-time
  and a place (any time up to 30 days ahead) or declines with a reason
  the buyer reads. The buyer can cancel either open state; the seller can
  cancel a confirmed one. `lapsed` after 7 days unanswered, `done` once
  the confirmed day has passed (Nairobi), both by the sweep.
- **Phones only once confirmed, both ways.** Before that the seller sees
  the buyer's first name and the buyer sees the seller's first name (or a
  dealer's trading name); after it, "Jane W." / the buyer's full name and
  each other's phone. A cancelled or closed request shows no phone
  again. Ops sees full names and never a phone.
- **A listing coming down closes its open requests** as `cancelled` by
  `system`: marked sold (`listing_sold`), withdrawn (`listing_withdrawn`), or paused or taken
  down by Ops from a report (`listing_taken_down`). Each buyer is told.
- **Notifications:** the seller's (new request, buyer cancelled) are
  category `booking`, subject `sale_listing`, so they follow the
  merchant's "New booking request" preferences. The buyer's are subject
  `sale_viewing` (CTA "Open my viewings", `/viewings`) and go by email
  only, except a confirmation, which also goes by SMS
  (`enqueueRenterNotificationDelivery(ids, { emailOnly })`).
- **Ops reads, never acts:** `GET /admin/sale-viewings` (sales queue
  role) with counts (waiting, waiting over 24h, confirmed) and a
  `waiting_over_hours` filter. The merchant's "Cars for sale" nav count
  and list rows add the requests waiting for them.
- Every change writes `audit_log` (`sale_viewing.*`) in its transaction.

## Sales: who bought it (CS3d, built 2026-12-03)

Table `sale_records` (`sar_`) and the answer columns on `sale_viewings`
(`asked_at`, `buyer_answer`, `seller_answer`, `buyer_reasked_at`).
Module `apps/api/src/modules/sale-records/`; the hourly viewing sweep
also runs `askAfterViewings`. Contracts in the three `*-sales.yaml`.
Screens: the question on `/viewings` (customer), the question, the sale
card and "Who bought it?" in Mark sold on `/sales/:id` (merchant), and
Ops `/sales/disputes` ("Sales and disputes").

**Ops screens removed** (owner, 2026-12-10): `/sales/disputes`,
`/sales/viewings` and the `sale_disputes` Inbox queue are gone; both old
addresses land on `/sales`. A listing a dispute left `held` reads "On
hold" in Ops. The merchant's viewing list, the "Who bought it?" picker
and the recorded-sale note are gone too; Mark sold only asks to confirm.

- **Asked once, the day after.** When a confirmed viewing turns `done`
  CRAL asks the buyer "Did you buy it?" (bought / still deciding / no)
  and the seller "Did you sell it to them?" (sold / still available).
  Not asked when the listing is already sold or off CRAL. A buyer who
  says "still deciding" is asked once more after 7 days, then left.
- **Either yes records the sale** (`recorded`, listing `sold`, its open
  requests close). The buyer's yes counts on a `withdrawn` listing too,
  so withdrawing doesn't dodge CS3e's fee. "Mark sold" now asks who
  bought it: a buyer with a confirmed or passed viewing (that viewing
  becomes `done`, so they can still answer) or "someone else" (no buyer
  on the record). One record per listing that isn't dismissed; a second
  is 409 `sale_already_recorded`.
- **A disagreement holds the listing.** Buyer yes and seller "still
  available" (either order), the named buyer saying "no", or a second
  buyer saying yes against someone else's sale: the record is
  `disputed` (`disputed_by`), the listing `held` (new status, hidden from
  buyers, no seller moves), both told CRAL will call. A seller who said
  "available" and then "sold to them" settles it themselves.
- **Ops decides** (`POST /admin/sale-records/:id/decide`, sales queue,
  note required, both sides read it): `record` (listing sold) or
  `dismiss` (listing back to `listing_status_before`). Ops sees both
  phones **only on a disputed record**, because Ops calls both; recorded
  and dismissed rows show names only (the CS3c "Ops never sees a phone"
  rule stays for viewings).
- Ops' decide requires an `Idempotency-Key` (2026-12-10): `record` raises the sale fee and `dismiss` voids an open one; a replay returns the first response.
- The record freezes the asking price (`asking_price_*`) for CS3e's
  fee band. CS3e invoices `recorded` rows; nothing here moves money.
- Not seeded: `seed:sales` writes no sale records.

## Success fee (CS3e, built 2026-12-06): Removed

**Off every screen** (owner, 2026-12-10): no fee line on the listing form,
no overdue line, no fee bands in Ops Settings -> Invoicing. Invoices
already raised stay in the merchant's Fees and Ops' Sales money, payable
and waivable, until the owner decides what happens to them.

Migration `20261212090000_sale_fee_invoices`; module
`apps/api/src/modules/sale-fees/`; contracts `merchant-sales.yaml`
("Fees") and `admin-sales.yaml` ("Sales money", fee bands). Screens:
merchant `/sales/fees` and the fee line under the asking price; Ops
`/sales/money` and Settings -> Invoicing. Replaces "no commission on a
sale".

- **A fixed shilling fee by asking-price band**, never a percentage.
  Bands live in `platform_settings` `sales.fee_bands` (cents, ascending,
  last band open-ended, whole shillings). They ship as **placeholders
  with `agreed: false`**: while not agreed no invoice is raised and no
  fee is shown anywhere. Only `admin_super` changes them (audited
  `settings.sale_fee_bands_updated`); the owner sets the real figures.
- **The seller pays, never the buyer.** A sale turning `recorded` (either
  yes, Mark sold, the seller agreeing, or Ops recording a dispute)
  raises one `invoices` row (`inv_`, kind `sale_fee`) at the band's fee
  for the frozen asking price. The amount is frozen on the invoice; a
  later band change never rewrites it. One live invoice per sale record
  (partial unique index over non-void rows).
- **A sale that stops being a sale voids it**: disputed or dismissed
  turns an `open` invoice `void` (audited). A paid one stays paid; Ops
  sorts any refund by hand.
- **Due in 7 days, paid by M-Pesa** from `/sales/fees`:
  `POST /merchant/sale-fees/:id/pay` (Idempotency-Key) through the shared
  `startStkPush`/`applySettlement` (`payment_requests.invoice_id`, the
  one-subject CHECK widened). A live prompt is reused, not re-sent.
- **Reminders** on day 3 and on the due day, from the hourly sale-viewing
  sweep (`remindInvoices`), each once.
- **The unpaid lock.** An open invoice past due: the seller can't create
  or submit a sale listing (409 `sale_fee_overdue`) and all their sale
  listings drop out of the public buy pages. Hire, parts and garage are
  untouched. Paying (or a waive) lifts it at once.
- **Ops**: `/admin/sale-invoices` (sales queue) lists open, overdue, paid
  and waived with totals; `admin_super` waives with a reason
  (`invoice.waived`, the merchant is told the reason). The list and its
  totals hold every `kind` (sale fee, listing fee, boost); Open counts
  not-yet-due sale fees and every unpaid listing fee and boost. Since
  Phase 7 O2d2 `/sales/money` names each row's kind and says so (words
  only; whether Open should mix the kinds is an owner item).
- CS4's listing fees and boosts reuse `invoices` with their own `kind`.

## Merchant screens on v2 (Phase 7 M5a, 2026-12-07)

The list, listing page frame and sheets, add frame and Fees moved to
`@cral/ui/v2` (`docs/decisions/merchant-portal.md` "Cars for sale on
v2"). No rule changed. The listing fee is read from the API everywhere
("free" only at 0); the overdue lock is shown to the seller; fee payment
keeps its flow (`pollOutcome` is the old poll, extracted and tested).
M5b moved the listing page's photos, logbook, boost and viewings; the
boost and viewing copy now matches this file (a boost *can* show in the
strip; a `done` viewing is not claimed as having happened).

## Listing fees and boosts (CS4, built 2026-12-06)

Migration `20261213090000_sale_boosts`; `apps/api/src/modules/sale-fees/boosts.ts`;
contracts `merchant-sales.yaml` (boost, `boosted_until`, `boost_packages`,
`listing_fee`), `customer-sales.yaml` (`boosted`, the `boosted` strip),
`admin-sales.yaml` (boost packages, listing fee). Screens: "Boost this
car" on the merchant listing page, the boosted pill and strip on `/buy`,
two more cards in Ops Settings -> Invoicing.

- **Both are invoices** (`kind` `boost` / `listing_fee`), paid through
  the same `POST /merchant/sale-fees/:id/pay` path and `applySettlement`.
  Only the sale fee goes overdue, reminds or locks; an unpaid boost or
  listing fee just lapses (`void`, reason `not_paid`) after 24 hours from
  the hourly sale-viewing sweep (`lapseUnpaidPurchases`). Money that still
  lands for a lapsed one buys it.
- **Boost**: a live car, a package from `sales.boost_packages` (days and
  price, whole shillings), shipped as **placeholders with `agreed:
  false`** so nothing is offered until the owner sets them (`admin_super`,
  audited `settings.sale_boost_packages_updated`). One open boost purchase
  per car; a different choice replaces it. The `sale_boosts` row (`sbo_`)
  is created **only by a settled payment**, so the boosted pill always has
  a real payment behind it. A second boost starts when the current one
  ends.
- **Where a boost shows**: `boosted: true` on the car's public summary and
  page (the skewed magenta "Boosted" pill: angled = paid), and the first
  page of `/sale-listings` returns `boosted`, up to 4 boosted cars
  matching the same filters in random order, shown above the results as
  "Boosted · paid placement". The cursor order of `data` is unchanged, so
  paging stays stable.
- **Listing fee**: when `sales.listing_fee` > 0, submitting raises one
  `listing_fee` invoice and refuses with 409 `listing_fee_due` until it is
  paid or waived; once per listing (a resubmission after changes doesn't
  charge again). Set by `admin_super` (audited). It stays 0 until the
  owner decides otherwise.

## Buy pages on v2 (Phase 7 C5, built 2026-12-07)

Plan: `docs/superpowers/plans/2026-12-07-c5-buy-sell.md` (with Fable's
plan review). Client only: no API, contract, fee or boost change.

- **`/buy`** is on `@cral/ui/v2`: county chips (busiest first; the
  facets endpoint orders by name) with "All counties", the make, price,
  year, gearbox, body and Sort pills kept, removable tags, v2 one-photo
  `ListingCard`s (no unit after the price). URL keys and query are
  CS3b's. The boosted strip ("Boosted · paid placement") shows only cars
  with `boosted` and not `is_sample`; only those are skewed.
- **`/buy/:id`** is on C2's detail frame: hero photos, the sale ref as a
  `Plate` with a visible "CRAL ref" caption (so it never reads as the
  registration), price, "The car" as plain rows (never "Listing reviewed
  by CRAL"), "Declared by the seller", `CHECKED_LINE` verbatim, report,
  "Before you buy", "Sell your car". No boost mark on the car's page:
  paid placement is a list thing.
- **Buying steps** (the preview's "Look it over, Ask, Book a viewing"),
  ending at a viewing request, never a checkout. They post the existing
  CS3c `POST /sale-listings/{id}/viewings`: the picked questions and the
  buyer's note go in `message` joined with "; " (the note's limit leaves
  room, so nothing is cut at 500); the day is a list of the next 14
  Nairobi days (the server takes up to 30), default tomorrow. The choices
  ride a per-car session draft (`cral.buy-steps.<id>`) through sign-in
  and the phone check; it is cleared once sent or on
  `viewing_already_requested`.
- **A sample car**: tagged, no steps, no share, no check line, no
  "Report"; its SEO description drops the logbook clause and its JSON-LD
  has no `offers`.
- **Selling** stays a link into the merchant portal (`sellYourCarHref`);
  there is no selling flow in the customer app.
- Open: `index.css` still holds the old `.cral-buy-*` rules (owned by the
  perf work; unused now); the gallery's thumbnail row is gone (the hero
  strip swipes); `/viewings` is restyled in C6.

## Rules that carry on

- No commission percentage on any merchant surface. The sale fee is a
  shilling amount everywhere.
- No trust signal without data: no "inspected" or "verified" badge on a
  listing unless a real check backs it (CS2's review decision, a real
  inspection report later).
- Listing copy warns: never pay or take a deposit to hold a car.
