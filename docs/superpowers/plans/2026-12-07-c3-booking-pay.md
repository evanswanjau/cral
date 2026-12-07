# C3 - Booking and pay Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
> **This repo's build rule overrides the skill's "run the test" steps:** build sessions never run tsc, eslint, the tests or the build (CLAUDE.md "How work ships"). The `shipper` agent runs `npm run gate`; on `GATE FAILED` fix the returned lines and hand off again. Tests are still written first.

**Goal:** Booking and paying for a car, truck or machine on v2: a live price slip priced by the API, the booking road, every M-Pesa state, and the booking ref stamped on as a plate once paid.

**Architecture:** One new public read endpoint, `GET /catalog/vehicles/{id}/quote`, prices a hire with the *same* functions `createBooking` uses (extracted, not copied), so the slip can never disagree with the booking. The client turns its lines into `PriceSlip` lines and only formats cents. Payment logic moves into two pure modules (`pay-attempt.ts`: one Idempotency-Key per attempt, double taps share it; `pay-state.ts`: API state to screen state) under a v2 `PayPanel`; `BookingRoad` replaces `BookingSteps`.

**Tech Stack:** Express + Knex + Zod (API), React + TanStack Query + `@cral/ui/v2` (customer), Vitest (node env; markup checks via `react-dom/server`).

**Spec:** `docs/superpowers/specs/2026-12-06-cral-redesign-design.md` (Booking, Confirmation, Money moments, Motion, States, Accessibility, Copy). Source for every screen value: the approved preview, `packages/ui/preview/screens/CarDetail.tsx` (panel, slip, sticky bar) and `PayAndConfirm.tsx` (pay states, plate, road). Plan entry: `docs/plans/redesign.md` C3.

## Global Constraints

- Money is integer cents; the client formats (`formatKes`) and never multiplies or adds a price. The slip's total is the API's `total`.
- No commission figure or percentage anywhere; no deposit line (customer bookings take none today); no T&C detail on screen (fees, cancellation, deposit, claims). One "Terms" link where it matters (`/legal`).
- Copy: English only, short, vague. Status always glyph + word.
- Keep every rule and endpoint: `POST /bookings`, `POST /bookings/{id}/pay` with `Idempotency-Key`, `GET /bookings/{id}/payment` polling (3 s while `pending`), handover codes never shown, papers gate (`papers_not_cleared`, "Papers being checked"), linked bookings paid separately.
- Motion: UI under 300 ms; plate stamp and road up to about 600 ms; all off under reduced motion (the v2 components already do this).
- WCAG AA, visible focus, 44 px targets; loading, error and offline states on every data screen.
- First-route JS for `/cars/:id/book` under 150 KB gzipped, recorded in the Status table.
- Never fabricate a trust signal; the plate is a styled ref, not a mark.

## Review Focus

1. **Double tap on Pay** sends one `POST /pay`, and both taps carry the same `Idempotency-Key` (Task 3 test).
2. **Prompt times out** (API reports `expired` after its 5 minutes): the screen says so and offers "Try again"; the retry posts to `/bookings/{id}/pay` again with a fresh key and never to `/bookings` (Tasks 3, 4 tests).
3. **Slip total equals API total**, and the API's quote total equals the `total_due` the booking is created with (Task 1 API test, Task 2 client test).
4. **Paid shows the plate** with the booking ref (Task 4 test).
5. **A reload mid-prompt** shows "still waiting", not a fresh Pay button that would push again (Task 3 `payView` test: `pending` with no local send time is `waiting`).

---

## File map

