# Ops console (`apps/admin`)

Read before touching anything under `/admin/*`, `apps/admin`, vehicle or
merchant review, team, communications or Ops payouts. Plans:
`docs/plans/admin-phase-3.md`, `admin-merchants-vehicle-review.md`,
`admin-review-checklist.md`, `admin-communications.md`.

## Identity and access

- **A separate identity store**: `admin_users` / `admin_sessions` /
  `admin_login_challenges`, not `users`/`sessions`. Spec §8 gives Ops a
  separate cookie domain, a 10-minute access token, an
  8-hour absolute cap and a 20-minute idle timeout, none of which the
  public path has; separate tables mean a public-login compromise can't
  reach Ops and `authenticate()` never branches on audience.
- **Roles** are their own closed set: `admin_reviewer` / `admin_finance` /
  `admin_support` / `admin_sales` / `admin_super` (labelled Compliance
  reviewer / Finance / Support / Sales agent / Owner), plus per-admin queues (`drivers`, `renters`,
  `bookings`, `services`, …).
- **`aud: "ops"` tokens sign with `JWT_ADMIN_SECRET`**, a different key
  from the public one (`lib/jwt.ts#signAdminAccessToken` /
  `#verifyAdminAccessToken`, pinned to `aud` + HS256). A leak of one
  audience's key must not mint the other's.
- **`middleware/require-admin.ts` gates every `/admin/*` route**: the ops
  token **plus a live `admin_sessions` row**, the idle and absolute
  clocks, and `role`/`queue` where asked. `admin_super` clears every role
  and queue check. It bumps `last_seen_at`. Mount it **before**
  `requireIdempotencyKey()`.
- **Sign-in is email and password only** (owner's call, 2026-12-24, on
  production too). `POST /admin/auth/login` returns the token pair;
  `/admin/auth/2fa` and the texted code are gone. This deviates from spec
  §8's mandatory second factor. The owner was told the cost: one guessed,
  stolen or reused staff password is enough to get in. What is left is the
  rate limit (10 tries per email in 15 minutes), the 8-hour and 20-minute
  clocks and the `admin.login` audit row. `admin_login_challenges` stays
  in the database, unused, so the step can come back without a migration.
  An idle session's error code is still `idle_timeout_2fa_required`.
- **The sign-in page is on v2** (Phase 7 O4b, 2026-12-10): one step, v1's
  session and landing (`/`; it keeps no "return to" path). It never says
  which of email and password was wrong. When the API refuses a refresh,
  `lib/signed-out.ts` keeps the reason in memory (never stored, never
  waited on) so the page can say "You were signed out after 20 minutes
  idle." Pressing Sign out shows none of that (`markSigningOut`).
- The session pair lives in `sessionStorage` (shared Ops machines), no
  "keep me signed in".
- **The first admin** comes from `npm run admin:create -w apps/api --
  <email> <phone> <role> "<Name>" [queue,queue]` (prints a generated
  password once). Everyone after that is added in Settings -> Team.
  Contract `openapi/admin-identity.yaml`.

## Console conventions

- **Drawn light** (`#FAFBFC`/white), as every admin canvas screen is. The
  `ops` dark palette in `tokens.ts` is unused and carries a note pointing
  here; a dark console would be a redraw, not a swap.
- Follows the merchant portal's conventions: self-hosted fonts, canvas
  values inlined in `components/console/styles.ts`, `--r-sm/--r/--r-lg`,
  error boundaries, `usePageTitle` (suffix "CRAL Ops").
- **The menu is flat** (2026-12-17, replaced R6's six folding groups,
  `components/console/ops-menu.ts`, drawn by `SideNav`): main rows
  Dashboard, Review, Bookings, Services, Payouts, Merchants, Renters, one
  click each; a "More" label over Garage jobs and parts, Parts orders, My
  merchants and Comms (one row: the page's own tabs hold Templates and
  Logs); Settings pinned in the foot. Rail collapse and the narrow-screen
  drawer stay.
  - **The menu is black** (owner's call, 2026-12-24): `#0A0A0B` with neutral
    greys, so the two portals tell apart at a glance. The merchant portal
    takes the navy (`#0F1420`) this menu had until then. The `ink` token
    (`#0B0F1A`) was not used: beside `#0F1420` it reads as the same navy.
    Text is 5.8:1 or better, white on the red count 5.1:1 (`#D81E32`), the
    focus ring 3.7:1 or better.
  - **Each role's first job is the first row after Dashboard**, because
    each person sees only what they open: Review for a reviewer, Bookings
    for support, Payouts for Finance. A sales agent's My merchants (its
    whole console) moves up into main (`PROMOTED`).
  - **Review is one row** with the review queues' total on it. A click goes
    to the first queue (menu order) with work waiting (`reviewTarget`) and
    unfolds the five queues (Vehicles, Drivers, Outlets, Car sales, Parts)
    under it with their own counts; a chevron folds them without moving.
  - **Counts** all come from `GET /admin/inbox` (`navCounts`): the red total
    on Dashboard; each row's own queues on Review, its queues, Services,
    Payouts, Renters, Garage jobs, Parts orders and My merchants. Merchants
    carries none (its waiting work is the same vehicles and drivers).
  - **Scoped by role and queue.** Each link carries the role and queue its
    page's API route requires (`requireAdmin({ role, queue })`), checked by
    `canOpenOps`, so a narrow role never sees a link that answers 403; the
    Review row is dropped when no queue under it is open. `admin_super`
    sees everything. A test pins each Inbox queue's access, and its count,
    to its menu row.
  - **Only built screens show** (`built` flag). Disputes and Invoicing
    come later; their routes still resolve to `Placeholder` so a direct
    URL doesn't 404.
  - "Add merchant" is the button inside My merchants (spec 5.3), no longer
    a nav item.
  - `OPS_MENU` keeps its `{ id, links }[]` shape (`main`, `review`, `more`)
    because `lib/payouts-view.ts#pageLink` reads links from it.
