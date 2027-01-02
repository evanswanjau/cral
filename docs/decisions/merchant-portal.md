# Merchant portal

`apps/merchant`. Read before touching onboarding, vehicles, settings, the
dashboard or notifications. Bookings and payouts are in
`bookings-payouts.md`, drivers in `drivers.md`, trucks in `trucks.md`.

## Rules that cover the whole portal

- **The commission percentage is never shown to a merchant** (owner's
  global rule, 2026-09-23): not in the portal, emails, SMS or receipt
  PDFs. Only admins see the rate; a merchant reads it in the merchant
  terms. Don't render `COMMISSION_PERCENT`/`COMMISSION_RATE` or a
  hardcoded "10%". KES commission *amounts* on booking and payout records
  stay. Estimators show take-home "after CRAL's service fee".
- **The hirer's deposit is never shown to a merchant, anywhere** - not on
  vehicles, bookings, reports or payouts, and not on the wire
  (`deposit`/`deposit_release_at` are out of the merchant serializers and
  contract). A merchant who senses a pot of the hirer's money is nudged to
  over-claim. The deposit, its hold clocks, the claim cap and the dispute
  escalation all still run server-side (`bookings-payouts.md`).
- **Verification chips reflect real state.** The `✓ VERIFIED` account
  chip, the profile-menu company chip and the dashboard's MERCHANT STATUS
  card read `merchants.approved_at`, which Ops sets when it approves the
  account (`admin-ops.md`); until then they read PENDING REVIEW / "in
  review". Never a decorative tick.
- **Documents read PENDING REVIEW** (`DOC_STATE.pending.label`) until Ops
  accepts (`ok`, shown "ACCEPTED") or rejects them.
- Support: `apps/merchant/src/lib/support.ts` (`SUPPORT_EMAIL`
  `support@cral.co.ke`, phone `+254 735 656 066`). Use `whatsappLink()`;
  don't hand-write `wa.me` URLs.
- Mobile: grids shrink via `min(100%, …)`; table rows use `m-*` classes
  in `apps/merchant/src/responsive.css`, which also places the
  bottom tabs.
- The signed-out landing page and the auth brand panel use photos and
  Phosphor icons.
- **WhatsApp is omitted everywhere** (alerts column, settings toggle): no
  Business API number, no adapter. A toggle that silently sends nothing is
  worse than an absent one.

## Onboarding