- `openapi/customer-catalog.yaml` - add `/catalog/vehicles/{id}/quote` and `HireQuote` schemas.
- `apps/api/src/modules/customer-bookings/service.ts` - extract `resolveHire` and `priceHireLegs` from `createBooking` (moved code, same order, same errors); add `quoteHire`.
- `apps/api/src/modules/catalog/routes.ts` - mount the GET (browse rate limit).
- `apps/api/src/modules/customer-bookings/__tests__/quote.test.ts` - new.
- `apps/customer/src/lib/hire-quote.ts` (+ test) - client, `slipLines`, `useHireQuote`.
- `apps/customer/src/lib/pay-attempt.ts`, `lib/pay-state.ts`, `lib/booking-road.ts` (+ tests).
- `apps/customer/src/lib/payments-api.ts` - `payForBooking(id, phone, key)` takes the key.
- `apps/customer/src/components/booking/PayPanel.tsx`, `PayStage.tsx`, `TripRoad.tsx`, `booking.css` (+ test).
- `apps/customer/src/components/cars/CarRequestPanel.tsx`, `components/subsite/TruckRequestPanel.tsx`, `pages/CarDetail.tsx` (phone bar), `pages/Booking.tsx`, `pages/TripDetail.tsx` - moved to v2.
- Delete `components/site/BookingSteps.tsx` and `lib/hiring-units.ts#quoteTotal` once unused.
- Docs: `customer-portal.md`, `bookings-payouts.md` (pre-submit totals bullet), `docs/plans/redesign.md` (C3 entry + Status).

---

### Task 1: API quote, priced by createBooking's own functions

**Files:** Modify `openapi/customer-catalog.yaml`, `apps/api/src/modules/customer-bookings/service.ts`, `apps/api/src/modules/catalog/routes.ts`; Test `apps/api/src/modules/customer-bookings/__tests__/quote.test.ts`.

**Interfaces:**
- Produces (wire): `GET /catalog/vehicles/{id}/quote?pickup_at=<ISO>&dropoff_at=<ISO>[&driver_id=drv_…]`, public, `browse` limiter. 200:
  ```ts
  interface HireQuote { quoted: boolean; lines: HireQuoteLine[]; total: Money | null }
  interface HireQuoteLine { id: "hire" | "driver"; unit: "day" | "hour" | "trip"; quantity: number; rate: Money; amount: Money; separate: boolean }
  ```
  `quoted` true (km/tonne or quote-first listing) gives `total: null` and only a `separate` driver line if one applies. Otherwise `total` = sum of line amounts = what the booking(s) will carry as `total_due` (gross + deposit, deposit 0). Errors are `createBooking`'s own: 422 `invalid_dates`, `below_minimum_hire`, `vehicle_not_bookable`, `driver_rate_unavailable`, `driver_not_for_this_car`, `owner_driver_first`; 404 for an unknown listing or driver; the sample rule as `assertNotSample` throws it.
- Produces (service): `quoteHire(input: { vehicle_id: string; driver_id?: string; pickup_at: string; dropoff_at: string }): Promise<HireQuote>`.

- [ ] **Step 1: Write `quote.test.ts`** (fixtures as the existing create-booking tests build them):
  - `prices a 3-day self-drive car`: lines `[{ id: "hire", unit: "day", quantity: 3, amount: rate*3, separate: false }]`, `total.amount === rate*3`.
  - `quote total equals the created booking's total_due`: same vehicle, dates and an own-merchant driver; `POST /bookings` as a verified renter with papers; `quote.total.amount === created.total_due.amount`.
  - `another owner's driver is a separate line, summed into the total`: driver line `separate: true`; total equals the sum of both created bookings' `total_due`.
  - `a quote-first listing has no total`: `quoted: true`, `total: null`.
  - `below the minimum is 422 below_minimum_hire`.
  - `says nothing about commission or deposit`: `JSON.stringify(body)` matches neither `/commission/i` nor `/deposit/i`.