- **Dashboard at `/`** (2026-12-17, replaces the Inbox page; owner's brief):
  every role lands on it (`firstPage`), a sales agent included (its paths
  are `/`, `/my-merchants`, `/notifications`, `/profile`). `/inbox` and
  `/dashboard` redirect to `/`. Not from a canvas (none exists); built in
  Booking detail's card idiom and flagged. No images: every element is a
  count, a name, a time or money.
  - **Layout** (redesigned 2026-12-18 on the owner's ask, replacing the
    brief's PR A layout before it shipped): a greeting with the date, then
    up to four tiles, then Money in beside Needs you, then Bookings beside
    This week so far, then the short lists packed into columns. Under
    1100 px Needs you comes before the charts; under 900 the lists do too
    (Needs you, the lists from Overdue and Due, then the charts) and the
    tiles run two across under the Waiting on you tile. The date sits under
    the greeting only where the masthead's clock is hidden (1100 and down). Lists show 4 overdue, 4 due,
    Payout runs 3, Flagged 2, Sign-ups 3; Overdue, Flagged and Sign-ups are
    left out when empty. Colours come from the admin Tailwind theme.
  - **Tiles**: Waiting on you, Bookings requested, Bookings confirmed and
    Taken by M-Pesa this week; the fee or Service requests fill a free
    slot. Each has a percentage change (the one place green and red mark
    change; elsewhere it is plain ink) and a trace of full days only.
  - **Needs you**: one row per queue with work waiting, from
    `GET /admin/inbox` (rules in `lib/needs-view.ts`), longest wait first;
    each row opens the queue's waiting view. The "Oldest" line turns amber
    from 2 days and red from 7 (`AGE_AMBER_DAYS`, `AGE_RED_DAYS`,
    `ageBand`), always with a glyph and the words: a screen cue for Ops,
    **not a promise** to anyone and not an SLA. A reviewer with no queues
    and no sections reads "Nothing assigned yet".
  - **`GET /admin/dashboard`** (contract `openapi/admin-dashboard.yaml`,
    module `admin-dashboard`): read-only, no audit row, computed per
    request from existing tables (no dashboard table, no cache). Each
    section is present only when the viewer can open its pages, and is
    never queried otherwise: `bookings` (support + bookings queue),
    `services` (services queue), `money` (Finance), `signups.merchants`
    and `signups.renters` (reviewer + that queue).
  - **Periods** are Nairobi days (the merchant dashboard's `nairobiDay` /
    `nairobiWeek`, now exported): today so far, all of yesterday,
    this week (from Monday) so far, all of last week, and last week up to
    this same point. The page compares this week **only with last week at
    the same point** (`last_week_so_far`), never a part-week with a whole
    one. Today's and yesterday's counts, and payouts cut and sent, are in
    the answer but not on the page (the owner removed the Today card).
  - **Where each figure comes from**: requested = `bookings.created_at`;
    returned = `returned_at`; confirmed, picked up and cancelled = the
    `audit_log` rows their services already write (`booking.confirmed` and
    `booking.quote_accepted`; `booking.activated`; `booking.cancelled`,
    `booking.cancelled_by_hirer`, `booking.withdrawn`), counted behind the
    Ops token only, never returned as rows; an index on
    `audit_log (action, created_at)` keeps that off a full scan. An audit
    row counts only while its booking still exists. Services:
    created, and `completed` by `decided_at`. Money taken = successful
    `payment_requests` of every kind, dated by `created_at` (the row keeps
    no paid time and nothing maintains its `updated_at`; only a payment
    across midnight can land a day early). CRAL's fee = commission on
    hires whose payment succeeded, in shillings, never a percentage; garage
    and parts fees are **not in it yet**. Payouts cut = runs created, sent
    = `paid_at`, each with its net.
  - **Lists**: pickups and returns in two cards, Overdue (in red) and Due
    in the next 24 hours, the API sending up to 8 of each so a backlog
    never hides what is coming (Booking detail's rule: a
    `confirmed` booking past pickup whose hire window is still open; an
    `active` one past drop-off, not returned), each opening `/bookings/:id`;
    bookings flagged for follow-up with the reason; merchants who signed up
    today and aren't approved (submitted first) and renters whose account
    opened today with an identity paper waiting; payout runs `scheduled` or
    `failed` (the Payouts queue's own rule), failed first.
  - **Charts** (`components/console/dashboard/Charts.tsx`, plain SVG, no
    charting dependency): takings per day with CRAL's fee on hires drawn
    inside each bar, and bookings requested and confirmed per day, over 7,
    14 or 30 days (`?days=`, default 14). Today is drawn faint: it is still
    running. A payout run whose day has passed reads "Was due 12 Oct".
  - **`seed:dashboard`** fills three weeks of invented activity for a local
    database only: it refuses production, any database but `cral_dev` or
    `cral_test`, a remote host, and a checkout under `/srv/cral/`.
  - **Errors**: one banner ("Some of this page didn't load.", one Try
    again) when either call fails; whatever loaded stays on screen, and a
    period that fails to load leaves the last one up with its own button
    pressed. Offline the period buttons and Refresh are off; a page opened
    offline says what didn't load rather than showing loading blocks (read
    loading from what is on hand, not `isLoading`: it is false for a paused
    call). Checked in a browser 2026-12-20 at 1280 and 360.
  - No polling: it reads on open, on window focus and on Refresh.
- **Inbox counts** (Phase 7 O1, 2026-12-10; the Inbox *page* was removed
  2026-12-17, the endpoint stays and feeds the Dashboard's Needs you list
  and the menu's counts): `GET /admin/inbox` (contract `openapi/admin-inbox.yaml`, module
  `admin-inbox`) returns `{ data: [{ key, count, oldest_at }], total }`:
  counts and one time per queue, no names, phones, refs or amounts.
  Read-only, no audit row.
  - **One access table** for the API and the console:
    `packages/types/src/ops-access.ts` (`AdminRole`, `canOpenOps`,
    `INBOX_QUEUES`). The API filters the queues by role and queue
    *before* counting, so a queue the admin can't open is never queried.
    The menu's `canOpen` delegates to the same check, and a test pins each
    queue's access to its menu link.
  - **Queues** (each its module's own "open" rule, exported as a SQL
    count, never re-derived): vehicles, drivers, outlets, car sales and
    parts waiting on review; renters pending (`countPending`, the
    queue's `statusOf` in SQL); service requests requested, quoted or
    accepted; garage jobs and parts orders with a problem; payout runs
    scheduled or failed; merchants with something waiting; a sales
    agent's merchants still onboarding (the owner sees every agent's,
    as "Agent sign-ups still onboarding").
  - **Review sub-page queues** (O2e, 2026-12-10): car sale reports `open`,
    `admin_reviewer` + `sales`; parts reports `open`, `admin_reviewer` +
    `parts`. Each count is exported beside its list
    (`countOpenSaleReports`, `countOpenPartsReports`) and reads the list's
    own status map, so the count, the list total and the rows can't
    drift. Each report row counts (several on one listing count
    separately). Both are in the total. They open `/sales/reports` and
    `/parts/reports`, sub-pages that share their parent menu link's
    access (a test pins them to `/sales` and `/parts`). Both pages also
    re-read the Inbox after a decision made in the list (no page change
    to trigger it); that is a refetch on the admin's own action, not
    polling. A third, disputed car sales, went with the disputes
    themselves (owner, 2026-12-10, `car-sales.md`).
  - **The total** leaves out merchants (the same vehicles and drivers
    again) and, for the owner, agent sign-ups (the agents' work). It
    sits on the Dashboard menu row; every other row's count comes from the
    same answer. Decided 2026-12-10 (O1 review): the merchants row stays
    outside the total even for its one unique item, an approved
    merchant's re-uploaded account paper, so the Inbox badge can read 0
    while the Merchants row shows N.
  - **Rows open the queue's waiting view**: Renters reads `?filter=`, so
    its row opens `/renters?filter=pending`. Merchants has no waiting
    filter (the list is sorted most-waiting-first), so its row opens the
    plain list. The other queues open on their waiting view by default.
  - **No polling**: every admin call bumps the session's idle clock, so
    a poll would keep an idle console signed in. It refreshes on window
    focus, once 30 s old on a page change, and always when the Dashboard
    opens.
  - Not in the Inbox yet: Bookings (no "waiting" state), Disputes and
    Invoicing (not built). The O2 promise of parts reviews in the Inbox
    (O2e) is **not built, owner to confirm** (2026-12-10): nothing waits
    on Ops there. Parts reviews go live on submit (states only
    `visible`/`removed`), so a queue would need a seen marker (schema and
    contract). The preview's "Recent" table was dropped (no endpoint, and it
    would show names, phones and amounts).
  - `/inbox` and `/dashboard` redirect to `/` (the Dashboard).
- **Ctrl-K search** (R6): `GET /admin/search?q=` (contract
  `openapi/admin-search.yaml`, module `admin-search`) finds a booking by
  its car's `H-` ref or its own `CB-` ref, a car for sale by `S-`, a
  person (a renter: someone with identity papers on file) or merchant by
  phone in any Kenyan spelling, or by name. Any admin may call it; each
  kind comes back only when the admin can open its page (same role and
  queue as the page's route), at most five per kind, no paging. Read-only,
  no audit row. The Search button and Ctrl-K show only for someone who can
  open at least one kind (`canSearch`), so finance and sales agents don't
  get a box that can never find anything. Old `CRAL-V-` refs aren't
  searchable.
- **Lookups open in a side panel, reviews keep a full page** (spec 5.3):
  a booking, merchant or person from search opens the v2 `SidePanel` over
  the current list (what search knows, plus "Open full page"); a listing
  or car for sale goes straight to its review page.
- **Staff notifications and the bell** (2026-12-17): `admin_notifications`
  (`anf_`, migration `20261217120000`): `admin_id`, `kind`, `title`,
  `body`, `href` (a Portal path), `read_at`, indexed on
  `(admin_id, read_at, created_at)`. In-app only: never emailed or texted.
  - **Written in the event's own transaction** by the service that owns
    it, through `lib/admin-notifications.ts#notifyAdmins`, which fans out
    to the active admins whose role and queue open the linked page
    (`ADMIN_NOTIFICATION_ACCESS` in `ops-access.ts`, checked by
    `canOpenOps`; the Inbox queues' own access where one exists), never to
    everyone. Kinds: booking requested (customer-bookings), cancelled by
    the owner or the renter or withdrawn, flagged for follow-up (not to the
    flagger; clearing a flag says nothing); pickup or return overdue;
    renter identity paper uploaded; merchant onboarding submitted; service
    request created; payout run cut (`cutPayoutRun`); payout failed
    (`settleDisbursement`). No rule of those services is copied.
  - **Overdue handovers**: no sweep found them before, so the quarter-hourly
    booking-expiry worker now also runs `notifyOverdueHandovers` (Booking
    detail's overdue rule), saying each booking and kind once (`once`:
    skips an admin who already has that kind for that `href`).
  - **Endpoints** (contract `openapi/admin-notifications.yaml`, module
    `admin-notifications`): the list (cursor paged on `encodeCursor`, unread
    first then newest, `status=unread`, `q`), the unread count, mark one
    read, mark all read. Each touches only the caller's rows (someone
    else's id is a 404). A mark that changes something writes an audit row
    in the same transaction (`admin_notification.read`, `.read_all`); no
    Idempotency-Key (no money moves).
  - **The bell polls** the unread count every 30 seconds while the tab is
    visible (the Bookings list's new-count cadence). That endpoint uses
    `requireAdmin({ touch: false })`: every check runs but `last_seen_at`
    is left alone, so an open, idle console still signs out after 20
    minutes. This is the one route that doesn't count as activity.
  - The popover shows the latest ten, unread first, and links to
    `/notifications` (DataTable: All and Unread tabs, search, Mark all
    read). A row opens through `/notifications/:id/open`, which marks it
    read and replaces itself with the linked page.
- The Ops login and the payouts screens aren't from a canvas file (none
  exists); built in the console's own idiom and flagged.
- **On a phone everything you tap is 44px (2026-12-30).** Under 900px one
  rule in `index.css` (`.pt-main button`) sets page buttons, and the
  shared pieces carry their own `max-[899px]` sizes: the menu, the top
  bar, filter chips and the calendar. Desktop sizes are unchanged. New
  links that act as buttons need the class themselves.

## Two gates: the account and each car

Approving the merchant and approving a car are **separate decisions**
("Approving a vehicle does not verify the business").

- **Account approval** happens on the merchant file:
  `POST /admin/merchants/{id}/documents/{kind}/decision`, then
  `POST /admin/merchants/{id}/approve`, which sets
  `merchants.approved_at`, notifies the merchant and lights the Verified
  chip. `.../reopen` reverses it and tells the merchant nothing; `.../request-changes` sets
  `review_changes_requested_at` + `review_note` (badge
  `changes_requested`, cleared on approve). There is **no business-level
  reject**: that's account suspension, its own slice. Required account
  documents are `merchant_approval.required_document_kinds`
  (`national_id`, `kra_pin`, plus for a company
  `certificate_of_incorporation`, `company_kra_pin`, `cr12`).
- **A car can't go live for an unverified merchant**: approve is 422
  `merchant_not_approved` until the account is approved, then needs the
  three car documents (`logbook`, `comprehensive_insurance`,
  `tracker_certificate`, from `vehicle_review.required_document_kinds`)
  accepted (422 `documents_not_all_accepted`). Insurance may be
  comprehensive or third party (2026-12-10): checklist item `ins_comp`
  kept its id and now asks only that the paper is motor insurance
  (migration `20261215090000`, which also re-opened answers flagged under
  the old rule). The case shows the account
  documents read-only, or links to the merchant file.
- Driver approval is a third gate (`drivers.md`).
- **Wording follows `owner_type`**: an individual is an "account", a
  company a "business" (`entityWord` in `console/status.ts` and
  `admin-merchants/service.ts`): "Approve account", "✓ Account verified",
  "Consistency and payout" vs "The business as a whole".
- The gates prompt each other: a car whose business isn't verified offers
  "Review the business" (`?from=<vehicle>`), the approved file offers the
  way back, and a decision offers `next_case` / `merchant_next_case`.

## Review checklists (checklist-first)

`lib/review-checklist.ts`. One checklist per vehicle case and one per
merchant approval. Item definitions live in `platform_settings`
(`vehicle_review.checklist` / `merchant_approval.checklist`); answers in
`vehicle_review_checks` / `merchant_review_checks` (`(entity_id,
item_id)` PK, `result` pending | pass | flag). `applies_when` (`company` /
`chauffeured` / `rate_over:<cents>`) filters items per case. Each item
carries a `document` it sits under (or none, for the account-wide
section).

- **Every item must be answered before any decision.** Approve, request
  changes and reject all return 422 `checklist_incomplete` until then;
  approve also needs zero flags (422 `checklist_flagged`). `severity` is
  stored but no longer read. `ChecklistBlock` carries `outstanding` +
  `complete`; items carry `skipped`.
- **A document's state follows its checklist**: every item under it
  passed -> `ok` (a silent accept, audit `after.via = "checklist"`); an
  `ok` document whose items stop being all-pass -> back to `pending`.
  Document decisions are `accept` / `reject` ("Ask for a new upload") /
  `reset` ("Undo", clears its answers). A manual accept needs that
  document's checklist passed.
- **Derived, never stored**: an answer older than its document's upload
  (`documents.created_at`; a re-upload deletes + inserts) reads `pending`
  again, and items under a `rejected` document are `skipped`. A document
  with no applicable items counts as one open check until accepted by
  hand (`undecidedUncheckedDocs`).
- **Flags build the note**: `checklist.suggested_note.{changes,reject}`
  pre-fills the request-changes / reject modal; `REASON_TEMPLATES` remain
  as quick-adds. The decision's `audit_log` `after` carries a checklist
  snapshot. `POST /admin/{vehicles,merchants}/{id}/checklist { item_id,
  result, note? }` sets one answer (idempotent upsert).
- **Working a case claims it**: answering a check or deciding a document
  on a `pending` or unassigned case assigns it and moves it to `review`
  ("With you"). It never takes a case from another reviewer; "Assign to
  me" does. All answered, nothing decided -> **Ready to decide**.
- **UI** (`apps/admin/src/components/console/review/`): sections fold
  when complete, a decided section shows a chip + "Change" menu, decisions
  live in a sticky dock that shows progress until the checklist is done,
  "Open scan" puts a document beside its checklist. Deliberately departs
  from the canvas (the owner asked for a better review UI), in console
  tokens.
- **The review kit is on v2** (Phase 7 O2a, 2026-12-10): `ChecklistRow`,
  `ReviewSection`, `Progress` (strip, dock, `NextStep`, `Toast`),
  `Activity` and the confirm sheets (`ApproveModal`, `ReasonModal`,
  `UploadRequestModal`, now the v2 `Sheet`) keep their exports and props;
  the scan viewer keeps its own full-size dialog on `useDialog`. Classes
  `ops-*` in `apps/admin/src/index.css`, not from a canvas or preview
  screen.
  Rules in `lib/review-view.ts` (tested): the API's words only for an
  explained 4xx (`explainedWords`), plain fallback otherwise; after any
  failed action the case and queue are re-read (a 409 shows the new
  status); every decision, answer, assign and document decision is off
  offline and while any action on the page is on its way (wider than v1,
  on purpose; the scan viewer and the way back stay usable); one
  `role="alert"` line per page. `money()` now dashes only a missing amount.
- **The six Review lists are on v2** (Phase 7 O2b, 2026-12-10): one frame,
  `components/console/review/QueueList.tsx`, rules in
  `lib/queue-view.ts` (tested). Same calls and params as v1 plus the
  endpoint's own `cursor` for "Show more" (Renters included, so it no
  longer stops at 25 under a total of all). The count line prints the
  API's `total` only as "Showing N of T" while more pages exist; the
  vehicle list says "newest first" (the API's order), reads "With a
  reviewer" unless the case is yours, shows bucket counts only without
  "Only mine", and its overdue line counts only the rows shown. v1's
  "Merchants get an SMS when we run late" is gone: nothing sends one.
  The Queue files keep the `*_STATUS` and `S` exports v1 pages import
  until O2c / O2d / Orders. Review next opens the longest-waiting open case
  shown (none in a decided bucket); the overdue line skips decided cases;
  an unknown `?bucket=` opens on Needs review.
- **Review lists hold submitted rows only** (O2b, API): the drivers,
  outlets and sale-listings lists, their `total` and their Inbox counts
  now filter `whereNotNull("submitted_at")`, as parts already did. A row
  with no `submitted_at` sorts nowhere under the cursor, so it was counted
  but never reachable by "Show more"; no app path leaves draft without
  setting it (submit sets it; pause, withdraw, sold and decisions start
  from a submitted row; draft sale listings are deleted, not withdrawn),
  so no real row drops out. Pinned per module by an API test.
- **Confirm before every approve** (orchestrator decision on the O2 plan,
  2026-12-10): vehicles and merchants already confirm; drivers, outlets,
  sale listings and parts get a confirm sheet with the item's name and
  ref in O2c / O2c2 / O2d. Client only, no payload change. **Built for
  drivers and outlets (O2c)**: neither has a plated ref, so the sheet
  names the driver or premises and the merchant; the approve body is
  still `{ action: "approve" }`. **Built for parts (O2c2)**: the sheet
  names the product, its price and the seller's count toward the first
  20; the body is still `{ action: "approve" }`. **Built for sale
  listings (O2d)**: the sheet names the car and its `S-` ref, the photos
  on file and the asking price (the API's figure); the body is still
  `{ action: "approve" }`.
- **Driver, outlet and renter files are on v2** (Phase 7 O2c,
  2026-12-10): `pages/drivers/Case.tsx`, `pages/outlets/Case.tsx`,
  `pages/RenterFile.tsx`, sharing `components/console/review/CaseParts.tsx`
  (load states, stale line, `DocLineRow`, `StatusChip`; drivers and
  outlets also use its sticky `ActionDock`, which holds their one
  `role="alert"`; the renter file has no dock and its one alert sits
  above the documents); rules in
  `lib/review-cases.ts` (tested), each v1's rule unchanged. Same calls,
  payloads and query keys; the outlet visit record still sends
  `visited_on` / `visited_by` with the pass, and a flag clears it. A
  failed renter document decision now shows (it was silent); failures
  re-read the case and list. Checklist answers (outlets, and the vehicle
  case since this PR) lock with everything else while any save is in
  flight, so two saves can't land out of order. Not from a canvas or
  preview screen.
- **Parts case, reports and reviews are on v2** (Phase 7 O2c2,
  2026-12-10): `pages/parts/{Case,Reports,ReviewsAdmin}.tsx`, the case in
  the outlet case's idiom (`ActionDock` holds its one alert), the two
  lists with props-only items (`components/console/review/PartsItems.tsx`)
  and one alert region each; take down and the seller pause are a v2
  note sheet (`NoteModal`), lifting the pause stays one click. Rules in
  `lib/review-cases.ts` (tested). Same calls, arguments and query keys.
  A failed review removal now shows (it was silent); every failure shows
  the API's words only for an explained 4xx and re-reads. The commission
  stays on the case in shillings, Ops only. Both lists still read one
  page of 100 (v1's call); the count says "Showing 100 of N" (reports)
  or "Showing the first 100" (reviews) instead of v1's bare total.
  `PRODUCT_STATUS` is deleted from `parts/Queue` (no importer left); its
  `S` went with it in O3c.
- **Car sales case and reports are on v2** (Phase 7 O2d, 2026-12-10; its
  Viewings page was removed the same day): `pages/sales/{Case,Reports}.tsx`, the case in the
  parts case's idiom (`ActionDock` holds its one alert; the sale ref is a
  `Plate`, the registration text; the logbook is shown for a person to
  compare, nothing says it matched), the lists with props-only items
  (`components/console/review/SalesItems.tsx`), one alert on Reports.
  Rules in `lib/review-cases.ts` (tested). Same
  calls, arguments, query keys and `Idempotency-Key`s. Every failure shows
  the API's words only for an explained 4xx and re-reads; everything is
  off offline and while anything is pending. Both lists still read one
  page of 100 (v1's call). The sale-record decision call is unchanged.
- **Car sales disputes and money are on v2** (Phase 7 O2d2, 2026-12-10):
  `pages/sales/{Disputes,Money}.tsx` with props-only items
  (`SaleRecordItem`, `InvoiceItem` in `review/SalesItems.tsx`) and one
  alert each; inline notes as in v1. Same calls, arguments, query keys,
  invoices cursor and waive `Idempotency-Key`;
  `POST /admin/sale-records/:id/decide` sends one too (2026-12-10).
  Waive is shown to the owner only (`canWaive`; the API enforces
  `admin_super`) and only on an unpaid invoice. Every figure is the API's
  (each amount, the summary's counts and totals), formatted, never summed
  on the client. Money names each invoice's kind from the API and says
  Open holds every unpaid listing fee and boost, and any not-yet-due sale
  fee raised before CRAL dropped it (`car-sales.md`). Phones on a disputed
  sale exactly as v1 (the API sends them only then). `SALE_STATUS` and
  `S` are deleted from `sales/Queue`.
- **Ops Bookings is on v2** (Phase 7 O3a, 2026-12-10; the Orders group's
  plan is `docs/superpowers/plans/2026-12-10-o3-orders.md`): `/bookings`
  through the shared list frame and `/bookings/:id` read only, as v1. Same
  calls and keys, plus the list's cursor for "Show more"; Declined,
  Expired and Cancelled filters added (orchestrator decision; the API
  already takes them). Money is the API's own `gross`, `commission`
  (shillings, Ops only) and `merchant_net` with cents, never summed and
  never a percentage; no deposit (the admin booking API has none).
  Labelled by status: the API rewrites the commission and the owner's
  share on close (decline, expiry and an owner's cancel before pick-up set
  both to 0; an owner's late cancel writes the late-fee split; a renter's
  cancel keeps the booked figures), so a declined, expired or cancelled
  booking reads "Gross, as booked", "Commission on record" and "Owner's
  share on record", with "A closed booking shows what it records after
  closing.", and never "Owner nets" or "Paid" (the API sends no refund,
  so the page says refunds aren't shown).
- **Ops Services (towing) is on v2** (Phase 7 O3a2, 2026-12-10):
  `/services` through the shared list frame, `/services/:id` in the
  review cases' idiom. Same calls, bodies and keys as v1 plus the list's
  cursor; "Open" sends no `status` (the API's default is the open set and
  it has no `open` value). Quote, decline and complete each ask first in a
  sheet (orchestrator decision, client only); the quote sheet shows the
  cents actually sent (`Math.round(Number(amount) * 100)`, v1's body byte
  for byte), and a blank amount reads "Subject to discussion". Still no
  `Idempotency-Key` (no money moves; owner item). The quote shows only
  when one was sent (`quoted_at`), labelled by status ("Quoted price",
  "Agreed price", "Quote on record"; the API keeps it on close), never
  "paid": towing has no payment rail.
- **Ops garage jobs is on v2** (Phase 7 O3b, 2026-12-10):
  `/garage-orders` through the shared list frame (with the Garage / Parts
  row), `/garage-orders/:id` in the review cases' idiom. Same calls, body,
  keys and one `adm-` `Idempotency-Key` per attempt. A problem is settled
  in a sheet: release names the API's `merchant_net`; **refund names no
  amount** (a duplicate payment, or one already sent back and so skipped,
  makes it differ from the order total). After a failed settle the page
  stays locked until the job is read again, because a lost answer may have
  settled it and a second try is a 409, not a replay. Money labelled by
  status: the API keeps `total`, `commission` and `merchant_net` on a
  refunded or cancelled job, so those read "on record", never "keeps" or
  "paid"; "Paid by the customer" only with `paid_at`.
- **Ops parts orders is on v2** (Phase 7 O3c, 2026-12-10): `/parts-orders`
  through the shared list frame, `/parts-orders/:id` in the garage job's
  idiom. Same calls, body, keys and one `Idempotency-Key` per attempt.
  Reported parts are still ticked on the page; settling now asks first in
  a sheet (orchestrator decision, client only) that lists the parts to
  refund and to release with the API's own `line` amounts and **no
  total**: v1 summed one in the browser by a delivery-fee rule the API
  doesn't use. The fee is said to be due back only by `settleIfDone`'s
  rule (every part ends refunded) and only when above 0. Nothing says a
  refund was sent (the payment limit can cap or skip one). Money labelled
  by status: "Paid by the customer" until the order completes with a
  refunded part ("Order total after refunds"); refunded and cancelled
  read "on record". The sheet re-reads the order as it opens, and after a
  failed settle the page re-reads first, as the garage's.
- **Ops payouts is on v2** (Phase 7 O4, 2026-12-10): `/payouts` through
  the shared list frame, `/payouts/:id` in the order cases' idiom, Finance
  and owner. v1's calls, empty body, keys and one `Idempotency-Key` per
  open sheet; the run page is keyed by id, so a sheet and its key never
  carry over to another run. No mark paid, hold or cut now.
  - The figure is `sendable` (what Pay sends) everywhere; `net` is named
    only on the run, when it differs. Commission in shillings.
  - **The pay sheet names the account and holder, never a bank** (the run
    holds none). A retry (a failed run, or any attempt behind it) says "It
    may still have gone.", gives the amount and the narration to look for,
    and Send stays off until "I checked the statement. It did not go."
  - **After a failed press, Pay is locked until a plain read of the run
    lands**, and it fails closed: no read, still locked, "Check again"
    (unlike the orders pages: paying twice is worse than a locked page).
    What happened is told by `last_attempt.id` and the attempt count,
    since a retry that failed again also reads `failed`. Each refusal
    code has its own words.
  - **A press with no usable answer may have gone** (a timeout, a 5xx,
    `idempotency_in_progress`): Pay stays locked at least 60 s (the API's
    lease on a key), then opens only on a read asked for after that, and
    the next sheet warns and needs the statement tick even with no past
    attempt. This lasts until a new attempt shows or Finance ticks and
    sends again. Leaving the page, **a reload, a sign-out and a second
    tab all keep it**: the press is marked in `localStorage` per run
    before the request goes out (a time, a flag and the last attempt's id
    and count; no amount or personal data), for a day, and every step
    looks at it first. It holds for this browser only; without storage,
    memory alone (the real fix is the owner item in `payments.md`).
    A 200 that leaves the run waiting with no new attempt, and a press
    with no answer in 45 s, are unclear too. Rules: `lib/payout-pay.ts`
    (one reducer) and `lib/payout-mark.ts`.
  - "The payment failed", never "the bank answered no": the API's reason
    can be its own and doesn't say whose. A run under a shilling offers no
    Pay. An attempt with no `sent_at` reads "Started. Not shown as handed
    to the bank."
  - Nothing says sent, paid, refused or "nothing moved" unless the API's
    status proves it. The 10 s re-read stops after 2 minutes ("Check
    again"), so an open page can't hold off the idle sign-out.
  - Merchant and booking links only where `canOpenOps` allows, so Finance
    sees plain text. The list frame and `CaseLoadState` now say "Your
    account can't open this" on a 403, on every page that uses them.
- **Automatic checks are advisory and hidden**: `lib/vehicle-checks.ts`
  still runs and `checks` still ships, but the panel is gone.
  `CHECK_GLYPH` is kept, unused. "Logbook name match" is **not** a check -
  there's no OCR, so the case shows the account name for a human to
  compare. Same rule as the fabricated `id_verified` badge.

## Vehicle review

Contract `openapi/admin-vehicles.yaml`; module `modules/admin-vehicles/`;
screens `pages/vehicles/{Queue,Case}.tsx`.

- **Five review buckets over seven listing states**: `pending ->
  needs_review`, `review -> with_you`, `action -> changes_sent`, `live`,
  `rejected`; `draft`/`paused` never enter the queue. The API returns raw
  `status` + `bucket`; `console/status.ts` maps labels.
- **`documents.review_state`** (`ok`/`pending`/`expiring`/`rejected`, with
  `review_note`/`reviewed_by`/`reviewed_at`) is set by Ops and is what the
  merchant portal renders.
- **Each decision is one transaction**: `vehicles`, `vehicle_events`
  (`actor_type: "reviewer"`), `audit_log` (`actor_type: "admin"`) and
  `notify(trx, {category: "review"})`, delivery enqueued after commit. A
  document accept is silent; a reject and every listing decision notify.
  The two decision POSTs need an `Idempotency-Key`.
- Approve sets `live`, fills `listing_ref` via `nextListingRef` if null,
  clears `reviewer_note`. Request changes -> `action` + `reviewer_note`
  (`reviewer_note_resolved = false`); reject -> `rejected` + note. The loop
  closes because a merchant re-upload bumps `action`/`rejected` back to
  `review`.
- `vehicles.review_assignee` (`ON DELETE SET NULL`). "Decided today" is a
  count over `audit_log` since the Nairobi day start.
- `platform_settings` (key/value, typed reader `lib/platform-settings.ts`)
  holds `sla_days` (default 2, drives the overdue banner and age pill),
  the enabled automatic checks, required document sets and checklists.
  No UI edits it yet (Settings -> Review rules is a placeholder).
- `npm run seed:review-fleet -w apps/api` makes a throwaway merchant with
  submitted vehicles (dev only; doc bytes aren't stored, so "Open scan"
  shows the "file no longer stored" state).
- `npm run seed:hire -w apps/api` (PR H2, 2026-11-26) fills `cral_dev`
  with 100 live hire listings (60 cars, 25 trucks, 15 machines) from 12
  approved merchants in 11 counties, one free-licence photo each, no two
  listings sharing one (owner's call 2026-12-02; `seed-assets/vehicles/<model>/`,
  credits in `CREDITS.md`), plus 10
  renters with ID and licence accepted. Refuses production, any database
  but `cral_dev`/`cral_test`, `/srv/cral/` and a non-local host without
  `--server`. Accounts are `@cral-seed.test` with no phone; plates `KZZ
  001S`-`KZZ 100S`; files under `seed-hire/`. Re-runnable; `--dry-run`
  prints counts and the storage target; `--clear` removes exactly what it
  made and refuses while seeded bookings exist (`--clear --with-bookings`
  deletes them, never one on a payout run). Seeded documents are one-page
  PDFs reading "not a real document", marked accepted so listings go live;
  no "sample" label on local/dev (owner's decision 5), where they must be
  bookable to test. A `--server` run needs `SEED_HIRE_PASSWORD`.

### Sample listings on production (owner's call, 2026-12-03)

The owner wanted production to look stocked before real merchants list,
with items that "look real but can't be sold". Asked to pick between
marking demo items "Fully booked" / "Out of stock" and an honest "Sample
listing" tag, the owner chose the tag: a fake "booked" car would signal
demand that doesn't exist, which the no-fabricated-trust-signal rule
forbids.

- `merchants.is_sample` (migration `20261209090000`). Only a `--sample`
  seed run sets it; nothing in the product does.
- `seed:hire --sample`, then `seed:drivers --sample`,
  `seed:parts --sample` and `seed:sales --sample`, are the only seed runs
  allowed on production
  (`NODE_ENV=production`, any database, `/srv/cral/`). A sample run makes
  no renters, and the merchants get a random password that is never
  printed or kept, so nobody signs in as one. Drivers and parts refuse to
  mix: a sample run needs sample merchants, a normal run needs real ones.
  `seed:sales --sample` seeds only the 100 live cars for sale (no draft,
  review or sold ones for the Ops queue), no buyers, and refuses a seller that exists as a real merchant. A sample
  car for sale carries `is_sample`, shows the tag, and `POST
  /sale-listings/:id/contact` refuses it.
- Every public car, driver and part carries `sample: true|false`. The
  customer app shows a dark "Sample listing" pill on cards, and in place of
  the request/book/add-to-cart controls a note saying it can't be booked
  or bought. Not from a design canvas; neutral greys from `tokens.ts`.
- The server refuses, whatever the screen does (`lib/sample-listings.ts`):
  `POST /bookings` -> 409 `sample_listing` (checked before phone and
  papers); parts checkout lists the problem `sample_listing`, and create
  is 409. Another owner's sample driver is never offered for a real car.
- No sample claims a check: a sample car's `documents_cleared` is all
  false (its papers are fixtures nobody read), the driver page drops "CRAL
  checked their licence", and no visit, badge or rating is seeded. The
  hire summary's "N available, from KSh X" counts real listings only.
- To remove them: `--clear --sample` on each seed, parts and drivers
  first.

## Merchants lens

Contract `openapi/admin-merchants.yaml`; module `modules/admin-merchants/`;
screens `pages/{Merchants,MerchantFile}.tsx`.

- `GET /admin/merchants`: merchants with at least one post-draft vehicle,
  most-waiting first (`pending` + `review`), keyset cursor `(waiting,
  id)`. Per-row counts and `total` are whole-set. The set is loaded and
  sorted in the service (small and bounded).
- The file returns `declared` (what the merchant typed, to compare with
  the scans), `events` (an Ops-only reader over `audit_log`), the
  fleet with links to each case, and `review_next`.
- **"Message merchant"** deep-links into Communications compose with the
  merchant pre-selected (`?merchant=&name=`). Owner only, since compose is.
- **The file is on v2** (Phase 7 O5b, 2026-12-10), in the vehicle case's
  idiom, not from a canvas or preview screen. v1's calls, bodies, keys and
  invalidations; no API change.
  - **Reopen review asks first** (client only): their listings come off the
    customer site, the daily payout run skips them, and "They aren't told."
    Approve and Request changes say "They see this in the app. We also try
    SMS and email.": the in-app row is written with the decision, the rest
    is queued.
  - Vehicle and driver rows, `?from=` and the next case are links only where
    `canOpenOps` allows; plain rows otherwise.
  - A failed press closes its sheet, keeps the note and locks the page until
    one plain read of the file ends (up to 45 s for the press, then 35 s for
    the read; offline both fail at once). Cancel drops the note. An
    unexplained one says "couldn't confirm", never "failed".
  - "Verified" only from `badge` / `approved_at` and, on the phone, from
    `phone_verified`. Payout details show unmasked, as v1 showed them.
  - `fleet_summary` isn't shown: it says nothing waits while a driver or a
    document still does. The page counts vehicles and says so.
- `lib/merchant-display.ts` (`merchantDisplayName`, `initials`) is shared.

## Other queues

Renters (`admin-renters`, renter ID/licence review), Bookings
(`admin-bookings`, the pickup gate), Drivers (`drivers.md`), Outlets
(`garage.md`, checklist-first, the `outlets` queue), Services
(`services.md`) and Payouts (`bookings-payouts.md`) each have their own
contract in `openapi/admin-*.yaml`. They use the simpler list-and-file
idiom of `Renters.tsx`/`RenterFile.tsx` unless they need a checklist.

**Renters whose papers hold a car come first** (hire safety HS5,
2027-01-02): in the "waiting" order, a pending renter with an accepted hire
waiting on those papers goes above the rest, soonest `holding_until` first,
since missing that deadline releases the dates. The booking page shows the
same deadline, and why a hire was released.

## Settings and Team

- `/settings` is the canvas's six tabs: Review rules · Money ·
  Communication · Invoicing · Team · Audit log. **Only Team is built**;
  the rest show `Placeholder`. `/team` redirects to `?tab=team`.
- **Services, "Notify me"** (Phase 7 R3): each row shows how many people
  are waiting to hear (`GET /admin/launch-interest`, any role, never
  public). Once a service is live, `admin_super` sends the one launch
  message from the row; it becomes Comms runs (`launch_<service>`, one
  per channel) in Communications -> Logs. `POST /admin/comms/send` never
  accepts those audience keys.
- **Services, "Hire payments"** (hire safety HS5): the "Require payment to
  hold and start a hire" switch, for `admin_super`, behind a confirm sheet
  (`pages/settings/HirePaymentCard.tsx`). What it does, and what to check
  first: `bookings-payouts.md`.
- **Services** (Phase 7 R2): the launch switch for garage, parts and
  towing (`modules/admin-settings/`, `openapi/admin-settings.yaml`). Every
  Ops role can read it; only `admin_super` flips it, which stands in for
  "owner" (there is no owner role, so every `admin_super` on the team can
  flip it). Audited in the same transaction. Ops queues for those
  services stay visible while a service is off. See
  [`services.md`](./services.md#launch-switch-phase-7-r2-2026-12-06).
- Team (`modules/admin-team/`, `admin_super` only): list, invite, edit,
  deactivate (`admin_users.status = "disabled"`), reactivate, reset
  invite. A super admin can't edit their own role/queues or deactivate
  themselves.

## Communications

`Cruz Admin Communications.dc.html`; contract
`openapi/admin-communications.yaml`; `admin_super` only (real money on
SMS, every merchant reachable at once).

- **A bulk send does not go through `notify()`**: that pipeline is
  per-category, honours each merchant's channel preferences and models
  product events. A broadcast has its own audience and channel controls,
  so `jobs/comms-bulk-send.ts` calls the SMS/email adapters directly. It
  honours `merchants.sms_opt_out` (no merchant-side toggle sets it yet).
- **Automatic templates are derived** from `NOTIFICATION_CATEGORIES`, with
  real usage counts and last-sent dates from `notifications`, not the
  design's fabricated fixture.
- **Audiences resolve live**: `verified`/`pending` off
  `merchants.approved_at`, `companies` off `owner_type`, `expiring` off
  comprehensive-insurance `expires_at` within `EXPIRING_WITHIN_DAYS`.
- One BullMQ job per run writes `sent_count`/`failed_count` once at the
  end.
- **No "Schedule" button**: there's no scheduler behind it. A one-off
  send to a merchant without the deep link means pasting an id.

## Sales agents (`admin_sales`, Phase 3 AG1, 2026-11-18)

Contract `openapi/admin-agents.yaml`, module `modules/admin-agents/`,
console `pages/agents/`, migration `20261118090000_sales_agents`. Full
reasoning: `docs/plans/trucks-and-sales-agents.md`, "B1 as built".

- **An agent never approves and never touches a password.** Add merchant
  creates `users` + `merchants` (`onboarded_by`, `onboarding_source =
  agent_invite`) with an unusable random argon2 hash and emails a 7-day
  invite: a `password_reset_tokens` row with `purpose = 'invite'`, opened by
  the merchant portal's existing `/reset-password` screen.
- **Invite pending = `users.invited_at` set, `invite_accepted_at` null.**
  Any emailed-link password set accepts it and marks the email verified;
  the "password was reset" notice is skipped; terms are recorded then.
  Onboarding reminders skip invite-pending accounts.
- **Scoping**: `requireAdmin({ role: "admin_sales" })` + `onboarded_by = me`
  in every query; another agent's merchant is 404, not 403. `admin_super`
  sees all agent-brought merchants ("Agent sign-ups"). Agents get no queues
  and 403 on every other `/admin/*` router; the console keeps them on
  `/my-merchants`.
- **Status chip is derived**: verified -> changes_requested -> submitted ->
  invited -> onboarding (step n of **5**, the wizard's real count).
- Existing email/phone -> 409 `account_exists`. Rate limits per admin: add
  30/h, resend 5/h per merchant. Both POSTs keyed. Audit:
  `merchant.agent_invite`, `merchant.invite_resent`, `user.invite_accepted`.
- Screens not from a canvas file (none exists); console idiom, phone-first.
- **Merchants and My merchants are on v2** (Phase 7 O5a, 2026-12-10)
  through the shared list frame. v1's calls, params and query keys (each
  list adds `"pages"`), no API change; roles unchanged: the agent filter
  and names show to the owner only.
  - Merchants says "most waiting first" and "Showing N of T", and pages
    past v1's first 25. It counts drivers too; the old "Back to vehicle
    review" button is gone (403 without that queue), and so is the line
    about rejection history (the list shows none).
  - My merchants keeps Call, WhatsApp, Resend invite, Fill in onboarding
    and the sign-up link card, whose failure now shows (v1 hid the card).
  - **"We sent a new invite" is true**: `resendInvite` awaits the email
    and answers `invite_sent`. The old link dies before the send, so a
    failed send says that too. Only an unexplained failure (no answer, a
    5xx) reads the owner again, and then it says "couldn't be confirmed"
    unless `invited_at` moved. Resend stays locked until the list is read
    again, 10 s at most. The 5 an hour limit has its own words.
- **Add merchant and Fill in onboarding are on v2** (Phase 7 O5c,
  2026-12-10), not from a canvas. Same three calls, bodies and keys
  (confirm sends none, on purpose), no API change; `agents/ui.tsx` is gone.
  - **A lost answer to Add never invites a blind second press.** With no
    usable answer the page searches My merchants by email. Found, invite
    pending and made in the last 5 minutes: "Added - check the email".
    Found otherwise: "Already on My merchants", nothing claimed. Not
    found, or no list: the form locks and Add is replaced by Check again;
    only a list that loads without them, or Start again (an empty form),
    brings Add back.
  - "We emailed X a link" only when the API says `invite_sent`, which it
    awaits. A refused email or phone is said on its own field.
  - **The owner's code and the assist link live in the panel's state
    only** (the reducer in `lib/assist-panel-state.ts`): no React Query,
    storage or log. The code goes once accepted; the link when the panel
    closes or at its `expires_at`. As v1, a plain click on Open onboarding
    closes the panel; a middle click or the browser's own "open in new
    tab" doesn't, so the link then stays until Close or `expires_at`.
  - A resend with no answer drops the code step: a text may have gone out,
    but its challenge never reached the page, so that code can't be used.
  - Any account but a sales agent or the owner reads "Your account can't
    open this" on Add merchant. The offline note never blocks a button.

**Taking the samples off (owner's call, 2026-12-06).**
`npm run unseed:sample -w apps/api` (`src/scripts/unseed-sample.ts`)
removes every `is_sample` merchant, its user and everything of theirs;
real data is untouched. Without `--confirm` it is a dry run that prints
counts. It stops and deletes nothing if any booking, order, checkout,
rating or payout run touches a sample (impossible through the API; that
needs a person). A real buyer's viewing request or sale record on a
sample car, a cart line for a sample part, and a notification about a
sample item go with it. One `sample_data.removed` audit row; stored files
are deleted after the commit. Production steps, for the owner to run:

1. `ssh cral@46.202.128.68`, `cd /srv/cral` (after the release that
   contains the script).
2. Back up: the same `pg_dump` `~/redeploy.sh` takes before migrating.
3. `NODE_ENV=production npm run unseed:sample -w apps/api` - read the
   counts (about 100 cars for sale plus the hire, driver and parts
   samples).
4. `NODE_ENV=production npm run unseed:sample -w apps/api -- --confirm`.
5. Check `cral.co.ke/buy`, `/hire`, `/drivers`, `/parts` show no "Sample
   listing" tag.

### Attribution (AG2, 2026-11-19)

Migration `20261119090000_agent_signup_codes`; `lib/agent-codes.ts`. Detail:
`docs/plans/trucks-and-sales-agents.md`, "B2 as built".

- **Personal link `<merchant portal>/join?a=<code>`.** `admin_users.signup_code`,
  six characters without 0/O/1/I, issued on the agent's first
  `GET /admin/agents/link` (conditional write, audited
  `admin.signup_code_issued`), never changed. The portal keeps `?a=` from
  any page in `localStorage` for 30 days and sends it as `agent_code` on
  `POST /auth/register`.
- **Credit is fixed at sign-up and first credit wins.** A code naming an
  active `admin_sales` / `admin_super` creates the `merchants` row at
  register with `onboarded_by` + `onboarding_source = agent_link` and
  `merchant.agent_link_signup` audit, one transaction. Unknown, disabled or
  customer-side codes are ignored silently (same response). An existing
  account is never re-credited (409 `account_exists`), so an owner another
  agent invited stays theirs; nothing reassigns `onboarded_by`.
- **Who sees it**: attribution is the owner's report. Ops Merchants shows
  the Agent column and `?agent=<id>|none` filter to `admin_super` only;
  other roles get no `agent` field and 403 on the filter.
  `GET /admin/agents` (the filter's roster) is owner-only.

### Assist session (AG3, 2026-11-19)

Migration `20261119100000_assist_sessions`; `lib/assist.ts`,
`modules/admin-agents/assist.ts`. Detail:
`docs/plans/trucks-and-sales-agents.md`, "B3 as built".

- **Consent is a code to the owner's verified phone**, read out in person.
  Not verified -> `409 phone_not_verified`; the agent never consents via a
  number they typed. Code: 10 min, 5 tries, single-use, hash only, bound
  to one agent + merchant.
- **The assist token reaches onboarding only.** The allowlist in
  `lib/assist.ts` (`METHOD + route pattern`) is enforced in
  `authenticate()`; everything else is `403 assist_scope`. Inside it the
  agent can't set the phone, payout or terms, can't submit, and reads or
  deletes only documents it uploaded. A route-walk test guards it; add a
  route to the allowlist only on purpose.
- **Agents still never approve, and now never submit.** The owner adds the
  payout, accepts the terms and submits.
- Every write audited as the agent with `after.assisted_for`; the owner is
  emailed at start, sees it on the setup page and can end it.

## Code anchors

- Inbox counts: `openapi/admin-inbox.yaml`, `apps/api/src/modules/admin-inbox`, `packages/types/src/ops-access.ts`, `apps/admin/src/lib/inbox-api.ts`, `apps/admin/src/lib/needs-view.ts`.
- Menu: `apps/admin/src/components/console/ops-menu.ts`, `SideNav.tsx`.
- Dashboard: `openapi/admin-dashboard.yaml`, `apps/api/src/modules/admin-dashboard`, `apps/admin/src/pages/Dashboard.tsx`, `apps/admin/src/lib/dashboard-view.ts`.
- Notifications: `openapi/admin-notifications.yaml`, `apps/api/src/lib/admin-notifications.ts`, `apps/api/src/modules/admin-notifications`, `apps/admin/src/pages/Notifications.tsx`, `apps/admin/src/components/console/NotificationBell.tsx`.
- Contract for `/admin/auth/*`: `openapi/admin-identity.yaml`. Team: `GET/POST/PATCH /admin/team`, `.../deactivate`, `.../reactivate`, `.../reset-invite`.
- Vehicle review: `POST /admin/vehicles/{id}/{assign,documents/{kind}/decision,decision}` and `.../checklist` (`setChecklistItem`); `decideListing`; `serializeCase` returns per-document `documents[].checklist` and `photos_checklist`. Queue rows show a `n/3` car-doc chip; `mine` / `decided_today` stay in the queue response for a future Dashboard. Screens `apps/admin/src/pages/vehicles/{Queue,Case}.tsx`, `pages/{Merchants,MerchantFile}.tsx` (cross-linked: case "Review the business" -> `/merchants/:id`, file -> `/vehicles/:id`; since O2b the queue row is one link to the case, the merchant name is text), `pages/payouts/{Queue,Run}.tsx`.
- Review kit (v2, O2a): `apps/admin/src/components/console/review/*`, rules `apps/admin/src/lib/review-view.ts`, tests `apps/admin/src/lib/__tests__/review-{view,kit}.test.ts`.
- Driver, outlet and renter files (v2, O2c): `apps/admin/src/components/console/review/CaseParts.tsx`, rules `apps/admin/src/lib/review-cases.ts`, tests `apps/admin/src/lib/__tests__/review-cases.test.ts`.
- Car sales case, reports and viewings (v2, O2d): `apps/admin/src/pages/sales/{Case,Reports,Viewings}.tsx`, `apps/admin/src/components/console/review/SalesItems.tsx`, rules `apps/admin/src/lib/review-cases.ts`, tests `apps/admin/src/lib/__tests__/sales-review.test.ts`. Disputes and money (v2, O2d2): `apps/admin/src/pages/sales/{Disputes,Money}.tsx`, tests `apps/admin/src/lib/__tests__/sales-money.test.ts`.
- Parts case, reports and reviews (v2, O2c2): `apps/admin/src/pages/parts/{Case,Reports,ReviewsAdmin}.tsx`, `apps/admin/src/components/console/review/PartsItems.tsx`, `NoteModal` in `review/modals.tsx`, rules `apps/admin/src/lib/review-cases.ts`, tests `apps/admin/src/lib/__tests__/parts-review.test.ts`.
- Bookings (v2, O3a): `apps/admin/src/pages/{Bookings,BookingDetail}.tsx`, `apps/admin/src/components/console/review/OrderParts.tsx`, rules `apps/admin/src/lib/orders-view.ts`, tests `apps/admin/src/lib/__tests__/orders-view.test.ts`.
- Services (v2, O3a2): `apps/admin/src/pages/services/{Queue,Case}.tsx`, rules `apps/admin/src/lib/orders-view.ts` (`service*`), list path `serviceRequestsPath` in `apps/admin/src/lib/services-api.ts`, tests `apps/admin/src/lib/__tests__/services-view.test.ts`.
- Garage jobs (v2, O3b): `apps/admin/src/pages/garage-orders/{Queue,Case}.tsx`, `SettleSheet` / `QuoteSection` / `GarageKindChips` in `apps/admin/src/components/console/review/OrderParts.tsx`, rules `apps/admin/src/lib/garage-view.ts`, tests `apps/admin/src/lib/__tests__/garage-view.test.ts`.
- Parts orders (v2, O3c): `apps/admin/src/pages/parts-orders/{Queue,Case}.tsx`, `StoreItemsSection` / `StoreSettleSheet` in `apps/admin/src/components/console/review/OrderParts.tsx`, rules `apps/admin/src/lib/parts-orders-view.ts`, tests `apps/admin/src/lib/__tests__/parts-orders-view.test.ts`.
- Payouts (v2, O4): `apps/admin/src/pages/payouts/{Queue,Run}.tsx`, `apps/admin/src/components/console/review/MoneyParts.tsx`, rules `apps/admin/src/lib/payouts-view.ts` and `payout-{pay,mark}.ts` (what locks Pay), tests `apps/admin/src/lib/__tests__/payout{s-view,-pay,-mark}.test.ts`.
- Sign-in (v2, O4b): `apps/admin/src/pages/SignIn.tsx`, `apps/admin/src/components/sign-in/SignInViews.tsx`, rules `apps/admin/src/lib/{sign-in-view,signed-out}.ts`, tests `apps/admin/src/lib/__tests__/sign-in.test.ts`.
- Merchants and My merchants (v2, O5a): `apps/admin/src/pages/Merchants.tsx`, `apps/admin/src/pages/agents/MyMerchants.tsx`, `apps/admin/src/components/console/review/PeopleItems.tsx`, rules `apps/admin/src/lib/people-view.ts`, tests `apps/admin/src/lib/__tests__/people-view.test.ts`. `QueueList` filters are optional, and `rows` takes a page's own rows.
- Add merchant and Fill in onboarding (v2, O5c): `apps/admin/src/pages/agents/{AddMerchant,AssistPanel}.tsx`, `apps/admin/src/components/console/review/AgentForms.tsx`, rules `apps/admin/src/lib/agent-forms-view.ts` and `assist-panel-state.ts`, tests `apps/admin/src/lib/__tests__/agent-forms.test.ts`.
- Merchant file (v2, O5b): `apps/admin/src/pages/MerchantFile.tsx`, `apps/admin/src/components/console/review/MerchantFileParts.tsx`, rules `apps/admin/src/lib/merchant-file-view.ts`, tests `apps/admin/src/lib/__tests__/merchant-file.test.ts`.
- Review lists (v2, O2b): `apps/admin/src/components/console/review/QueueList.tsx`, rules `apps/admin/src/lib/queue-view.ts`, tests `apps/admin/src/lib/__tests__/queue-view.test.ts`; pages `pages/{vehicles,drivers,outlets,parts,sales}/Queue.tsx`, `pages/Renters.tsx`.
- Merchant file `GET /admin/merchants/{id}`; badges `new_merchant` / `verified` / `changes_requested`.