- **Vehicle form by type** (PR H1, owner's decision 4, 2026-11-26): seats
  for a sedan, SUV or van (default 5); a required machine type for
  machinery (`categories.ts#MACHINE_TYPES`, CHECK in migration
  `20261126090000`, mirrored in both `lib/vehicle-categories.ts`); a
  machine with no plate lists by serial number (`registration_kind:
  serial`, held in `registration`, machinery only). Submit refuses a
  machine without a type (422 `machine_type_required`), in onboarding and
  in the portal. Hourly hire stays off.

- **Step 1 is "What do you offer?"** (UI5, 2026-11-18; replaced the
  Welcome step): multi-select Cars and vans, Trucks, Machinery, Driving,
  and (Phase 4 GS1) Garage services; parts and car sales listed as coming,
  not selectable. Garage services alone sets `garage_only` the same way
  Driving alone sets `drivers_only`; premises and the "Premises" nav
  item are in [`garage.md`](./garage.md). The choice
  is **derived, never stored** (no `offers` column): from the draft's
  vehicle categories and `drivers_only`, plus this device's pick in
  localStorage (`lib/onboarding-offer.ts`), and `?offer=` on a first visit.
  Driving alone (no vehicle yet) sets `drivers_only: true` through the
  existing PATCH; step 3 becomes a short "Drivers" step, Documents asks
  for owner papers only, and submitting lands on `/drivers/new`. A new
  vehicle form opens on the picked category (cars first, then truck, then
  machinery). Step 3's label is "Trucks" / "Machinery" when every vehicle
  (or, before any, the pick) is that kind. A category with a vehicle
  already added can't be unticked. The old "I only drive" toggle on the
  Vehicles step is gone.
- **Your details** mirrors what Settings later shows. Individual: name,
  national ID, KRA PIN, email, phone + SMS verify. Company: company name,
  cert of incorporation no. (`company_cert_no`), company KRA, company
  email, physical location (`company_email` + `company_address`, required
  at submission), plus a contact person and phone. The step won't advance
  until the phone is verified.
- **Account documents come in three groups**: company documents (company
  only: `certificate_of_incorporation`, `company_kra_pin`, `cr12`), your
  documents (everyone: `national_id`, `kra_pin`), and per-vehicle car
  documents (logbook, insurance, tracker). `requiredOwnerDocs`
  in `assertCompleteForSubmission` adds the three company kinds for a
  company. The Review step lists them in that order.
- **Insurance is either type** (owner's call, 2026-12-10): comprehensive
  or third party, still required, still with an expiry date. The merchant
  uploads "Insurance" and is not asked which. The stored kind stays
  `comprehensive_insurance` (a key in the database, the contracts and
  three apps); nothing a person reads says comprehensive-only, least of
  all the customer's "Checked by CRAL" row.
- **Expiry dates can't be backdated**: `Documents.tsx` blocks a typed-in
  past date (the input `min` only stops the picker) and the server
  re-checks via `lib/dates.ts#assertNotPast` (422 `expiry_in_past`).
- **A company is paid by bank**; picking company flips `payout_method`
  to `bank` (`pickOwnerType`).
- `merchants.drivers_only` lets someone with no car finish onboarding
  (`drivers.md`).
- Merchant-terms intro copy is 13px body text, not the 15px `stepLede`.
- Photos that already uploaded are kept when a step is revisited.
- **Submit needs a verified email** (PR H6, 2026-11-26). Submit is 422
  `email_not_verified` (field `email`) until `users.email_verified`; the
  Review step then shows a "Verify your email" card that reuses the
  sign-up code pair (`/auth/otp/request` + `/auth/otp/verify`, purpose
  `signup`). Checked before every other submission rule.
- **At least 3 photos, up to 8** per vehicle (F28, PR H6). Submit refuses
  a vehicle with fewer than 3; a 9th upload is 422 `too_many_photos`.
  The photo slots and captions read for the type (car, truck, machine).
- **The vehicle form reads for its type** (PR H6): "Add a truck" / "Add a
  machine"; a machine has an "Operator" (with my operator / hirer brings
  their own), no transmission field, and asks for its serial number's
  papers when it has no plate. Seats are asked only for a sedan, SUV or
  van, and no screen shows seats for a truck or machine.

## Portal by offering

- **The portal looks like the admin Portal (owner's call, 2026-12-24).** The
  owner asked for the admin's layout with a different menu colour: admin is
  black, merchant takes the navy the admin menu had (`#0F1420`, borders
  `#1F2637`, text `#A9B2C3`). No canvas exists for it: built from
  `apps/admin` and `tokens.ts`.
  - **Frame:** `portal/SideNav.tsx` (248px, 64px folded, remembered in
    `cral.merchant.menu-collapsed`), `portal/AppHeader.tsx` (Help, bell,
    account), `.mp-*` in `index.css`. The menu's rows come from
    `tab-bar.ts#sideRows`, the same tabs and More items the phone draws,
    so the two can't disagree. The "More" label is `#8C97A8`, not the
    admin's old `#5F6B80`, which was under 4.5:1.
  - **Phone (under 900px, was 761px): bottom tabs, no drawer.** Tabs are in
    thumb reach; the bell opens the Notifications page there and a list of
    the latest ten on a wide screen.
  - **Copied, not shared.** `components/ui/*`, `lib/utils.ts` and
    `today/Charts.tsx` are copies of the admin's, since the apps stay
    separate. The copy is smaller than moving Radix into `packages/ui`,
    which the customer app also loads.
- **App shell (Phase 7 R6, 2026-12-06, redesign spec 5.2):** bottom tabs
  on a phone, the side menu above on a wider screen (it replaced the slim
  v2 `Rail` on 2026-12-24), both from
  `components/portal/tab-bar.ts#merchantTabs` and drawn by `AppNav` with
  the v2 `BottomTabs`. Follows the R5 preview, which the owner
  had not approved when R6 was built.
  - **Shape:** Today, the first two screens of the merchant's offerings,
    Payouts (Fees, `/sales/fees`, when selling is the only offering), More.
    Fleet: Bookings, Vehicles (or Trucks / Machinery). Driver only: Jobs
    (`/bookings`), Profile (`/drivers`). Garage: Quotes, Jobs. Parts:
    Orders, Products. Selling: For sale.
  - **Order is sign-up order, not counts** (call, 2026-12-06): offerings
    sort fleet, drivers, garage, parts, selling (`OFFER_ORDER` with
    cars/trucks/machinery folded into fleet), so tabs never move as
    numbers change; they change only when an offering that sorts earlier
    is added. Spec 5.2 said a mixed merchant's top two "come from their
    counts"; the roadmap's "stable, changing only when an offering is
    added" won, since a count-driven bar would reorder itself.
  - **Until the offering queries land** the bar shows only Today and More
    (`LOADING_TABS`), so a seller with a vehicle never flashes the fleet
    tabs first.
  - **Badges are waiting counts only:** booking requests waiting for an
    answer, drivers or listings sent back, quotes to send, jobs to start,
    orders to send. Never the vehicle total or all bookings. More carries
    the sum of what waits inside it (unread notifications included).
  - **More** is a v2 `Sheet` with every other `navSections` item, Help
    (`whatsappLink()`) and "Switch to buying". "Switch to buying" also
    stays in the profile menu.
  - A seller reads Today, For sale, Fees, More.
  - **PWA:** `public/manifest.webmanifest` (standalone, icons 192 and 512)
    and `theme-color` `#0F23A8`. **No service worker**: offline is the
    app's own "you're offline" state (spec 5.2).

- **The nav comes from `components/portal/nav-sections.ts`** (UI6,
  2026-11-18), a pure function of data the shell already loads (vehicle
  list, driver list, the onboarding draft's `drivers_only`), via
  `lib/use-offering.ts`. Vehicles is hidden only when the merchant is
  driver-only with no vehicles; it reads "Trucks" / "Machinery" when every
  vehicle is that kind (and the first page holds them all), else
  "Vehicles". Drivers comes second for a driver-only merchant. Dashboard
  buttons, greeting, fleet card, Bookings and Payouts copy follow the same
  rule. Fleet rows show the rate in the listing's own unit (day, trip,
  hour, km, tonne), never a day rate for a non-day listing.

## Vehicles

- **Five categories, stored as slugs**: `sedan` ("Sedan / small cars"),
  `suv` ("SUV / 4x4 / Pickup"), `van` ("Van / Minibus"), `truck` ("Truck &
  trailers"), `machinery` ("Construction & machinery"). Source of truth
  `apps/api/src/modules/vehicles/categories.ts`, mirrored in
  `apps/merchant/src/lib/vehicle-categories.ts` (and the customer copy) -
  keep them in step.
- **A registration plate is globally unique**, not per merchant: a
  functional unique index on the normalised plate (upper case, non-alnum
  stripped), so "KDL 442N" / "kdl442n" / "KDL-442N" collide across every
  merchant. A clash is 409 `registration_taken` via
  `lib/pg-errors.ts#rethrowRegistrationConflict`.
- **County lives on the vehicle**, not the merchant: the location a hirer
  cares about. Required per vehicle at submission, like
  `insurance_expiry`.
- **Submission needs** a real plate (422 `registration_required` while the
  plate is the `NEW ` placeholder, `isPlaceholderRegistration`; the
  masthead shows "NO PLATE YET"), an insurance expiry (422
  `insurance_expiry_required`), and for trucks the truck details
  (`trucks.md`).
- **Logbook fields are editable after creation** while the listing is
  `draft` / `action` / `rejected` (`EDITABLE_DETAIL_STATUSES`):
  `PATCH /merchant/vehicles/:id/details` (type, make, model, year, plate,
  transmission, fuel, colour). Otherwise 409 `vehicle_locked`: the plate
  is unique and already reviewed further along, so that's a support path.
  County, pickup and rate belong to the price PATCH. Shared
  `components/vehicle/VehicleDetailsFields.tsx`. This module has no
  `/openapi` contract (only onboarding's `/merchant/onboarding/vehicles`).
- **Price entry offers two views**: "Set the list price" or "Set what I
  keep" (grossed up by `COMMISSION_RATE`). `vehicles.rate_mode`
  (`list`/`net`) only remembers the view; `daily_rate_amount` is always
  the gross price. Shared `components/form/RateField.tsx` (moved in M10a2): a
  bordered full-row block with a segmented control and a one-line
  "Hirer pays / CRAL fee / You keep" summary.
- The onboarding vehicle form has the driver toggle ("With driver
  (chauffeured)" / "Self-drive", `vehicles.chauffeured`).
- **"Message the reviewer"** only after `action` or `rejected` (UI and API,
  409 `nothing_to_discuss`).
- Hiring units (day / hour / trip / km / tonne) are in
  `bookings-payouts.md` and `trucks.md`.

## Settings

One tabbed page at `/settings` (`pages/Settings.tsx` +
`pages/settings/*Tab.tsx`), under More with no badge. Tabs: **Business ·
Payouts · Notifications · Security**. For an individual the first tab is
labelled **"My profile"** (same key `business`, same URL) and is also
reached from the account menu. `/settings/security` and
`/settings/notifications` redirect to `/settings?tab=…`. Every tab is v2
since Phase 7 (M9a: the frame, Business and Payouts; M9b: Notifications
and Security, see the two "on v2" sections below), with one sticky
`components/settings/SaveBarV2.tsx`. v1's `components/portal/SaveBar.tsx`
and the `set*` / `nt*` styles are deleted.

- **Business / My profile mirrors onboarding's "Your details"** - nothing
  new is asked for after onboarding. The entity type isn't editable (it
  means new documents and a re-review). No county, trading name or
  WhatsApp toggle. `merchants.trading_name` exists but isn't surfaced.
- **Profile fields lock once onboarding is submitted**:
  `PATCH /merchant/profile` -> 409 `profile_locked`. Changes go through
  `profile_change_requests` + `GET|POST|DELETE
  /merchant/profile/change-request`; `GET /merchant/profile` carries
  `profile_locked` + `pending_change`. Approving one applies the diff and
  sets `approved_at = null` to reopen review. Ops has no screen for it yet:
  `npm run review:profile-change -w apps/api -- <id> approve|reject`
  (design in `docs/plans/profile-change-review.md`).
- **Business documents card**: for a company, a "Company documents | My
  documents" switch (`PROFILE_DOC_META` groups them). Upload/Replace shows
  only while a change request is open (`canEdit`); otherwise view-only -
  **except a rejected or expiring document**, which always shows Ops's
  reason (`review_note`) and an "Upload a new one" button, even on an
  approved, locked account (2026-12-05: merchants had no way to answer a
  rejection). The new file goes straight back to `pending` with no change
  request; the account and its listings stay live. The rejection notice is
  `subject_type: document` and links to `/settings?tab=business`. Ops sees
  the re-upload as `documents_waiting` (counted into `waiting`) on the
  merchants list. Vehicle and driver document rows show the reason too.
- **Payouts tab is editable**: `PUT /merchant/payout-settings` replaces
  the whole block (method, M-Pesa line name `payout_mpesa_name`, four bank
  fields, `schedule`). The M-Pesa payout **number is always
  `users.phone`** (read-only here; change the phone on the profile);
  `mpesa_number_verified` mirrors `phone_verified`. Companies are locked
  to bank (422 `mpesa_not_allowed_for_company`). Bank payouts always run
  monthly on the 1st (the service coerces `schedule`); M-Pesa offers
  Mondays / the 1st of the month (`merchants.payout_schedule`, default
  `weekly`). No Fees card: commission is T&C detail (M9a).
- **Statements are CSV**: up to six months that have a run
  (`GET /merchant/payouts/statements`), downloaded per month through
  `apiBlob` (card tag `CSV`).
- **Security tab**: password change, the 2FA switch, sessions and close
  account (`identity-auth.md`). Close-account copy has no retention
  sentence and no listing or payout promise (M9b).
- **The People / team-roles tab is deferred** to its own phase. It's a
  multi-user authorization feature (invite, membership, roles, every
  endpoint re-checked), not a settings screen; a read-only roster would
  fabricate trust. `users.roles` stays a flat `text[]`; no team table.
- Contract: `openapi/merchant-settings.yaml`.

## Dashboard

`/` renders `pages/Today.tsx` (Phase 7 M1; was `pages/Dashboard.tsx`), the Today tab, no badge.
Contract `openapi/merchant-dashboard.yaml`, module
`apps/api/src/modules/dashboard/`. Plan:
`docs/plans/merchant-dashboard.md`.

- **One aggregate `GET /merchant/dashboard`**, not client composition:
  list endpoints are cursor-paginated, so a client summing a page would
  describe the first page while claiming to describe the account.
- **The dashboard aggregates; it never decides.** Money comes from
  `payoutPosition` (the single source for owed / clearing / paid this
  month, shared with `/merchant/payouts`, and a test asserts the two tiles
  agree), document bands from `effectiveDocState`, activity from the
  notifications feed (newest five; `audit_log` is a compliance record, not
  merchant copy). `EXPIRING_WITHIN_DAYS` is exported from the vehicles
  service and shared with the expiry sweep.
- **The "Next payout" card lists cut run lines and uncut payable
  bookings**, because the tile above counts both.
- **The API returns numbers; sentences are the client's** ("Two vehicles
  are on hire today…", "EXPIRES IN 19 DAYS"), one clause per fact with its
  own absent case.
- **The chart is `payoutMonthlyNet`**: six Nairobi months, zero-filled,
  bucketed by `payout_runs.run_date` like the statements. Below three
  months with a run, show copy instead: two bars read as a trend that
  isn't there.
- **"Bookings this week"** is Monday-Sunday Nairobi, by overlap, not
  containment.
- The MERCHANT STATUS card is gone (M1): owner documents show once, as a
  "Needs fixing" row on Today, and "in review" is a plain line, never a
  tick.
- Omitted: the canvas's `chartMonths` toggle, `density` switch and
  `hideAmounts` toggle - design-preview props, not product features.

### Today (Phase 7 M1)

`pages/Today.tsx` (queries and states) over `components/today/TodayView.tsx`
(props only, markup-tested) and `lib/today.ts` (pure rules, tested).

- **Money is net shillings only: "Next payout" with its date, and "Paid
  out this month".** Both are the dashboard's `awaiting_payout` and
  `paid_this_month` (from `payoutPosition`). No gross beside net, no
  commission line, never a percentage, never a hirer's deposit.
  **"Earned today" has no API figure** and defining it (hires ended
  today? paid today?) is a money call: open for the owner. A seller with
  no vehicles and no drivers gets no money block; their unpaid fees
  are a fix row.
- **`next_handover` (new in M1, `merchant-dashboard.yaml`)**: the earliest
  confirmed pickup or active return over all the merchant's bookings, no
  week bound, so a late pickup or an overdue return is never missed
  (`late` flags it). A confirmed pickup whose whole hire window has
  passed drops out (a no-show is a booking matter, and it must not hide
  every later handover); an overdue return always stays. No money in it. `week_bookings` stays capped and
  week-bounded and Today no longer reads it.
- **The pickup code flow is reused, not copied.** "Enter pickup code" and
  "Mark returned" link to `/bookings/:id?handover=pickup|return`;
  BookingDetail opens its own `HandoverModal` once, after the booking
  loads, only when the status allows it (pickup on confirmed, return on
  active; opening it texts the hirer a code), then strips the param with
  `replace`. A driver-only job reads "Open the job": the driver holds the
  code.
- **One primary action**, in this order: answer booking requests (they
  expire); the handover due today or late; the next waiting item; the
  first fix; "Add your first vehicle" (only once the offering lists have
  loaded, never for driver-, garage- or sells-only); else "See bookings".
- **Laid out like the admin dashboard since 2026-12-24 (owner's ask).**
  Tiles (Needs you, Next payout, Paid out this month, On hire now), the
  six-month chart, This week and Latest are back: M1 had dropped the last
  three, the API never stopped sending them. No API change.
  - **"Needs you" counts the rows under it** (`needRows`): a handover due
    today or late, then what waits, then fixes. Nothing is counted twice or
    left out of the list.
  - **The chart is "Payouts by month", never "Paid out"**: its series is
    every payout run by run date, sent or not (`payoutMonthlyNet`). Only
    the "Paid out this month" tile counts sent runs, so the two can differ.
  - **No percentage change on a tile.** The API's last month is a whole
    month, so a part month against it would always read as a fall.
  - A garage or parts shop with no vehicles or drivers gets no handover, On
    hire or This week; a seller gets Cars for sale and no money.
- Bookings and Vehicles read `?filter=` on first load (known values
  only), so Today's "Answer N booking requests" lands on Requests.
- Booking mutations invalidate `["dashboard"]` so Today's handover and
  counts follow a confirm or handover.

### Lists (2026-12-24)

- **Every merchant list has the admin Portal's table look (owner's ask).**
  Bookings, vehicles, payouts, drivers, premises, products, parts orders,
  quote requests, jobs and orders, cars for sale and sale fees share
  `components/list/ListPage.tsx` (title, actions, filters, one card, its
  states, "Show more") and `ListTable.tsx`. No canvas exists: built from
  the admin's tables. This replaces the filter chips and the 880px row
  lists described per screen below; the rules on what each row may say
  still hold.
- **The admin's `DataTable` is not reused.** It needs server sort, totals
  and page sizes; the merchant API gives a cursor and whole-set counts for
  some filters. So: no sortable headers, no page numbers, and "Showing 20
  of 41" only where the API counts that filter.
- **Under 1280px a row is two or three lines, not a table**, because the
  side menu leaves too little width; the page never scrolls sideways.
  Filters slide inside their own strip and are 44px tall on a phone.
- Both forms are in the page and CSS shows one, as in the admin.

### Detail pages, forms and settings (2026-12-30)

- **One stylesheet carries the admin Portal's look**:
  `src/portal-look.css`, scoped to `body:has(.mp-shell)`, so it covers
  every signed-in page and its sheets and leaves sign-in, onboarding and
  the landing page on the brand look. It restyles the `m-vh-*`, `m-bk-*`
  and v2 `cr-*` classes; the pages, their calls and their words did not
  change. No canvas exists: built from the admin's booking page.
- A new page on the `m-vh-*` classes gets the look for free. Change it in
  that file, not per page.
- Status pills lose their glyph here, to match the lists; the word is
  always there, so colour never carries the meaning alone.
- **Phones keep 44px buttons and 48px fields.** The admin's tighter sizes
  (38px, 32px, 40px) start at 900px.

### Bookings and Jobs on v2 (Phase 7 M2)

`pages/BookingList.tsx` and `pages/BookingDetail.tsx` on `@cral/ui/v2`,
rules in `lib/booking-view.ts` (tested), sheets in
`components/bookings/BookingSheets.tsx`. Not from a canvas or preview
screen: v2 tokens.

- **Same calls, same money.** Accept, send a price (still previews what
  you keep with `commissionOn`, in shillings), turn down, cancel (the
  25% is the late cancellation fee, not commission, and stays), handover,
  rate, hirer history. The pay card lists the API's amounts: booking
  value, CRAL commission (an amount), late fee, refund, you keep. No
  percentage, no deposit.
- **"Jobs" for a driver-only merchant**: title, empty copy, and the
  actions "Accept job", "Start the job", "Mark the job done". On a job
  with no vehicle of yours the driver normally starts it with the
  renter's SMS code; the handover sheet says it is the fallback that
  emails the renter a new code (`drivers.md`).
- **No claim without its fact.** The hirer card says "Papers cleared by
  CRAL" only when hirer history's `id_verified` is true, and says what is
  blocked when false; nothing while it loads, fails, or once the booking
  is active or over. The old unconditional "Checked by CRAL before
  booking" went, and so did the licence row (the API never collects the
  expiry). Removed as unbacked: "counts against your response record",
  "frequent declines push your listings down", and the decline toast's
  "the hirer has been refunded" (a request is unpaid).
- **The booking page says where the dates and the money stand** (hire
  safety HS5, 2027-01-02; `holdLine`, rules in `bookings-payouts.md`).
  "Start the hire" needs the hire paid in full while "Require payment" is
  on, from `/bookings/:id?handover=pickup` too. A request whose dates
  another renter holds has no Accept or Send a price, only Turn it down,
  and never names that renter. The cancel sheet warns of the late fee only
  when the API's `late_fee_applies` says it would be charged. Accepting no
  longer claims the hirer got the pickup details: they see the address once
  they have paid.
- **Omissions, flagged not faked**: Export CSV, Booking sheet and Download
  receipt were "coming soon" toasts; they went.
- **Every page**: the list reads every page through the cursor ("Show
  more"); it used to stop at the first 20. Counts come from the first
  page (whole-set).
- The "Return today" cards and requests banner went from the list: Today
  carries the next handover and what's waiting.
- Labels: confirmed now reads "Confirmed" (the filter chip stays
  "Upcoming"), quoted reads "Price sent".
- Payout card reads the method from `payout_method`, not a fixed
  "M-Pesa".

### Vehicles on v2 (Phase 7 M3a)

`pages/VehicleList.tsx` and the `pages/AddVehicle.tsx` frame on
`@cral/ui/v2`, rules in `lib/vehicle-view.ts` (tested). M3b moves the
vehicle page. Not from a canvas or preview screen: v2 tokens.

- **Status words** (five tones, never review or verified for draft or
  paused): Draft and Waiting for review (pending), In review (review,
  set when an admin claims it), Sent back and Turned down (rejected),
  Live (verified), Paused (pending: hirers can't see it).
- **"Verified" only from `verification_badge === "active"`.** Documents
  read "N of 3 documents" (every listing needs three) and "needs
  attention" when one is missing or sent back; never "accepted" or
  "checked" (pending and expiring count).
- Rates are the API's shillings per unit; per-km and per-tonne say
  "guide"; "quote first" when the merchant always quotes.
- The "Live" chip reads "Live and paused": the API's live bucket holds
  both.
- The sent-back alert counts over the whole set (`counts.needs_action`,
  action and rejected), opens the vehicle when there is one, else the
  filter. Dropped as unbacked: "the reviewer left you a note" (the list
  has no note) and "Reviews take up to two working days" (no SLA
  enforces it; the API's event and notification copy still says it).
- Dropped: the submitted date and "NOT SENT" column, the footer count.
- Every page through the cursor ("Show more").
- Add a vehicle: v2 frame; the fields and `RateField` moved to v2 in
  M10a2, and the onboarding "What you earn" aside left this page (the
  rate field shows the same shilling amounts). Known gap kept: the rate
  field says "per day" for trucks and machines too (`daily_rate` is
  required).

### Vehicle page on v2 (Phase 7 M3b)

`pages/VehicleDetail.tsx` on `@cral/ui/v2`; rows in
`components/vehicles/VehicleParts.tsx`, sheets (price, details, message,
delete) in `components/vehicles/VehicleSheets.tsx`, rules in
`lib/vehicle-view.ts` (tested). Same calls and gates as before. Not from
a canvas or preview screen: v2 tokens.

- **Submit checks are the API's seven**, in words: registration, truck
  type and payload, machine type, a daily rate (the API needs one on
  every unit), three documents, the insurance expiry, three photos.
- **Take-home from `netFromGross`**, per day or per trip only (it
  replaced a hard-coded `* 0.9`). None per km, per tonne, per hour or
  when the merchant quotes first. The price card shows the listing's own
  unit: per-km and per-tonne as guides with the minimum charge; minimum
  hire only per day.
- **The verified badge request is hidden.** `POST .../verification`
  records intent only: no M-Pesa call, no Ops queue, and nothing sets the
  badge active outside seeds. The page shows "Verified" with its expiry
  only from `verification_badge === "active"`, and a pending request as
  "on record, nothing charged". Dropped as unbacked: "M-Pesa request
  sent", "enter your PIN", "resend" (the API 409s), "an agent confirmed
  it in person", "sit higher in search", "booked more often", "we will
  remind you", the Swahili kicker.
- **Reviewer messages** say they go to CRAL's review team with the
  listing reference; "replies come by SMS and email" and "one working
  day" dropped (the API only emails Ops).
- **Delete**: "completed bookings stay in your payout records" dropped
  (`bookings.vehicle_id` is `ON DELETE RESTRICT`, so a listing with
  bookings fails to delete); a failure says to take it down instead.
- Dropped: "Commission is taken from completed bookings only" (a late
  cancellation fee carries commission), the approved strip naming
  company documents (the API holds the ID and KRA PIN only) and its
  upload date shown as an acceptance date.
- Photos: every photo the API holds, up to its eight; three to submit.
- Logbook rows by kind: payload for a truck, machine type and serial for
  a machine, seats only for a car, no transmission for a machine.

### Drivers on v2 (Phase 7 M4)

`pages/DriverList.tsx`, `pages/DriverDetail.tsx` and the
`pages/AddDriver.tsx` frame on `@cral/ui/v2`; rows, the document row and
the edit and remove sheets in `components/drivers/`, rules in
`lib/driver-view.ts` (tested). Same calls. Not from a canvas or preview
screen: v2 tokens.

- **Status words are the Vehicles ones**, except a live driver whose
  licence has run out: the catalog hides them, so it reads "Not bookable
  - licence expired", never the verified tone.
- **The licence upload asks for the expiry on the new copy** while the
  details are editable (draft, sent back, turned down); the API patches
  `licence_expiry` from it. On a live or paused driver the stored date
  goes, as before: a new date there would put an expired licence back in
  the catalog before a reviewer sees the copy. So a live driver can't
  renew an expired licence from the portal (owner item).
- **Send for review** (draft only) is blocked with the API's checks in
  words, naming each missing or sent-back document; the account holder's
  ID and KRA PIN point to Settings - My profile, where they are fixed.
- A sent-back driver goes back to review only on a document upload; the
  reviewer note says so.
- Edit sends everything while editable, only county and rates after
  (`driverEditBody`). Remove shows the API's own reason; for the account
  holder it says the account ID and KRA PIN stay.
- Every page through the cursor ("Show more"); the old list stopped at
  100. The sent-back alert counts over the whole set.
- Dropped as unbacked: "Reviews take up to two working days" (the API's
  submit notification still says it) and "hirers pick drivers they can
  see". Kept: reviewers check each driver before booking; the photo shows
  on the hirer's driver card. The photo is not reviewed, so nothing calls
  it verified.
- The fields, the "This is me" switch and the photo tile moved to v2 in
  M10a2.

### Cars for sale on v2 (Phase 7 M5a)

`pages/SaleList.tsx`, `pages/SaleDetail.tsx` (frame, facts, note,
sheets), `pages/SaleFees.tsx` and the `pages/AddSaleListing.tsx` frame on
`@cral/ui/v2`; rows and sheets in `components/sales/`, rules in
`lib/sale-view.ts` (tested). M5b moved the listing page's sections
(photos and logbook, boost) to
`components/sales/`; the shared `components/sale/SaleFields.tsx` form
moved to v2 in M10a. Not from a canvas or preview screen: v2 tokens.

- **Status words**: the Vehicles ones, plus For sale and Sold
  (verified), Withdrawn (pending), On hold (review: a disputed sale,
  hidden from buyers until CRAL decides).
- **Actions mirror the API's moves** (`saleActions`): send on draft,
  action, rejected; pause and resume, mark sold on live and paused;
  withdraw from pending, review, action, rejected, live, paused; delete
  a draft. Nothing on held, sold or withdrawn.
- **Live or paused edit** sends only price, negotiable, viewing area and
  description (`saleEditBody`); CRAL checked the rest against the
  logbook.
- **The listing fee comes from the API** (`listing_fee`): "Listing is
  free" only while it is null or 0, on the list and in the form. The old
  copy said free always, but Ops can switch a fee on. The Fees lede says
  each fee only once CRAL has set it (`boost_packages`, `listing_fee`).
- **Send** names the API's checks (four photos, the logbook); a 409
  `listing_fee_due` refreshes Fees, where its invoice now is.
- **Mark sold** only asks to confirm: CRAL doesn't record who bought the
  car (owner, 2026-12-10). Withdraw says "CRAL stops checking it" only
  while pending or in review.
- Boost and listing-fee invoices read "Lapses if not paid within 24
  hours" (they never go overdue). Withdrawn and Waived use the pending
  and review tones: v2 has no neutral tone (recorded choice).
- Held (left by a removed sale dispute) reads hidden from buyers, contact
  CRAL.
- **Fees**: the payment flow is unchanged (one M-Pesa prompt per tap with
  an Idempotency-Key, then the invoice polled every 3 s). Shillings only.
- Every page of listings through the cursor; the old list stopped at 100.
- The "never pay or take a deposit to hold a car" line is a safety
  warning to sellers, not a hirer's deposit.
- **Boost (M5b)** is offered only on a live car, once CRAL has set prices. It
  counts as paid only when its invoice is (`boostOutcome`), since the
  boost row exists only after settlement. Copy says a boosted car *can*
  show in the strip: up to four, at random, matching the buyer's search.
  A boost on a hidden car says buyers see it only while it is for sale.
- **Viewing requests, the sold picker and the recorded-sale note are
  gone** (owner, 2026-12-10, `car-sales.md`): the buyer calls the seller.

### Premises on v2 (Phase 7 M6a)

`pages/PremisesList.tsx`, `pages/PremisesDetail.tsx` and the
`pages/AddPremises.tsx` frame on `@cral/ui/v2`; rows, the page parts
(mast, facts, services, note), photos and the edit and remove sheets in
`components/premises/`, rules in `lib/premises-view.ts` (tested). Same
calls, payloads and invalidations. Not from a canvas or preview screen:
v2 tokens. Plan `docs/superpowers/plans/2026-12-09-m6a-premises.md`.

- **Status words are the Vehicles ones**, except pending: "Waiting for
  a visit" while no visit is on record, "With CRAL" when one stands (a
  send-back with no detail change keeps it).
- **The visit is a line, never a badge**: "Visited by CRAL on {date}"
  only from `visited` with `visited_on`, else "Not visited yet".
- **Send** (draft, sent back, turned down) names the API's checks before
  the tap: a garage's service, 2 photos. Remove only where the API takes
  it (not live or paused).
- **Photo remove** is hidden where the API answers 422
  `photos_required` (with CRAL or approved, 2 photos left), with the
  API's advice to add the new one first. v1 showed it and failed. It now
  asks first in a sheet: it can't be undone.
- **Locked edit** (pending, review, live, paused) sends exactly phone,
  hours and services (`outletEditBody`); the sheet says CRAL has, or
  approved, the premises.
- **Pause** says what it does by kind: no new requests and no quoting
  (`pickOutlets` takes live only, `sendQuote` 422 `outlet_not_live`); a
  parts shop's products are off the shop too (catalogue shows products
  of live outlets only).
- After a failed send, pause, resume, photo add or remove, or remove,
  the page re-reads the premises: a lost response may have landed. A 404
  shows "Premises not found" over kept data. Sheets stay open while their
  call runs; offline, every move and sheet confirm is disabled.
- The list lede reads by the kinds held (garage, parts shop, both),
  neutral when empty or while more pages remain. Every page through the
  cursor; the old list stopped at 100. The sent-back alert's "Open
  {name}" shows only when that premises is on a loaded page. `useOutletList` stays for the nav, Today and Add a
  product.
- The add frame keeps `?kind=parts` and lands on the new premises.
- **Dropped as unbacked**: "We arrange the visit with you after you send
  the premises" and "We'll be in touch to arrange the visit" (nothing
  schedules a visit); "so customers know the garage is real" (a trust
  claim); the footer's "N APPROVED", which counted live only, now reads
  "N live".
- `OutletFields` moved to v2 in M10a; a parts shop's `DeliveryFees`
  card moved in M7b.

### Garage quotes and jobs on v2 (Phase 7 M6b)

M6b is the quotes half: `pages/GarageRequestList.tsx` and
`pages/GarageRequestDetail.tsx` on `@cral/ui/v2`, serving garage and
parts requests (PT1). Rows, the page parts (mast, outcome, sent quote),
the v2 quote slip, the lines editor, the quote form and the confirm sheet
in `components/garage/`, rules in `lib/garage-view.ts` (tested). Same
calls, payloads and invalidations. Not from a canvas or preview screen:
v2 tokens. Plan `docs/superpowers/plans/2026-12-09-m6b-garage.md`. The
jobs half (`/garage/orders*`, extra work, "Your work on this car") is
M6c (below).

- **Status words**, in order: "You said no", "Closed by customer",
  accepted ("Accepted", "Customer chose another", or "Closed" when the
  customer took a quote that wasn't one of yours), "Quote expired" (only
  on a sent quote; the API sets `expired` on any quote), "Quote sent",
  "Needs your price".
- **Money:** take-home ("You keep KES X after CRAL's service fee") only
  on a sent or accepted quote, from the API's `take_home` or
  `quote-preview`; a withdrawn or superseded quote's estimate isn't
  shown. The slip's total is the API's (`totalCents`), never summed.
  Rows show "Quoted X" on the same statuses. Once the customer cancels
  (their cancel leaves the quote `sent`), no validity, keep line or
  quoted total shows.
- **The form** checks what the API checks before sending (lines 2-200
  characters with an amount, up to 30; days 1-60; note up to 1,000; a
  part's condition, fulfilment and the delivery line rule), in the API's
  words, on the field. The API's refusal, like a paused premises' 422
  `outlet_not_live`, shows at the form. The preview drops late answers
  and dims the slip while a newer one loads; it has its own error and
  "Try again".
- **An expired quote** says the customer can't accept it (409
  `quote_expired`) and offers "Send again" (sending restarts the 48
  hours).
- **Saying no asks first** in a sheet: it withdraws a sent quote and
  stops any new one (409 `request_declined`). Withdraw asks first too.
  The toast is by kind (v1 said "job" to a parts dealer), and so is the
  409 `request_declined` refusal (the API's words say "garage").
- **A parts request never says "garage" or "job"**: "Parts request",
  "Open the order", "another dealer", "We can't supply this part".
- After a failed send, withdraw or say-no the page re-reads the request.
  Sheets stay open while their call runs; offline, every move is off.
  Every list page through the cursor (v1 stopped at 100);
  `useGarageRequests` stays for the nav badge and Today.
- Times are Nairobi's (v1's request page used the device's zone).

### Garage jobs on v2 (Phase 7 M6c)

`pages/GarageOrderList.tsx` and `pages/GarageOrderDetail.tsx` on
`@cral/ui/v2`, serving garage jobs and parts orders (PT1). Rows, the page
parts (mast, quote cards, money card, what the customer said), the
extra-work form and "Your work on this car" in `components/garage/`,
rules in `lib/garage-jobs-view.ts` (tested). M6b's `QuoteSlip`,
`QuoteLinesEditor`, `ConfirmSheet` and preview hook are reused. Same
calls, payloads and invalidations; start, ready and the extra moves take
no Idempotency-Key, as before (they move no money). Not from a canvas or
preview screen: v2 tokens. Plan
`docs/superpowers/plans/2026-12-09-m6c-garage-jobs.md`.

- **Money shows by status, never by amount.** The API writes an order's
  `total` and `take_home` at accept (before payment) and keeps them after
  a refund. Waiting for payment and cancelled: no money card, no keep
  figure (rows say "Quoted X" from `amount_due` while unpaid). Refunded:
  "Refunded to the customer. Nothing from this job is paid to you", no
  figures. Problem: what was paid and "The payment stays with CRAL until
  it's settled" (the API's `raiseProblem` notice words), no keep line;
  rows say "Paid X, held". Paid, in progress, ready, completed: paid so
  far and "You keep" from `take_home`, after CRAL's service fee in
  shillings. Nothing is added or subtracted on the client.
- **A quote card's take-home**: a paid quote's only on those four
  statuses; an unpaid quote's only on an extra the customer can still
  accept or pay (job in progress), never the original while unpaid. An
  Ops release or refund, or a cancel, can leave a quote sent or
  accepted-unpaid on a closed order: it reads "Closed, not paid", its
  total "Quoted", and no keep. The slip's total is the API's; its label
  says "Customer paid", "Customer pays" or "Quoted". Read-only slips
  don't announce their totals (PriceSlip `announce={false}`).
- **An open extra** is the API's `openExtra`: sent (expired too) or
  accepted and unpaid. It hides "The car is ready" and "Quote extra
  work" (409 `extra_pending`), and a line says why, by the extra's state.
  An expired sent extra offers Withdraw only, with words that it still
  blocks "ready" until withdrawn (there is no send-again on an extra).
  Withdraw asks first in a sheet.
- **Copy fixes:** "accepted your quote and hasn't paid yet" (v1 said "is
  paying CRAL"; unpaid orders never expire). "Done, joins your payout"
  is "Done", with "What you keep is paid in a payout run". The problem
  line uses the API's words ("CRAL is looking into it and will be in
  touch") instead of "CRAL support will contact you".
- **A parts order never says "garage" or "job"**: "Order", "All
  orders", the dealer's status words, the dispute words.
- "Your work on this car" (garage only) has a loading line and a retry on
  error (v1 rendered nothing), and "Show older jobs" is off offline.
- After a failed start, ready, extra send or withdraw the page re-reads
  the order. The withdraw sheet stays open while its call runs; offline,
  every move is off. Every list page through the cursor (v1 stopped at
  100); `useGarageOrders` stays for the nav badge and Today. The page's
  state resets when the order id changes on the same route.
- **Dropped:** the money card and keep figure on unpaid, cancelled,
  refunded and disputed orders (v1 said "You keep X ... joins your payout
  run" after a refund); "You keep" on unpaid list rows.

### Products on v2 (Phase 7 M7a)

`pages/ProductList.tsx`, `pages/ProductDetail.tsx` and the
`pages/AddProduct.tsx` frame on `@cral/ui/v2`; rows and overview tiles,
the page parts (mast, notes, facts), stock card, photos and the edit,
stock and delete sheets in `components/products/`, rules in
`lib/product-view.ts` (tested). `ProductFields` moved to v2 in M10a;
its rules moved to `product-view.ts`. The CSV import
page (`/products/import`) stays v1 until **M7a2** (split for size). Not
from a canvas or preview screen: v2 tokens. Plan
`docs/superpowers/plans/2026-12-09-m7a-products.md`.

- **An edit sends only what changed** (`productEditBody`), compared
  after the API's normalising: part numbers upper case, letters and
  digits, no repeats; blank brand, SKU and engine are null; fitment
  order ignored. v1 always sent the fitment list, which the API counts
  as a reviewed change, so a price edit took a live product of a new
  seller off sale. Nothing changed: no call.
- **Prices keep cents.** The field shows "4054.50"; typed shillings are
  parsed by splitting the text, never `Number(x) * 100`; v2
  `formatKes` shows exact cents (v1 rounded on screen and on re-save).
- **Status words**: Draft, With CRAL (pending and review), Sent back,
  Turned down, On sale (the only verified tone), Paused, Taken down.
  The "With CRAL" chip sends the API's new `with_cral` filter (v1 sent
  `pending`, so products a reviewer had claimed never listed there).
- **Send** ("Send", "Send again"; v1 "Put on sale") names the API's
  checks before the tap: a photo, the cars it fits, a live shop. The
  toast reads the returned status: on sale now, or with CRAL until
  checked. No blocker for `paused_by_cral` (a CRAL pause blocks through
  the merchant's `parts_paused_at`, not on the wire; the 409 shows
  inline).
- **The app can't know the seller's trust count**
  (`parts_approved_products` isn't on the wire). The edit sheet's
  back-to-CRAL line shows only when a reviewed field changed (category,
  condition, fits any car, the cars it fits) on a live or paused
  product, in v1's conditional words ("While CRAL is still checking your
  first products ..."); the save toast reads the returned status.
- **Taken down** offers nothing but its record: no edit, photos, stock
  or send (409 `product_removed`). **Photo remove** is hidden on a
  non-draft's last photo (422 `photos_required`), with the API's advice,
  and asks first in a sheet. Resume is hidden while CRAL paused the
  seller's parts; the note says only CRAL can put them back.
- **Overview tiles** only from `GET /merchant/parts/overview`: "From
  orders done this month" (never paid or earned: payout runs pay it),
  "To hand over" (the API counts paid and in-progress orders), open
  problems, low and out of stock, best sellers with units sold.
- Every list page and the whole stock history through the cursor (v1
  stopped at 50 and 20). A load error is an error; only a 404 reads
  "Product not found". After a failed send, pause, resume, edit, stock
  change, delete or photo move the page re-reads the product. Sheets
  stay open while their call runs; offline, every move and confirm is
  off. The page resets when the product id changes.
- **No T&C detail on screen (exception recorded):** only lines tied to
  the action in view stay: "CRAL checks a new seller's first 20 products
  before they go on sale" under Send (the submit notice's words), and
  the back-to-CRAL line in the edit sheet when it applies. Both restate
  an API rule at the moment it bites; the rest lives in the merchant
  terms.
- **Dropped or changed as unbacked:** the list lede's "you're paid after
  they confirm the part arrived" (auto-confirm and payout runs also
  decide); the list footer "You keep the amount shown on each product"
  (rows show the customer price only); the edit sheet's "stock" (not in
  the form); "contact CRAL support to sort it out" on a CRAL pause (now
  "Only CRAL can put them back on sale", `resumeMerchantParts`); the
  fitment helper's "is refunded" (a wrong part is a problem CRAL
  decides: "can be reported to CRAL as the wrong part").
- `useProductList`/`useProductCounts` stay for the nav, Today and the
  offering check; the product invalidation now also refreshes the
  overview.

### Product import on v2 (Phase 7 M7a2)

`pages/ImportProducts.tsx` on `@cral/ui/v2`, preview in
`components/products/ImportPreview.tsx`, rules in
`lib/product-import-view.ts` (tested). Same call and body as v1
(`POST /merchant/parts/products/import` `{ csv, commit }`), no
Idempotency-Key (no money), same accept list and 1 MB check. Not from a
canvas: v2 tokens. Plan `docs/superpowers/plans/2026-12-09-m7a2-import.md`.

- The preview is the API's (`commit: false`): error rows first, ready
  rows past 50 as a count. An update row says its price and stock change
  as soon as you save and, on sale, customers see the new price at once
  (`importCsv` sets them and leaves the status alone) and nothing else
  in the row changes; a new row becomes a draft that needs a photo, and
  the cars it fits if the file left that blank, before it's sent
  (`fitment_required`).
- Save only from a clean preview. A refused save (4xx) saved nothing and
  shows the API's words (a 4xx without the API's envelope, such as a
  proxy's 413 or 429, shows a plain try-again line); a network failure or 5xx may have landed (rows
  without a SKU would be added twice), so the page says to check
  Products first, and Save waits for "Check the file again".

### Parts orders and delivery on v2 (Phase 7 M7b)

`pages/PartsOrders.tsx` (list and page) and the Delivery card on the
premises page (`components/parts/DeliveryFees.tsx`) on `@cral/ui/v2`.
Rows, the page parts (mast, parts, money card, problem card with the
refund picks, customer) and the refund and dispute sheets in
`components/parts-orders/`, rules in `lib/parts-orders-view.ts`
(tested). Same calls and payloads as v1 except the refund's
Idempotency-Key. Not from a canvas or preview screen: v2 tokens. Plan
`docs/superpowers/plans/2026-12-09-m7b-parts-orders.md`.

- **Money shows by status, from API fields only, never summed or
  subtracted.** Paid, sent, delivered, done: "Customer paid" (`total`),
  "You keep, after CRAL's service fee" (`take_home`) and, on a delivery
  with a fee, the fee with "What you keep includes the whole delivery
  fee" (commission is on items only). A done order with a refunded part
  reads "Customer paid, after refunds": `settleIfDone` lowered `total`
  and `take_home` by the refunded lines. An open problem: what was paid
  (unchanged until it settles) and "What you keep is set once the
  problem is settled", no keep figure; rows "Paid X, held". Refunded:
  "Refunded to the customer. Nothing from this order is paid to you", no
  figures (the API keeps a fully refunded order's money columns, PT8).
  A line's take-home shows only while the order's does, never on a
  refunded line. `cancelled` (never set on a store order: `cancelUnsent`
  writes `refunded`) reads "Cancelled" with no money or refund claim.
- **Status words:** To send / To get ready, Sent / Ready to collect
  (v1 said "Getting it ready" for a sent delivery), Delivered /
  Collected, Done, Problem reported, Refunded to the customer. The "To
  send" chip is "To hand over" (the API counts paid and in progress).
- **The clock:** a paid order says "Send it by {time}. After that the
  customer can cancel." ("Get it ready by" for pickup) from
  `cancellable_from`; once past, "The customer can cancel this now. Send
  it." Times in Nairobi. Handed over: the customer can report a problem
  until `auto_confirm_at`, then it confirms itself. A problem: refund or
  tell CRAL why not by `seller_answer_by`, then CRAL decides; once past,
  the shop can still answer until CRAL does (the 48 h is not a lock).
- **Refund asks first.** The shop picks the problem items on the page
  (full-row labels, 44 px, focus on the row), then a sheet lists the
  picked lines with the API's `line` amounts and what follows: what you
  keep drops by these parts; "the delivery fee goes back too" only when
  the picks and the already refunded items are every item, on a
  delivery with a fee (`settleIfDone`); otherwise "the order stays open"
  while reported parts are left. The picks are fixed in the sheet. **One
  Idempotency-Key per attempt, bound to the sorted item ids**
  (`refundAttempt`): a retry in the sheet reuses it, so a lost response
  is replayed, not refunded again; reopening the sheet or other picks
  mint a new one (v1 minted one per tap inside the mutation). After a
  failed refund the order is re-read: picks refunded closes the sheet as
  done; the order no longer a problem closes it too.
- **Refund and "Tell CRAL why not" hide once the shop has disputed**
  (v1 parity; the API would still take a refund). The dispute sheet
  needs 5 characters (`DisputeSchema`).
- **Delivery fees:** each zone is a fee, Free delivery or Doesn't
  deliver (chips). A saved `{amount: 0}` loads as Free (v1 loaded it as
  a fee of 0); a zone left alone sends what was saved, unchanged; an
  empty fee is refused (v1 saved it as free); a typed 0 says "Pick Free
  delivery for no fee"; fees keep cents (`parseShillings`, never
  `Number(x) * 100`; v1 rounded on re-save); at most KES 1,000,000 (the
  API's max). The sheet says orders already placed keep their fee
  (checkout snapshot).
- Every list page through the cursor (v1 stopped at 50);
  `useShopOrders` stays for the nav badge and Today. A load error is an
  error; only a 404 reads "Order not found". After a failed sent, handed
  over, refund or dispute the page re-reads the order. Sheets stay open
  while their call runs; offline, every move and confirm is off. The page
  resets when the order id changes. The customer's phone and address
  show only as the API sends them (a delivery while open).
- **No T&C detail on screen (exception recorded, as M7a):** only lines
  tied to the action in view stay: the cancel-after time on a paid
  order, the 72 h on a handed-over one, the 48 h on a problem, "the
  delivery fee goes back too" in the refund sheet. Each restates an API
  rule where it bites; the rest lives in the merchant terms.
- **Errors:** the API's words only for a refusal it explained (a 4xx
  with its envelope); a network failure, a 5xx or a bare proxy 4xx gets
  a plain line, and a refund that may have landed says "We couldn't tell
  if it went through. Try again - it won't refund twice." (same key). A
  "not received" problem never says the parts are back.
- **Omission (not faked):** a customer's cancel of an unsent order reads
  "Refunded to the customer" like any other full refund: `cancelUnsent`
  writes `refunded`, and `cancelled_at` isn't on the wire. Telling them
  apart needs a contract-first field.
- **Dropped:** money on refunded orders and rows; "YOU KEEP" on an open
  problem; "DELIVERY FEE (ALL YOURS)" on pickup and refunded orders;
  "joins your next payout" (nothing in built Payouts copy says it for
  parts; payout runs decide); the list lede's "you're paid once they
  confirm the part arrived"; the duplicate per-line problem note (the
  API writes the order's note to every item).

### Payouts on v2 (Phase 7 M8)

`pages/PayoutList.tsx` and `pages/PayoutDetail.tsx` on `@cral/ui/v2`.
Tiles and history rows in `components/payouts/PayoutRows.tsx`, the run's
mast, lines, totals, footnote and queries in `PayoutParts.tsx`, the
query sheet in `QuerySheet.tsx`, rules in `lib/payout-view.ts` (tested).
Same calls and payloads as v1 except the query's Idempotency-Key. Not
from a canvas or preview screen: v2 tokens. Plan
`docs/superpowers/plans/2026-12-09-m8-payouts.md`.

- **Display only.** Every figure is an API field through `formatKes`
  (cents kept; v1 rounded to whole shillings and read 0 as "KES  - "):
  run and line `gross` ("Charged"), `commission` ("CRAL commission", the
  shilling amount, as v1 and the rules above allow), `net` ("To you",
  "Net to you"); tiles `amount`; footer `run_count` and `net_total`. The
  client sums, subtracts and rounds nothing. Never a rate, never the
  hirer's deposit, no hold rule.
- **The tiles and the footer come from page one's `summary`**
  (`buildSummary` sends the same on every page; all runs, all time). Every
  run through the cursor, "Show more" (v1 read the first 25). The "YEAR
  TO DATE" tag is gone: nothing is year-bounded. The footer reads "N
  payout runs, KES X net across all of them, paid or not" (`net_total`
  sums every run, whatever its status).