- [ ] **Step 2: Contract first** - add the path and schemas to `customer-catalog.yaml`, describing the "same functions as createBooking" rule.
- [ ] **Step 3: Extract, don't copy.** From `createBooking` move the date checks through the driver ownership rules into `resolveHire(input) -> { pickupAt, dropoffAt, vehicle, driver, otherOwnersDriver }`, and the `quoted`/`carLeg`/`driverLeg` lines into `priceHireLegs(vehicle, driver, driverUnit, pickupAt, dropoffAt) -> { quoted, carLeg, driverLeg }`. `createBooking` calls them in the same order as today (hire_car_details check and `truckLoadOf` stay between them). No rule, message or amount changes.
- [ ] **Step 4: `quoteHire`** - `resolveHire`, `assertNotSample`, `priceHireLegs`; each leg's amount is `computeBookingPricing(rate, quantity).gross` (only gross leaves the function); the driver leg is dropped when `quoted` and not `otherOwnersDriver` (same as the create path); `separate = otherOwnersDriver` on the driver line. Zod-parse the query (`pickup_at`, `dropoff_at` ISO datetimes, `driver_id` optional).
- [ ] **Step 5: Route** in `catalog/routes.ts`, before `/catalog/vehicles/:id/photos/...` style routes so `:id` matches.
- [ ] **Step 6: Commit** `C3: hire quote endpoint priced by createBooking's own functions`.

### Task 2: Client quote and slip lines

**Files:** Create `apps/customer/src/lib/hire-quote.ts`, `lib/__tests__/hire-quote.test.ts`.

**Interfaces:**
- Consumes: Task 1 wire types.
- Produces: `getHireQuote(vehicleId, q: { pickup_at; dropoff_at; driver_id?: string }): Promise<HireQuote>`; `slipLines(q: HireQuote): SlipLine[]`; `useHireQuote(car: CatalogVehicleDetail, from: string, to: string, driverId: string)` returning the query (key `["catalog", "quote", car.id, from, to, driverId]`, enabled when both days are set, `from <= to` and `!car.quoted`, `placeholderData: keepPreviousData`, `retry: false`). Dates go through `hireInstants(from, to)`.
- `slipLines` labels (format only): hire line `"3 days"` / `"1 day"` / `"Trip"` / `"N hours"`, detail `"KES 6,500 x 3"` (`formatKes(rate)` + `" x " + quantity`, no detail for a trip); driver line `"Driver"`, or `"Driver, paid on its own"` when `separate`.

- [ ] **Step 1: Tests** - `slip total equals the API total` (`sum(slipLines(q).map(l=>l.cents)) === q.total.amount` for a car+driver fixture); `labels a separate driver`; `a quoted quote has no hire line`; `a trip line has no detail`.
- [ ] **Step 2: Implement.** - [ ] **Step 3: Commit.**

### Task 3: Pay attempt, pay state, road stop

**Files:** Create `lib/pay-attempt.ts`, `lib/pay-state.ts`, `lib/booking-road.ts` and tests; modify `lib/payments-api.ts`.