- **The tile notes are the API's, verbatim** (dashes cleaned). The
  owner's call recorded here: "after commission" on Paid this month and
  the Clearing tile itself are not terms detail. They name a figure, not
  the rule behind it; neither says how long money clears or why (the
  deposit hold clock stays off screen).
- **Where a run goes is the run's own frozen `destination`**
  (`destinationPhrase`): a bank run reads "your bank account ending
  NNNN", never M-Pesa. The list lede names no destination
  (`summary.destination` is always M-Pesa from `destinationFor`); it says
  "CRAL pays out weekly or monthly, as set in Settings."
- **Run line:** paid "Sent to {dest} on {Nairobi day of paid_at}" (no
  date when null; v1 used the run date); processing "On its way to
  {dest}"; scheduled "Scheduled for {run date}", or "Waiting to be sent"
  once that Nairobi day has passed (Finance pays by hand from Ops, so the
  day is not a promise). "Scheduled for" relies on every cut passing
  `runDate`: `schedule.ts` passes the cut day, while `cutPayoutRun`'s own
  default is the next Monday (today only the demo seed relies on it); a
  new caller that leaves it out makes the screen show that Monday. Failed "This payout did not go through" (v1 said
  "Scheduled to leave" for failed and processing). "Transaction code"
  (not "M-PESA CODE"): the provider's, else "Not recorded" (paid), "None"
  (failed), "Not sent yet".
- **Footnote** (`composeFootnote`) verbatim only where it adds to the
  run line: a paid run with `paid_at` (the time it was sent). Hidden on
  scheduled (the clearing rule, and "returned" is wrong for garage and
  parts), failed ("CRAL support is looking into it" has no process
  behind it, and "below" points at nothing), processing ("The bank
  usually confirms" on an M-Pesa run) and paid without `paid_at`.
- **Lines:** "In this payout", counted as bookings, orders, or items when
  mixed. A booking line opens the booking; an order line (GS3, PT8) opens
  `/parts-orders/:id` when the API's plate is "PARTS ORDER" (a store
  order), else `/garage/orders/:id` (garage jobs and quote parts orders);
  an archived booking or an unknown ref is a plain row, no chevron, no
  toast (v1 told garage and parts lines "booking archived"). Plate markers
  in words ("Driver job", "Parts order", "No plate" for "NO PLATE" or a
  dash). An order's dates read "Paid {d}, completed {d}" (the API keeps
  paid and completed in `pickup_at`/`dropoff_at`). Dates in Nairobi (v1
  used the browser's zone).
- **Query this payout:** a sheet, mounted only while open, that stays
  open while sending (offline the send is paused, so it can close). **One
  Idempotency-Key per trimmed message** (`queryAttempt`), kept with the
  words across the sheet closing until a send succeeds or the run
  changes: a retry of the same words is replayed, not filed twice;
  changed words get a new key (the API hashes the body and would answer
  409). The key's own 409s (`idempotency_in_progress`,
  `idempotency_conflict`) read "Still sending. Try again in a moment."
  v1 minted one per tap. Each line amount carries its own label (shown
  when the amounts stack on a phone; the header row is for sight only). "Your queries" lists them
  ("With CRAL support"; "Answered" with the response if one is ever set)
  with its own loading and retry.