**Interfaces:**
- `payForBooking(bookingId: string, phone: string, idempotencyKey: string)` (the key is now the caller's; the random-per-call key goes).
- `createPayAttempt<T>(send: (key: string) => Promise<T>, newKey?: () => string): { run(): Promise<T>; reset(): void; currentKey(): string | null }`. `run` while one is in flight returns the same promise (one request). The key is kept after a network failure (a retry replays it safely) and after a 202; it is dropped on `reset()` (the panel calls it when the API reports `expired`, `failed` or `cancelled`) and on an `ApiClientError` with status 400-499. Default `newKey`: `crypto.randomUUID()`.
- `payView(p: PaymentState | undefined, sentAt: number | null, now: number): "ready" | "sent" | "waiting" | "timed-out" | "failed" | "cancelled" | "paid"`. `none`/undefined is ready; `pending` is `sent` for the first `STILL_WAITING_MS = 20_000` after `sentAt`, else (or with `sentAt` null, i.e. a reload) `waiting`; `expired` is `timed-out`.
- `roadStop(status: BookingStatus, paid: boolean): number | null` over `HIRE_STOPS`: requested/quote_requested/quoted 0; confirmed 1 unpaid, 2 paid; active 3; completed 4; declined/expired/cancelled null (no road). `roadVehicle(b)`: `"truck"` if a route, `"machinery"` for a machine, `"driver"` with no vehicle, else `"car"`.

- [ ] **Step 1: Tests.**
  - `a double tap sends one request with one key`: `run(); run()` before resolving; `send` called once; both promises are the same.
  - `a retry after a timeout uses a new key and posts to the same booking`: with `vi.mock("../api.js")`, attempt with `send = (k) => payForBooking("bk_1", "0712…", k)`, resolve, `reset()`, `run()` again; `apiPost` called twice, both with `/bookings/bk_1/pay`, never `/bookings`, keys differ.
  - `a network failure keeps the key`; `a 4xx drops the key`.
  - `payView` per status, including `pending` + null `sentAt` is `waiting`.
  - `roadStop` table.
- [ ] **Step 2: Implement.** - [ ] **Step 3: Commit.**

### Task 4: PayPanel on v2

**Files:** Create `components/booking/PayStage.tsx` (presentational), `PayPanel.tsx` (data), `TripRoad.tsx`, `booking.css`; test `components/booking/__tests__/pay-stage.test.ts`.

**Interfaces:**
- `PayStage(props: { view: PayView; amountCents: number; phone: string; onPhone(v: string): void; onPay(): void; busy: boolean; online: boolean; error: string | null; failureReason: string | null; bookingRef: string; receipt: string | null; summary: string })` - the preview's `PayAndConfirm` layout (`pv-pay__*` styles ported into `booking.css` as `cral-pay__*`).
- `PayPanel({ booking }: { booking: BookingDetail })` - polls `["bookings", id, "payment"]` every 3 s while pending (today's key, so the page-level read stays one request), keeps `sentAt` in state, `useRef(createPayAttempt(...))`, calls `reset()` on a terminal failure, refetches booking and payment on 409 `already_paid` / 422 `papers_not_cleared`. A 1 s tick only while `sent` moves it to `waiting`.
- `TripRoad({ booking, paid })` - `BookingRoad` with `roadStop`/`roadVehicle`, notes = pickup and return day under Handover and Returned (formatted, from the booking).

Copy (exact):
- ready: amount; "Pay by M-Pesa from" + phone field (label "M-Pesa number", prefilled from `payment.phone`); button `Pay KES X`.
- sent: "Check your phone and enter your M-Pesa PIN".
- waiting: "Still waiting for your phone" (spinner; no resend button: the API returns the live prompt rather than sending a second one).
- timed-out: "No answer from your phone"; "Try again" (primary, refresh icon); "Use another number" (ghost, focuses the phone field).
- failed / cancelled: the API's `failure_reason` as-is, else "That didn't go through. Nothing was charged."; "Try again".
- paid: "Paid. You're booked."; `<Plate value={ref} kind="Booking" size="lg" stamp />`; summary line; receipt as "M-Pesa NLJ7RT61SV" in Plex Mono; "See my trips" link. Two short tips kept: match the plate on the car; the pickup code comes by email (vehicle) / your driver reads you a code (driver-only).
- offline: Pay disabled; "You're offline. Pay once you're back."
- The stage is an `aria-live="polite"` region.

- [ ] **Step 1: Tests** (`renderToStaticMarkup`): `paid shows the plate` (`aria-label="Booking C B - …"`, receipt shown, no Pay button); `timed out offers try again` ("No answer from your phone", "Try again"); `waiting has no resend`; `offline disables pay`; `no commission or deposit wording` in any view.
- [ ] **Step 2: Implement.** - [ ] **Step 3: Commit.**

### Task 5: Trip page uses PayPanel and the road

**Files:** Modify `pages/TripDetail.tsx`.

- [ ] Replace `PaymentCard` with `PayPanel` (same placement rules: `requested && paid`, and `confirmed`/`active` once papers are cleared) and `BookingSteps` with `TripRoad` (hidden when `roadStop` is null). Page states with v2: skeleton + `SlowBar` after 3 s, `OfflineState`, `ErrorState` with retry, `EmptyState` on 404. The rest of the page (handover, quote, cancel, details) is C6's and stays. Commit.

### Task 6: Detail panels and phone bar on v2 with the live slip

**Files:** Modify `components/cars/CarRequestPanel.tsx`, `components/subsite/TruckRequestPanel.tsx`, `pages/CarDetail.tsx`, `pages/detail.css`.

- [ ] **CarRequestPanel**: rate header (`formatKes(unitRate)` / unit), `DateField` Pickup and Return (same `min` rules, a pickup past the return pushes the return on), the driver `Select` (same list, "No driver" first; the "from other owners" line shortened to "Drivers from other owners, booked on their own."), `PriceSlip` from `useHireQuote` with footnote "Pay by M-Pesa once the owner says yes. Terms" (`/legal`). Slip states: skeleton while the first quote loads; the API's message on 422 (e.g. below minimum); "Couldn't get the price" + retry on other errors; offline note. Button "Request to book" (`lg`, block), disabled until the quote is in; quoted listings keep "Ask for a price" with no slip ("Price by quote"). Dates and driver are written to the URL (`replace`) so the phone bar reads the same quote.
- [ ] **TruckRequestPanel**: v2 fields for day/until and button; `TruckRouteFields` stays as is (flagged); slip from `useHireQuote` for priced trucks.
- [ ] **PhoneBar** (`CarDetail.tsx`): with a quote, `formatKes(total)` + "N days" and "Request to book" going to the booking page; else today's rate and "Pick dates". Commit.

### Task 7: Booking page on v2

**Files:** Modify `pages/Booking.tsx`, add its styles to `components/booking/booking.css`; delete `components/site/BookingSteps.tsx` and `quoteTotal` if unused.

- [ ] Keep stages (account, verify, review), redirects, draft note, document pickers and every API call. Replace the step rail with `BookingRoad` at stop 0; the account form with v2 `Field`s; the review totals and the aside's totals with the same `PriceSlip` from `useHireQuote` (no client arithmetic left). Page states: skeleton, offline, error with retry, not-found. "Send request" guarded by an in-flight ref so a double tap creates one booking. Footnote under the button: "Nothing is charged until the owner says yes." Commit.

### Task 8: Docs, measure, hand-off

- [ ] `customer-portal.md`: "Booking and pay on v2 (C3)" bullet; `bookings-payouts.md`: the pre-submit totals bullet now reads the API quote; `redesign.md`: C3 built note and Status row (date, `/cars/:id/book` JS from the shipper's measure).
- [ ] Fable reviews the diff; fix; hand off to `shipper` with a measure step (manifest walk for `src/pages/Booking.tsx`, as `c2-measure.mjs`).

---

## Fable plan review (2026-12-07) and what changed

Fable reviewed this plan before the build. Taken, and binding over the tasks above where they differ:

- **The pay route does not replay its key.** `POST /bookings/{id}/pay` never calls `req.idempotency.complete()`, so a finished key is not stored; what stops a second prompt is the server's in-flight rule (a live `pending` prompt is returned as-is) plus the middleware's lease (a concurrent request with the same key is 409 `idempotency_in_progress`). The client's job is therefore one request per tap and one key per attempt. Adding `complete(202)` would change a payment route: **not done here, flagged to the owner.**
- **Keys:** kept after a network failure, a 5xx, 429 and 409 `idempotency_in_progress` (the first request may still be running); dropped on any other 4xx and once per transition into `timed-out`/`failed`/`cancelled`.
- **`POST /bookings` does replay** (it stores its 201), so "Send request" uses the same keyed attempt with a caller-held key: a lost response plus a second tap replays the first booking instead of creating another. `createBooking(input, key)` takes the key. Test added.
- **No Pay button without a good read:** `payView` adds `loading` (no payment read yet) and `unknown` (read failed, no data): neither shows Pay. A failed poll keeps the last good state.
- **Timed out is the API's `expired` only** (changed after the diff review: a fast device clock would offer "Try again" on a live prompt). At `expires_at` the panel re-reads once; until the server says `expired` the screen stays on "still waiting". After `expired`/`failed`, polling continues every 10 s for 2 minutes (late callbacks), and on focus.
- **After a 202** the cached payment is set to `pending` at once (`setQueryData`), so the old timed-out view cannot flash back under a second tap.
- **Errors:** 409 `already_paid` and `booking_not_payable` refetch the booking and payment; 422 `papers_not_cleared` refetches the booking; 422 `invalid_phone` is a field error with focus; 5xx and network: "Couldn't send the prompt. Nothing was charged." with the key kept.
- **`PriceSlip` takes `totalCents`** (new optional prop in `packages/ui/src/v2/PriceSlip.tsx`) so the slip shows the API's `total`, not its own sum. Tests assert the rendered total.
- **Stale quote:** while the shown quote is the previous one (`isPlaceholderData`) the slip is `aria-busy` and dimmed and "Request to book" is disabled. A 4xx shows the API's message with no retry (covers `sample_listing`, `below_minimum_hire`). A 5xx, 429 or network failure does **not** block the request: "Couldn't load the price. You'll see it before you pay." (the trip page shows `total_due` before any prompt).
- **Another owner's driver:** line "Driver (separate payment)", total label "Total, 2 payments". `PayStage` always shows `booking.total_due`, never the quote.
- **The road per kind:** hire `Asked, Owner said yes, Paid, Handover, Returned`; quote `Asked, Price sent, Paid, Handover, Returned`; driver alone `Asked, Owner said yes, Paid, Job starts, Job done`. `roadStop`: open request 0; `quoted` 1; `confirmed` 1 unpaid, 2 paid; `active` 3 paid, **1 unpaid** (never tick "Paid" on an unpaid hire); `completed` 4; terminal null.
- **Phone:** prefilled from the payment's phone, else the account's verified phone (`getMe`); shown as text with "Change", the field only when changing or when no phone is known. "Use another number" opens and focuses the field.
- **Live region:** only the status line is `aria-live`; it takes focus when the Pay button unmounts.
- **Placement:** `PayPanel` shows when `paid || documents.cleared` (today's rule), and for the legacy `requested && paid`, with the kicker "Paid. Waiting for the owner." (no "booked" claim).
- **`quoteHire` order:** pricing before the sample check, as `createBooking`; it does not check date clashes (the request may still 409 `dates_unavailable`); the contract says so.
- **Scope of "no client arithmetic":** vehicle hires. Driver-only booking (`DriverBook`, C4) keeps `driverQuote` for now. `quoteTotal` goes once nothing uses it.
- **Tests added:** `PayStage` loading/unknown/offline views; re-measure both `/cars/:id` and `/cars/:id/book`.
- **Flagged deviations from the preview:** no "Send the prompt again" while waiting (the API would not push again), no "Share trip details" on paid (sharing a booking is not in the spec), an M-Pesa receipt line and two short tips added on paid.
- Not taken: mapping `failure_reason` to our own lines (`payments.md`: the provider's words are shown as-is).

## Fable diff review (2026-12-07), fixed before hand-off

The `resolveHire`/`priceHireLegs` move was confirmed a pure move. Fixed: the phone field no longer unmounts on the first keystroke (it opens when no number is known, after both reads); the prompt's number is the last prompted one, else the account's *verified* phone; a mangled `?from=`/`?to=` is treated as none (`booking-params.ts#isDay`); a `?driver=` that isn't offered is dropped once the list settles or fails, so Send never waits on it; the booking page shows the hire and its price in the aside at every stage (first on a phone); the road shows only on the review stage; the send key is not reset while a send is in flight and the form is locked while sending; focus moves to the pay status only when the renter is in the panel; offline with nothing read shows the offline state; a quote that comes back `quoted` or without a total is never shown as "Total KES 0"; the panel holds its quote until the driver list is known; quoted listings get the dates hint, ", a guide" and the minimum charge; one "nothing is charged" line on a priced truck; the paid tips are shorter; the contract notes the quoted-with-separate-driver case, `invalid_request` and 429.