- **Statement:** "This month's statement" (the current Nairobi month,
  CSV), off offline; an empty month says so instead of a plain success
  (the CSV's header and TOTAL rows only).
- **Dropped:** the lede's "clears 24 hours after..." (deposit hold
  clock), "CRAL commission applies to completed bookings only" (terms),
  "Support answers payout queries within one working day" (no SLA),
  "Nothing on this payout changes while a query is open" (nothing checks
  `payout_queries`), the placeholder citing commission figures,
  "Preparing..." and "Sending..." (ellipsis characters). The six-month net chart M1 left for this PR is
  not built (owner call); the dashboard's `earnings` stays unused.

### Settings on v2 (Phase 7 M9a)

`pages/Settings.tsx` (frame), `pages/settings/BusinessTab.tsx` and
`pages/settings/PayoutsTab.tsx` on `@cral/ui/v2`: v2 `Tabs` (same keys and
`?tab=` URLs, same order), `Field` / `Select` (a blank "Select a bank"
first), `Chip` pickers, `Sheet`, `StatusBadge` and the states. Parts in
`components/settings/` (`SettingsHead`, `ProfileFields`, `AccountDocs`,
`PhoneVerify`, `PayoutMethod`, `Statements`, `SaveBarV2`, `settings.css`,
prefix `m-set-`), rules in `lib/settings-view.ts` (tested). The
Notifications and Security tabs mount unchanged (v1) until M9b;
`SaveBar.tsx` and the `set*` styles stay for them. Not from a canvas or
preview screen: v2 tokens. Plan
`docs/superpowers/plans/2026-12-09-m9a-settings.md`.

- **Same calls and payloads as v1** (`PATCH /merchant/profile`,
  `POST|DELETE /merchant/profile/change-request`,
  `POST /merchant/onboarding/documents`, `PUT /merchant/payout-settings`
  with v1's body, `GET /merchant/payouts/statements`) **except phone
  verification**: the verify control shows whenever the saved number is
  unverified and has no unsaved edit, **locked profile or not** (v1 hid
  it once onboarding was submitted, so a merchant whose approved phone
  change cleared `phone_verified` could not verify again), and it calls
  `POST /auth/phone/verification/start` alone: it no longer PATCHes
  `/merchant/onboarding` with the phone first (on a locked profile that
  writes `users.phone` outside change review). The code step names only
  the start call's `masked_destination`, never a typed or requested
  number. See `identity-auth.md`.
- **Account line:** "Approved by CRAL" only from `approved_at`, "In
  review" when submitted, else "Not sent for review"; "Signed up {day}"
  from `member_since` (it is `merchants.created_at`; v1 read it as "a
  merchant since"). The ✓ VERIFIED chip is gone.
- **Banners:** suspended is the API's own sentence ("This account is
  suspended. Contact CRAL support.", `account_suspended`); v1's "listings
  can't be hired" is not enforced. Closing: "Your sign-in, email and phone
  number are removed on {day} unless you keep the account. No new payout
  runs are scheduled while it is closing." (the sweep scrubs the user row and keeps the
  merchant, listings and bookings; `cutDuePayoutRuns` takes active users
  only), with a link to the Security tab. v1 said "Everything is
  removed". The banner lives on Settings only.
- **Business:** locked, requesting, pending and open modes
  (`profileMode`); a locked save sends a change request, an open one
  PATCHes; withdrawing a pending change asks first in a Sheet. A failed
  save re-reads `["merchant-profile"]`. API error words only when the
  API explained (`apiWords`). A document never uploaded reads "Needed"
  (the API sends `pending` for it); a rejected one shows Ops's reason and
  "Upload a new one" even when locked.
- **Payouts:** method chips under "Payout method" (exactly one pressed,
  M-Pesa off for a company, the reason line tied by `aria-describedby`,
  44 px targets); M-Pesa picks its run day, bank reads "the 1st of each
  month". `scheduleWords`: "Money ready for you is added to a payout run
  on Mondays / on the 1st of each month" (`payoutDueOn`; never a "paid
  on" day: Finance sends each run from Ops). What a payout still needs
  (`bankGaps`: bank or account number, 422 `bank_details_missing`;
  `mpesaGap`: an unverified phone, 422 `payout_phone_unverified`) shows in
  the card from the draft, which is the saved profile when nothing is
  unsaved, and beside the save bar while dirty: a hint, never a save
  block. Statements: own skeleton, error with retry, "No statements yet".
- **States:** profile skeleton + SlowBar, ErrorState, OfflineState, the
  offline line over cached data; save, request, withdraw, upload, view,
  verify and download are off offline.
- **Dropped as unbacked:** "within two working days" (twice, no SLA);
  "Hirers never see it" (a buyer gets the seller's phone on a confirmed
  viewing); "Receipts and payout statements go to this address"; "Same
  day, to a Safaricom line" and "1 - 2 working days"; the Fees card
  (commission terms); "WHEN YOU GET PAID / On completion, every time"
  and the long-bookings paragraph (every payout waits for its run);
  "NET OF COMMISSION" (now "CSV"); "Back to dashboard" (it went to
  `/vehicles`); the ✓ glyphs.

### Security and Notifications on v2 (Phase 7 M9b)

`pages/settings/SecurityTab.tsx`, `pages/settings/NotificationsTab.tsx`
and `pages/Notifications.tsx` on `@cral/ui/v2`. Parts in
`components/settings/` (`Switch`, `SigningIn`, `SessionsCard`,
`CloseAccount`, `AlertMatrix`) and `components/notifications/`
(`FeedRow`, `notifications.css`, prefix `m-nt-`); rules in
`lib/security-view.ts` and `lib/notifications-view.ts` (tested). The
frame now waits for the profile on every tab: if it fails, Security
and Notifications show the frame's ErrorState (or OfflineState) too, as
Business and Payouts do. `components/portal/SaveBar.tsx`,
the `set*` / `nt*` styles and the merchant copy of `NOTIFICATION_KIND`
are deleted. Not from a canvas or preview screen: v2 tokens. Plan
`docs/superpowers/plans/2026-12-09-m9b-security-notifications.md`.

- **Same calls, bodies and order as v1:** `POST /auth/password/change`,
  `GET /auth/2fa`, `POST /auth/2fa/enable`, `DELETE /auth/2fa
  {password}` (never a code), `GET /auth/sessions`,
  `POST /auth/sessions/revoke-all`, `POST|DELETE /auth/account/deletion`
  (then `["merchant-profile"]`, and `["sessions"]` after closing),
  `GET|PUT /merchant/notification-preferences`, the feed's read and
  read-all. A password change also re-reads `["sessions"]` (a GET).
- **Password:** offered once the current one is typed and the new one has
  10 characters (`ChangePasswordSchema`); `autoComplete`
  current-password / new-password; the API's words on the field it names
  (a wrong current password clears that field).
- **SMS code at sign-in:** "A code is texted to {masked} every time you
  sign in": `login` asks at every password sign-in while it is on (v1's
  "on a new device" was false), and `{masked}` is `GET /auth/2fa`'s
  `masked_destination`, never the profile phone. Without a verified phone
  the switch is off and links to `?tab=business`. Turning it off asks in
  a Sheet for the password only; a failure (wrong password, 429) keeps the
  sheet open with the API's words in the field and the password cleared.
- **Sessions:** this device and a count of the others; "Sign out
  everywhere else" only when others are signed in. Own skeleton and error.
- **Close account:** asked in a Sheet with the name typed in a labelled
  `Field` (v1's `canConfirm`: no name confirms at once). Says only what
  the API does: other devices signed out, 30 days to keep it, then the
  sign-in, email and phone are removed; "No new payout runs are scheduled
  while your account is closing. Close it after your last payout."
  (`cutDuePayoutRuns`, matching M9a's banner). v1's "Listings come down",
  "Hires already running still finish and still pay out" and "Your
  account and listings will be permanently deleted" are gone (the sweep
  keeps the merchant, listings and bookings; an owner item).
- **Notifications tab:** one switch per category and channel, each with
  its own name ("Payout sent, SMS"). A locked channel (payout and
  reviewer rows) is a disabled switch described by "Always sent by SMS",
  or, without a verified phone, reads off and says "Verify your phone to
  get this by SMS" (`deliverNotification` texts only verified numbers);
  unlocked SMS switches are then described by the verify hint. v1
  toasted "it's about your money". The body always sends every category with locked
  channels on (`prefsBody`). Saved through `SaveBarV2`.
- **Feed:** every page through the cursor, 30 a page
  (`useNotificationPages`, key `["notifications", filter, "pages"]`
  under the prefix that mark read and mark all invalidate); filter
  counts, the unread total and the urgent row from page one only, kept
  across a filter change while the new filter loads. The urgent row
  (a section labelled "Unread") reads "Unread: {title}" (it is the newest
  unread booking row, not proof the request still waits) and hides once
  read in the loaded pages. Rows group Today / Yesterday / Earlier by Nairobi day
  across loaded pages; each kind is an icon and a word, "Unread" in words.
  The API's CTA is a link that marks the row read; "Mark read", "Mark all
  read" and "Show more" are off offline and while the feed refetches.
  "Where alerts go" claims SMS only with a verified phone.
- **States:** feed skeleton + SlowBar, ErrorState, OfflineState, the
  offline line over cached pages, EmptyState per filter; preferences
  skeleton, error, offline; 2FA and sessions their own. Every server
  action is off offline; the shell's own sign-out is untouched.
- **API copy fixed in M9b:** the payout category's body is "Money has
  left CRAL for your payout account." (it said M-Pesa, wrong for bank
  payouts); the deletion email says what the sweep does (other devices
  signed out, sign-in, email and phone removed on the day, no new payout
  runs while closing), not "listings will be permanently deleted" or
  "still pay out".
- **API copy shown verbatim (for the API pass):** the `channel_locked`
  messages carry U+2014 (unreachable from this screen: locked channels
  always go on); "Insurance or inspection expiring" (only insurance and
  licence sweeps exist).
- **A wrong password is never retried:** `lib/api.ts` skips the
  refresh-and-retry on a 401 `invalid_credentials`, so a wrong password on
  the password change or 2FA off counts once toward the lockout (tested in
  `api.test.ts`).

### Form fields on v2 (Phase 7 M10a)

M10a1 (split for size): the shared `components/sale/SaleFields.tsx`,
`components/outlet/OutletFields.tsx` and `components/parts/ProductFields.tsx`
on `@cral/ui/v2` (`Field`, `Select`, toggle `Chip`s, `Button`), plus
`components/form/` (`FormRow`, `TextArea`, `rowAria`, `form.css`, prefix
`m-form-`) for controls v2 lacks. Add a car for sale, Add premises, Add
a product and their edit sheets are now v2 all through. Not from a
canvas or preview screen: v2 tokens. Plan
`docs/superpowers/plans/2026-12-09-m10a-form-fields.md`. **M10a2** (built,
below) takes the vehicle and driver fields, `DriverPhoto`, `RateField`,
`Combobox` and the AddVehicle / AddDriver / VehicleSheets leftovers.

- **Payloads unchanged, provably:** the sale mappers (`toInput`,
  `fromListing`, `saleFormErrors`, `EMPTY_SALE`) moved byte for byte to
  `lib/sale-view.ts`, the premises rule (`outletFormMissing`,
  `EMPTY_OUTLET`) to `lib/premises-view.ts`; the components re-export
  the old names. `form-fields.test.ts` pins their outputs on fixtures
  and checks the re-exports are the same functions. The price helper is
  `saleFeeLine` (same words, shillings only). Locked edits still send
  `saleEditBody` / `outletEditBody`; product edits `productEditBody`.
- **Sanitisers unchanged:** stock and threshold digits only; a fitment
  year four digits (`yearText`); the plate trimmed and upper-cased on
  send; the same `maxLength`s.
- **Accessible:** every label is linked to its control; an error sits on
  the field it names (`aria-invalid`, `aria-describedby` to a
  `role="alert"` message); required inputs, selects and text areas carry
  `aria-required` and show a mark the screen reader skips; the required
  services group (where `aria-required` isn't allowed) says "(required)"
  in its label, visually hidden. The services are a labelled group of
  toggle chips described by their hint or error. A car row's error flags
  only the controls it names (make and model, or the years). Fields are
  48 px, buttons 44 px; chips are 40 px with a 46 px hit area.
- **Selects:** every options list starts with `""` and v1's placeholder,
  except "Open to offers?" and "What these premises are", whose value is
  never blank (v1 had no blank either). Locked fields and selects are
  disabled: a live or paused listing keeps only price, offers, viewing
  area and description open; locked premises keep hours, phone and
  services open.
- **Copy unchanged.** The fitment row's v1 `aria-label`s are now visible
  labels; each car row is a fieldset ("Car N", hidden) and its remove
  button reads "Remove car N" to a screen reader.

M10a2: `components/vehicle/{ClassFields,VehicleDetailsFields}.tsx`,
`components/driver/{DriverFields,DriverPhoto}.tsx`, and
`components/form/{RateField,Combobox,Switch}.tsx` (RateField and
Combobox moved from `components/onboarding/`, which re-exports them for
onboarding's Vehicles step until M10c). Add a vehicle, Add a driver, the
logbook sheet and the driver edit sheet are v2 all through; no v1 style
or primitive import is left in AddVehicle, AddDriver or VehicleSheets.

- **Payloads unchanged, provably:** `VehicleDetailsValue`,
  `EMPTY_VEHICLE_DETAILS`, `classPayload`, `truckPayload`,
  `payloadKgFromTonnes`, `tonnesFromKg`, the "missing" checks,
  `formatPlate`/`formatSerial`, `asksSeats`, `seatsFromText` moved byte
  for byte to `lib/vehicle-form-view.ts`; `DriverFormValue`,
  `EMPTY_DRIVER`, `driverFormMissing` to `lib/driver-view.ts`. The
  components re-export every old name (onboarding's Vehicles step imports
  `payloadKgFromTonnes` and the class fields unchanged).
  `vehicle-fields.test.ts` pins their outputs on literal fixtures and that
  the re-exports are the same functions. `DriverAvatar`, `PhotoTile` and
  `useFilePreview` stay in `DriverPhoto.tsx` (they hold state and fetch).
- **Sanitisers unchanged, named and tested:** seats two digits
  (`seatsText`), tonnes digits and dots to 5 (`tonnesText`), year four
  digits (`vehicleYearText`), the plate spaced and upper-cased or the
  serial upper-cased (`registrationText`), driver rates digits only
  (`driverRateText`); the licence expiry's `min` is still `todayIso()`.
- **Rate sums:** `lib/rate-view.ts#rateSplit` returns hirer pays, CRAL
  fee and you keep in shillings. Its list-mode fee is tested equal to
  RateField's old `Math.round(gross * PCT / 100)` for every shilling to
  200,000, and to `commissionOn`, so RateField, onboarding's Earnings and
  the price sheet now show it through `rateSplit` (display only; no money
  rule changed; the API prices every booking). `COMMISSION_PCT` left
  RateField (nothing imported it).
- **Copy changes (recorded):** RateField's net-mode helper says "CRAL's
  service fee is added on top for the price hirers see." (was
  "commission"); the price sheet's row reads "CRAL's service fee" and its
  sums "less KES X service fee" (were "commission"); RateField's and
  onboarding's Earnings row reads "CRAL's service fee" (was "CRAL fee"),
  one term everywhere. Add a vehicle adds one line under the rate field,
  "See the merchant terms for how CRAL's service fee works.", linked to
  `customerLegalUrl()` as sign-up's terms link is; no fee rule on screen.
  Shillings only, never a percentage. The photo tile's hint is "Optional. Face and shoulders."
  (was an upper-case line with a middle dot), and its symbols are v2
  icons. A machine's logbook form no longer asks the gearbox (as
  onboarding, PR H6): the field is hidden, but `transmission` is still
  sent, unchanged (the stored value, or the default for a new vehicle).
- **Selects:** truck type, machine type and county start with `""` and
  v1's placeholder. Vehicle type, transmission, fuel and "Number plate"
  (has a plate or not) always hold a value, so no blank, as in v1.
- **Accessible:** labels linked, errors on the field they name with a
  `role="alert"` message, required controls carry `aria-required` (the
  visible mark now shows wherever a v2 field is required, onboarding's
  grid included). The driver rates are a fieldset whose legend says
  "(required)" hidden; the fieldset is described by the hint, and on an
  error each rate box is flagged and points at the one alert. The
  Combobox takes its id and ARIA from its row (or, without one, a
  `label` that names the input and list), points `aria-activedescendant`
  at the highlighted option (options have ids; none is highlighted until
  an arrow key moves, so Enter keeps the typed text), scrolls it into
  view, labels its listbox by the row's label, closes on blur and on
  Escape, reopens on click, and has 44 px options. Escape while the list
  is open is caught on `window` in the capture phase, so inside a v2
  `Sheet` it closes the list, not the sheet. "No match" is a status line
  outside the list. RateField's amounts sit in a live region that stays
  mounted. "This is me" is a plain checkbox in its label (drawn as a
  checkbox, so no `role="switch"`), named by its title and described by
  its line.

### Onboarding on v2 (Phase 7 M10b)

M10b1 (split for size; Your details is M10b2, below): `/onboarding` has a v2
frame, `components/onboarding/OnboardingFrame.tsx` (top bar with the
logo, the save words and Log out, or Exit in an agent's assist; the
stepper; the assist banner and offline line; a footer), and step 1
("What you offer") and the three short step-3 screens (Drivers,
Premises, Cars for sale, sharing `steps/NoFleetStep.tsx`) are v2 bodies.
Your details is v2 since M10b2, the vehicle step since M10c1 (below);
Documents, Review and Done stay v1 bodies in the v2 frame until M10c2. Own CSS
`components/onboarding/onboarding.css` (`m-ob-`), rules in
`lib/onboarding-view.ts`, leaving an assist in `lib/assist-exit.ts`. Not
from a canvas or preview screen: v2 tokens, no skewed rules. Plan
`docs/superpowers/plans/2026-12-09-m10b-onboarding-frame.md`.

- **Same calls, payloads and commit points.** No new endpoint: under
  assist every call is on the allowlist (`apps/api/src/lib/assist.ts`;
  `GET /launch` is public). Commits stay at a step change, pagehide or a
  hidden tab, and submit; `["onboarding"]` is set before every navigate;
  `?offer=` waits for the launch switch. The submit landings are
  unchanged.
- **Stepper:** v2 `Stepper` gained an optional `reached` (index of the
  furthest step reached; off by default, so the customer's buying steps
  are unchanged). A later step already visited is a 44 px button with its
  own hidden words (", started, go to it"; done steps keep ", done, go
  back"), as v1's `maxStepReached` allowed. Shown in the R5 preview.
- **States:** skeleton and the slow bar while the draft loads; a failed
  load shows an error with Try again (v1 stayed blank), or the offline
  state when offline. Under assist, a 401 (the hour is up; assist never
  refreshes) or 409 `onboarding_submitted`, on the load or on a commit,
  shows "This assist session has ended" until the agent presses Close,
  which leaves for `/assist?ended=1`. Offline, a neutral "You're
  offline." line (not over the offline state); Log out and Exit are never
  disabled.
- **Save words are honest:** nothing on a fresh resume (v1 read "NOT
  SAVED YET" over a server-held draft), "Saving" while a commit is in
  flight, "Saved" only once it resolved, "Not saved yet" only once it
  failed; typing clears "Saved" and "Saving", and a commit resolving
  after newer typing never says "Saved".
- **Leaving an assist** (top-bar Exit, the banner's Exit, or the ended
  state's Close) ends the session when it may be live, then clears this
  device's onboarding draft and picked offers from localStorage (every
  `cral-merchant-onboarding-v3*` and `cral-merchant-offers-v1*` key,
  `lib/onboarding-buffers.ts`: an agent's machine kept the owner's
  details) and the tab's token. Taking a new assist token clears the same
  keys first, so one owner's data never reaches the next. The owner's
  End agent access shows an inline error when the call fails; the same
  button retries. Agent button "Exit", owner button "End agent access".
- **Step 1:** toggle cards (`aria-pressed`); an offer with a vehicle added
  stays ticked ("Added in step 3"); a launch-closed offer is hidden unless
  ticked (R2). The garage and selling "how it works" cards show when
  those are picked (v1 showed one or the other only without a vehicle
  offer).
- **Copy dropped as unbacked:** the monthly earnings example (owner item),
  "nothing is charged while you're not working", "It's free" (document
  review), "About 10 minutes", "Free to list" (the selling card and
  option; Ops can set a `listing_fee`), "CRAL takes no cut of the sale", "and it's why hirers trust what they book here",
  and the step-3 screens' "It takes a few minutes" and "Listing is free".
  The footer's "HELLO@CRAL.CO.KE" and "+254 733 376061" became
  `SUPPORT_EMAIL` and the WhatsApp link from `lib/support.ts`. Upper-case
  mono labels and middle dots became sentence case and "-".
- **Kept, with what backs it:** "Free to join", "No monthly fee", "You set
  the rate" (the only invoice kinds are `sale_fee`, `listing_fee` and
  `boost`); the garage card (paid on accept, paid out after the customer
  confirms, `garage.md`); the selling card (Ops compares the logbook,
  `20261125090000_sale_review`; buyer and seller pay each other); drivers'
  papers checked before booking, never shown to hirers
  (`modules/catalog/drivers.ts`); 2 premises photos and a visit (M6a); 4
  sale photos (`MIN_SALE_PHOTOS`).
- **M10b2, Your details** (`steps/YourDetails.tsx`, props `draft, fleet,
  assist, online`; rules in `lib/onboarding-view.ts`): same fields,
  sanitisers (digits-only ID, phone and account number; upper-case PINs),
  `onChange` patches and calls as v1. No new call: the phone code is
  `startPhoneVerification` (PATCH `phone`, which can be 409
  `phone_taken`, then `POST /auth/phone/verification/start`, whose
  `masked_destination` is the number shown) and `POST
  /auth/phone/verification/confirm`; neither is made under assist.
  - **Gate:** `detailsBlockers(draft, assist)` is empty exactly when v1's
    `requiredFilled` was truthy (fixture-tested against a copy of it over
    every owner type, method, same-number choice, verified state, assist
    and blank field). In `assertCompleteForSubmission`'s order; a failed
    Continue marks each field "Required." and lists the API's words in an
    alert. Under assist a verified phone is still needed (as v1), in
    words that say only the owner can verify it; the payout isn't asked.
  - **Owner type:** `ownerTypePatch` (v1's `pickOwnerType`): a company
    flips to bank (so its runs fall on the 1st), an individual back to
    M-Pesa; `paysByBank` puts every company on the bank path. A company
    whose draft still says M-Pesa (its type picked under assist, where
    `payout_method` is forbidden) gets `{ payoutMethod: "bank" }` patched
    once when the owner opens the step (`companyPayoutFix`), as v1's card
    click sent it; never under assist. A
    company's 422 `mpesa_not_allowed_for_company` exists only on `PUT
    /merchant/payout-settings` (`merchant/service.ts:765`); the assist
    gap is an owner item in `redesign.md`.
  - **Payout words** (`payoutWords`) as Settings says them (M9a
    `scheduleWords`): "Money ready for you is added to a payout run on
    Mondays" (M-Pesa; a new merchant's `payout_schedule` is `weekly`) or
    "on the 1st of each month" (bank and every company, `payoutDueOn`).
    The bank note is Settings' `bankNameRule` words.
  - **Assist:** the phone is read-only with "The owner's own number. Only
    they can change it."; no Send code; no payout inputs, only "Where the
    money goes is the owner's call" (every payout key is in
    `ASSIST_FORBIDDEN_PATCH_KEYS`).
  - **Offline:** Send, Confirm and Resend are off with "Sending or
    checking a code needs a connection." (`phoneCodeControls`); Back,
    Continue, Log out and Exit never are.
  - **A11y:** every field through v2 `Field` / `Select` or `FormRow`
    (label `for`, hint and error `aria-describedby`, `aria-required` with
    the visible mark). A failed Continue has one alert, the summary, which
    takes focus; per-field errors use the new optional `quietError` (v2
    `Field`/`Select`, `FormRow`: no `role="alert"`, still linked). The
    disabled phone and the read-only email are styled as such; owner type and payout method are native radios in
    44 px cards inside a `fieldset` with a `legend`, focus ring on the
    card; the timing line describes the payout group.
  - **Copy dropped as unbacked:** "a mismatch is the most common reason
    a listing is sent back"; "Same-day, to a Safaricom line", "M-Pesa
    arrives the same day, within the Safaricom daily limit", "Any bank in
    Kenya, 1 - 2 working days", "Bank transfers land in one to two
    working days"; "Receipts and payout statements go to this address"
    and "Where CRAL sends receipts and payout statements for the
    company"; "Where your earnings are sent" under the M-Pesa payout
    number, now "M-Pesa payouts go to your phone number above."
    (`merchantPayoutDestination` pays `users.phone`; owner item); "We cannot pay your
    earnings into someone else's account" and the company's "personal or
    third-party account" line (now the account-name rule); "so it matches
    your KRA records"; "Checked against the logbook" and the lede's
    logbook for fleets with no vehicles (drivers, premises, sales). The
    ✓ glyphs became the v2 check icon.

### Onboarding steps on v2 (Phase 7 M10c)

Split for size. **M10c1** (built): the vehicle step. **M10c2** (built):
Documents, Review, Done, the verify-email card, then deleting
`components/onboarding/styles.ts` and `primitives.tsx`. Plan
`docs/superpowers/plans/2026-12-10-m10c-onboarding-steps.md`.

M10c1, `steps/Vehicles.tsx` and `components/onboarding/PhotoUpload.tsx`
(props add `online`), rules in `lib/onboarding-view.ts`, classes in
`onboarding.css` (`m-ob-fleet`, `m-ob-photo`). Not from a canvas or
preview screen: v2 tokens.

- **Same calls and draft keys.** `POST /merchant/onboarding/vehicles`
  once the required fields are in (so photos can attach), a debounced
  `PATCH .../vehicles/:id` while typing and on Save, `DELETE
  .../vehicles/:id` on Cancel of a new vehicle and on Remove, `POST` and
  `DELETE /merchant/onboarding/documents` for photos, `GET
  .../documents/:id` for previews: all on `ASSIST_ALLOWED_ROUTES`.
  Photos already uploaded are kept when the step is revisited (previews
  come back from the server); a removed photo's blob URL is revoked.
- **The form** is the shared v2 `VehicleDetailsFields` (M10a2) through
  `detailsOf`/`detailsPatch` (the draft keys v1 patched, tested), inside
  the v2 `.m-form` grid (one column at 375 px), plus County, Pickup
  address, the driver or operator choice and the v2 `RateField`.
  `VehicleDetailsFields` gained optional make and model placeholders
  (Isuzu / FRR for a truck, Caterpillar / 320D for a machine; the
  default is unchanged). Its gate `vehicleFormMissing` is true exactly
  when v1's `requiredFilled` was falsy (fixture-tested over every type
  and blank field). Labels and errors are linked by the v2 fields.
- **Changes from v1:** Remove asks first in a Sheet ("Its photos and
  papers are removed too": `documents.vehicle_id` cascades) and waits for
  the server (v1 dropped the row at once and ignored a failed delete); a
  404 counts as removed; focus then moves to the add button. A photo's
  tile goes only once its delete succeeded (or 404), else it stays with
  an error; photo Remove is off offline. Save awaits a lazy create in
  flight (never a second `POST`) and keeps the new id before its `PATCH`.
  Errors show the API's words only for an explained 4xx, else a friendly
  line; typing clears a Save error. Field errors are quiet (`quietError`
  on the shared fields, `RateField` and `FormRow`): the summary is the
  one alert. A failed Save shows an error (v1 swallowed it); Save, Remove and the
  photo slots are off offline with a reason, Back and Cancel never;
  Continue is off with no vehicle and says "Add at least one vehicle to
  go on."; photo slots say "Photos can be added once the required
  details above are filled in." until the vehicle exists.
- **Copy:** the "What you earn" aside is gone, as on Add a vehicle
  (M10a2): the rate field shows the three shilling amounts and a link to
  the merchant terms for how CRAL's service fee works. Its "Only on
  completed bookings - never while a vehicle sits idle" and "Nothing is
  charged while the vehicle sits idle" lines are dropped. The fleet row
  joins its words with commas (v1: U+00B7), "Saving" has no U+2026 (the
  v2 button spinner), the fee's U+2212 minus is gone with the aside,
  captions read "Interior and dashboard", "Cab and dashboard", "Whole
  machine, side on", "Optional, any angle". The upper-case mono count
  and "+ ADD PHOTO" became sentence case. "/day" stays for trucks and
  machines (owner item: `daily_rate` is required).
- **Removed:** the M10a re-exports `components/onboarding/Combobox.tsx`
  and `RateField.tsx` (tests import `components/form/` now).
- **Still v1 after M10c1:** `onboarding/styles.ts` (`O`) and
  `primitives.tsx` were imported by `steps/Documents`, `Review`, `Done`
  and `VerifyEmailCard`, all moved in M10c2 (below).

M10c2, `steps/{Documents,Review,Done}.tsx` and
`components/onboarding/VerifyEmailCard.tsx` (props add `online`,
`assist`, `offers`, `submitError`), rules in `lib/onboarding-view.ts`
(`submitBlockers`, `docGroups`, `expiryError`, `docDeleteOutcome`,
`doneNext`), classes in `onboarding.css` (`m-ob-doc`, `m-ob-review`,
`m-ob-done`). Not from a canvas or preview screen: v2 tokens.

- **Same calls and payloads.** Documents: `POST
  /merchant/onboarding/documents` per file (owner kinds, or a vehicle
  kind with `vehicle_id`; a second file replaces the first server-side),
  `DELETE .../documents/:id` on Remove, `PATCH .../vehicles/:id` for the
  insurance expiry; all on `ASSIST_ALLOWED_ROUTES`. Review: the verify
  card's `/auth/otp/request` and `/auth/otp/verify` (purpose `signup`;
  not on the allowlist, so hidden under assist); the page syncs the
  draft, then `POST /merchant/onboarding/submit`. Landings unchanged
  (drivers-only `/drivers/new`, sells-only `/sales/new`, garage or parts
  `/premises/new`, `?kind=parts`), the cache set before navigate;
  `email_not_verified` flips back to the card.
- **Submit checks what the API checks, in its order.**
  `submitBlockers` mirrors `assertCompleteForSubmission`: email; Your
  details (`detailsBlockers`: names, ID, KRA, phone, phone verified,
  company fields, payout); at least one vehicle unless drivers-only,
  garage-only or sells-only; per vehicle county, truck type and payload,
  machine type, 3 photos, the three papers, the insurance expiry; the
  owner's papers (plus the three company kinds); the terms last. The test
  reads the API file and checks the order, then breaks each rule alone
  and every pair (the earlier wins). Review shows the first one in its
  one alert with a "Go to" button for its step (v1 checked only the
  email, phone and terms); Documents' Continue lists the step-4 ones.
  Under the API's instant compare a cover that runs out today already
  stops the submit, though the date field accepts today
  (`assertNotPast`): Review says "runs out today"; API follow-up in
  `redesign.md`.
- **Changes from v1:** document Remove waits for the server (v1 cleared
  it at once and ignored a failed delete); a 404 counts as removed,
  except under an assist, where the API also 404s a file the agent did
  not attach: the draft is reloaded and the row goes only if the file is
  gone, else it says it can't be removed in this assist session (the
  vehicle step's photo Remove does the same since M10c2). Draft changes
  after an upload or delete use the page's updater form (`DraftPatch`),
  so two finishing together both stay; only the latest expiry PATCH may
  show an error. Dates are UTC calendar days, as the API's; a card is
  complete only with cover running past today (the submit's rule). The
  Done button for spare parts alone goes to `/premises/new?kind=parts`;
  a server `email_not_verified` brings the card back and says "Verify
  your email first." in the alert.
  Upload, expiry-save, code and submit errors show the API's words for
  an explained 4xx only, else a friendly line (v1 ignored a failed
  expiry save). The terms toggle is a real checkbox with its label.
  Attach, Replace, Remove, the expiry date, the email code buttons and
  Submit are off offline with a reason; Back, Edit and Continue never.
  The submit error moved from the page (inline `style`) into Review's
  one alert. Two vehicles' paper buttons are named with the
  registration.
- **Copy:** dropped Review's "Usually within two working days" and
  "Nothing to pay to list - our fee applies only to completed bookings"
  (no review time is promised; listing fees and boosts exist), its
  "Everything we need is attached" whatever the state, Done's "We pick
  this up within two working days", "Document review - free", "add the
  verified badge once you're approved", its vehicle-only next steps for
  every offering, and the check glyph; U+00B7 and U+2026 gone. Done's
  "What happens next" is by offering (`doneNext`), each line backed by a
  real review and its notification: the account ("Your account is
  verified" or "need a change", `admin-merchants`), each vehicle ("{reg}
  is live", `admin-vehicles`), each driver ("can take bookings",
  `admin-drivers`), each garage or shop ("CRAL visited ... approved",
  `admin-outlets`), each car for sale ("CRAL checked the logbook and
  photos", `admin-sale-listings`). Tests ban "nothing to pay", "working
  days", "free to list", "no cut", "same-day", "verified badge", "%",
  deposit and commission.
- **Deleted:** `components/onboarding/styles.ts` and `primitives.tsx`
  (nothing in `apps/merchant` imports them; three comments that named
  them updated). Still v1, named: `portal/styles.ts` (`P`: AppHeader,
  Modal, Toast, AppLayout; the deferred M11 shell sweep) and
  `auth/styles.ts` with `auth/primitives.tsx` (`S`: AuthShell, SignIn,
  CreateAccount, ForgotPassword, ResetPassword; M10d).

### Auth pages on v2 (Phase 7 M10d)

Sign in (with the 2FA step), Create account (with the email code),
Forgot password, Reset password (and the agent invite) and the assist
landing, in a v2 `AuthShell`. Pages hold the state and calls; the views
are props-only in `components/auth/` (`SignInViews`,
`CreateAccountViews`, `PasswordViews`, `AssistView`, `AuthFields`:
`PasswordField`, `CodeField`, `RememberCheck`, `AuthNote`), classes in
`components/auth/auth.css` (`m-auth`). Rules in `lib/auth-view.ts`
(`explainedWords`, `signInErrorWords`, `twoFactorWords`,
`twoFactorErrorOutcome`, `createAccountErrorWords`, `resetLinkState`,
`resetErrorOutcome`, `revokedWords`, `assistWords`), tested in
`lib/__tests__/auth-view.test.ts`. Plan
`docs/superpowers/plans/2026-12-10-m10d-auth.md`. Not from a canvas or
preview screen: v2 tokens. The brand panel (`components/BrandPanel.tsx`)
keeps its own styles.

- **Same calls and payloads as v1.** `login(email, password, device,
  remember)`; a 2FA answer holds no token, only a challenge, finished by
  `completeTwoFactorChallenge(id, code, remember)`; a resend by text or
  email (`resendTwoFactorChallenge`) replaces the challenge id and clears
  the code; `two_factor_challenge_expired` clears the challenge and brings
  the password form back. `register(email, password, agent code)` then
  `forgetAgentCode`; `?offer=` kept by `rememberOffer`; the email code
  (`verifySignupOtp`, resend `requestOtp(..., "signup")`) then a sign-in
  with the password in state. Forgot always shows "sent" (the request
  error is swallowed). Reset only from `?token=`, checked first
  (`resetLinkState`); `reset_token_expired` goes to the expired view; an
  invite sends `accepted_terms_version`. Assist takes the token from the
  fragment into `sessionStorage` (`takeAssistTokenFromFragment`).
- **Words:** `account_locked` and `invalid_credentials` keep v1's merchant
  words over the API's; `account_exists` says sign in with the same
  account. Any other error shows the API's message only for an explained
  4xx (`ApiClientError`, status under 500, code not `unknown_error`), else
  a friendly line (v1 showed any `ApiClientError` message).
- **States:** buttons show v2's spinner while a call is in flight (a
  second submit is ignored); one alert per page (`role="alert"`, in the
  shell). Offline turns Sign in, Finish, Resend, Create, Verify, Send and
  Save off with a neutral line ("You're offline. Connect to the internet
  to go on."); Back to sign in, Register instead, Forgot password?,
  Change, Start over and Try another email never. "Keep me signed in" is
  a real checkbox (v1: a pressed button). Show / Hide sits in the
  password box. Labels are linked; `autoComplete` values kept (`email`,
  `current-password`, `new-password`); the code boxes are v1's shared
  `CodeInput` (`one-time-code` on the first box, `inputMode="numeric"`).
  Targets 44 px.
- **After the Fable review:** the form is first in the DOM (the brand
  panel goes left on a wide screen by CSS `order`), so a phone and the tab
  order reach it first. A view shown after a step change (the 2FA step,
  back from it, Confirm your email, Check your email, reset done or
  expired, Couldn't check this link) moves focus to its heading. The
  reset link check says "expired" only on an API 4xx; a network failure
  or 5xx shows "Couldn't check this link" with Try again, and offline the
  check waits for the connection (`resetCheckFailure`, `resetLinkState`).
  Forgot shows "sent" for any API answer, a 4xx included, and stays on
  the form with a retry line only when the request never reached CRAL
  (`forgotOutcome`; same payload). Resend is off while a code is being
  checked. A lock says "Try again in 15 minutes" (`LOCKOUT_MINUTES`).
  The shared `CodeInput` boxes take the v2 tokens in `auth.css` (scoped
  `!important` over its inline styles, with a focus ring and outline).
- **Copy:** the "Continue with Google" button and OR rule are gone (never
  connected; `identity-auth.md`). The brand panel's "No sign-up fee /
  Nothing is charged while you're not working. We only earn when you do."
  is now "Free to sign up / Creating your account costs nothing." (a sale
  listing fee and boosts exist). The assist landing's "Assist links work
  once, in the tab they open in, for one hour" is now "An assist link
  works for one hour." (a 1-hour bearer token, `ASSIST_TTL_SECONDS`, with
  no single-use check). Forgot's "Instructions sent to {email}" is now
  "Sent to {email} if it has a CRAL account" (the API never says).
  Upper-case mono labels became sentence case; U+2026 ("Signing in...",
  "Checking your link...") and the panel's U+00B7 are gone.
- **Deleted:** `components/auth/styles.ts` and `primitives.tsx` (nothing
  imports them). The unused `PhoneInput` moved to
  `components/auth/PhoneInput.tsx` (`identity-auth.md` keeps it).

## Notifications

Contract `openapi/merchant-notifications.yaml`; code
`modules/notifications/`, `lib/notifications.ts`,
`jobs/notification-delivery.ts`, `pages/Notification*`.

- **In-app always, plus SMS and email per preference.** `payout` and
  `review` always text (the design locks those toggles). SMS also needs
  `users.phone_verified`. Quiet hours were removed.
- **Two taxonomies.** `category` (booking / payout / review / expiry /
  return / rating) drives preferences; `kind` (hire / money / doc / rate)
  drives the feed's filter pills and icon. booking/return -> hire, payout
  -> money, review/expiry -> doc, rating -> rate. `NOTIFICATION_KIND`
  lives in the API's `lib/notifications.ts` only; since M9b the merchant
  feed draws each kind as a v2 icon and word from `kind`
  (`lib/notifications-view.ts#kindIcon`, a default for an unknown kind).
  `rating` is a real category the design's alerts matrix lacks (default
  email on, SMS off); the design's `tips` row is omitted (nothing
  generates it).
- **`notify(trx, {...})` writes the in-app row inside the event's own
  transaction**; SMS/email go through a BullMQ worker enqueued **after
  commit**, so a failed send never rolls back the notification. `notify`
  takes exactly one of `merchantId` / `userId` (renters get their own
  feed, `customer-portal.md`).
- **Delivery is per-channel idempotent**:
  `notifications.sms_sent_at`/`email_sent_at` are set as each channel goes
  out and `deliverNotification` skips a channel already sent. BullMQ
  redelivers a stalled job after any ungraceful restart, and a real text
  landing twice is worse than a no-op second pass.
- **90-day retention is enforced** by the daily 10:00 Nairobi sweep
  (`runDailyReminderSweep`), which also runs the insurance-expiry
  generator (`runExpiryNotificationSweep`), account deletion and the
  idempotency purge. `npm run reminders:sweep -w apps/api` runs it once
  and reports each part.
- The feed (`/notifications`) is in the nav with the **unread count** as
  its badge (`useNotificationUnread`, `["notifications-unread"]`).

## Handover and reports (merchant side)

- **The handover modal asks for nothing** but the code on pickup: no
  odometer, fuel or condition photos, just handover tips. The API still
  accepts those fields.
- **"Report an issue" is gone from the merchant UI**; issues go to
  `support@cral.co.ke`. The reports API is untouched.

## Code anchors

- Profile: `modules/merchant/service.ts#getProfile` / `#patchProfile` (audit-logged in-trx; a phone change goes through `setUserPhone`); change requests applied by `reviewProfileChange`. `GET /merchant/profile` embeds `payout` (same shape as `GET|PUT /merchant/payout-settings`: `payout_same`, `payout_detail`, `payout.mpesa_number`). Bank fields: `bank_name`, `bank_branch`, `bank_account_name`, `bank_account_number`. Statement download: `GET /merchant/payouts/statement?month=`.
- Documents: kinds in `DocumentKind` + both upload schemas; `OWNER_DOC_KINDS`; `serializeState.owner_docs`; uploads via `POST /merchant/onboarding/documents`. Vehicle docs re-upload via `uploadVehicleDocument` bumps `action`/`rejected` back to `review`.
- Vehicles: `EditVehicleDetailsSchema` / `updateVehicleDetails`; RateField segmented control `List price / What I keep`.
- Page titles: `apps/merchant/src/lib/use-page-title.ts` (`usePageTitle("<page>")`).
- Dashboard: `buildSummary` sits on `payoutPosition`, so `next_payout` (payouts) equals `awaiting_payout` (dashboard); `hire_days` is the week's share. Today (M1) replaced the dashboard page and `MerchantStatusCard`. The company/ratings chips live in `ProfileMenu`.
- Notification generators today: `submitVehicle`, `completeHandover` (return), `cutPayoutRun`, `settleDisbursement`, booking events (both sides), Ops review decisions, the `vehicles.insurance_expiry` sweep. `notify` mirrors `writeAuditEntry`'s shape. Stalled-job redelivery happens on any ungraceful restart (`tsx watch` reload, crash, redeploy), independent of `attempts`.
