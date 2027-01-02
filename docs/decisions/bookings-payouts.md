# Bookings and payouts

Read before touching bookings, handovers, claims, ratings, hiring units,
pricing or payout runs. Money in and out (Daraja, Co-op, disbursements) is
in `payments.md`; truck quotes in `trucks.md`; driver bookings in
`drivers.md`.

## Bookings

Contract `openapi/merchant-bookings.yaml` (renter side
`openapi/customer-bookings.yaml`); code `apps/api/src/modules/bookings/`,
`modules/customer-bookings/`, `apps/merchant/src/pages/Booking*`. A
renter's request is a real `bookings` row the merchant sees in Bookings;
there is no separate customer-side table. `POST /bookings` prices
server-side.

- **Pricing**: `lib/booking-pricing.ts#computeBookingPricing(rate,
  quantity)` computes gross, commission and merchant net once, at booking
  time, and they are never recomputed, so a later rate change can't
  rewrite a past booking. The commission rate has one source
  (`COMMISSION_RATE` in `@cral/types`). The deposit is `DEPOSIT_RATE`
  (15%) of gross.
- **Every booking POST that moves money needs an `Idempotency-Key`**:
  confirm, decline, cancel, complete-handover, file-report, quote and
  accept-quote. A double-submit must not refund or claim twice.
- **Every reader names a booking through `lib/booking-subject.ts`** (a
  booking may be a car, a driver, or both). Don't add another "booking has
  a car" read.

### Holding dates and changing status (hire safety HS1, 2027-01-01)

Design `docs/superpowers/specs/2026-12-30-hire-safety-design.md`; HS2 to HS5
are in the roadmap.

- **The first request accepted holds the dates.** Accept and accept-quote
  call `lib/hire-dates.ts#lockAndAssertDatesFree` first in their
  transaction: it locks the vehicle row, then the driver row, then looks for
  an overlapping `confirmed` or `active` booking (409 `dates_unavailable`).
  `createBooking` uses the same `findDateClash` without the locks. Don't
  write a second overlap query, and call the lock from anything new that
  confirms a booking.
- **No database exclusion constraint**: existing rows may already overlap
  and would block the migration.
- **Every status change is conditional on the status that was read.** Zero
  rows is a 409, never a silent overwrite.
- **Lock order: the booking, then its handovers.** A cancel and a
  completing pickup then queue instead of deadlocking.
- **Cancelling closes open handovers** (`lib/booking-closed.ts`), and
  completing one moves the booking only `confirmed` to `active` or `active`
  to `completed` (409 `booking_changed`), so a cancelled booking can't come
  back.
- A completed hire can still be unpaid: those from before HS3, and any
  started while "Require payment" is off. It is released but never payable
  (Payouts, below).

### The hold: papers, pay, release (hire safety HS3, 2027-01-02)

- **One Ops switch, "Require payment to hold and start a hire"**
  (`lib/hire-settings.ts`, `platform_settings` key `hire.payment_required`,
  `GET`/`PUT /admin/settings/hire`; `admin_super` writes, audited). No row:
  `HIRE_PAYMENT_REQUIRED_DEFAULT=on|off`, else off in production and on
  elsewhere. No cache, unlike the launch switch: money rules read the
  current value. **Off**: no deadlines, and a pickup ignores payment. The
  overlap check, the pickup code, refunds of stray payments, `dates_taken`,
  the stuck-hire rule and the payout rules don't read it.
- **Any change of the switch clears every running deadline**, both ways, so
  one written weeks ago can't release a booking when it is turned on again.
  The next sweep gives each unpaid accepted hire a fresh one.
- **A held booking stays `confirmed`.** `bookings.hold_step` (`papers` or
  `pay`) and `hold_due_at` say where it is; both null when it is paid.
  `lib/booking-hold.ts` is the only writer. Papers: 24 hours, or the end of
  the hire. Pay: 12 hours, or the pickup, but never under 1 hour. It starts
  at pay when the papers are already cleared; accepting a quote counts.
- **Ops clearing the last paper starts the pay clock** in the decision's own
  transaction, on every waiting booking of that renter. Withdrawing a
  cleared one goes back to papers with a fresh 24 hours, once per booking
  (`hold_restarted`). The renter replacing their own paper moves nothing, so
  nobody can extend their own hold.
- **"Paid" means the full price** (`lib/booking-paid.ts`, one copy, used by
  holds, pickup, cancellation, the driver's SMS and payouts). A 15% deposit
  paid alone doesn't stop the clock or start a hire; it goes back if the
  booking is released. The owner decided this for payouts ("Full payment
  only"); using it at pickup too is for them to confirm.
- **Paying after the deadline is 409 `hold_ended`**, even before the sweep.
- **The sweep** (`bookings/hold-sweep.ts`, every 5 minutes) gives a deadline
  to accepted bookings without one (not if the hire is over), starts a missed
  pay clock, reminds once with 2 hours left when the window was over 3, and
  releases: `expired` with `close_reason` `not_paid` or `papers_not_cleared`.
  It waits while a payment prompt under 15 minutes old is undecided.
  `scheduleBookingExpirySweep` removes the old 15-minute repeat from Redis.
- **Other requests for held dates wait.** Their answer clocks stop while a
  deadline is running, though each still ends at its own pickup time. When
  the dates come free they get a fresh 12 hours (48 for a quote). When the
  hire is paid they are declined with `dates_taken`, in the settlement.
- **Everything that closes a booking calls
  `lib/booking-closed.ts#onBookingClosed`** in its transaction: it closes
  handovers, reopens waiting requests, and tells the renter about a linked
  half. Call it from anything new that closes one.
- **A stuck hire goes back whole** (owner's decision, 2026-12-30;
  `lib/booking-cancel.ts`): paid, not picked up, and its papers aren't
  cleared or its linked half fell through. The renter can cancel at any time
  and the owner pays no fee. Every other late owner cancellation of a paid
  hire keeps the 25%; an unpaid one never has a fee.
- Messages are in `lib/booking-notices.ts`, deadlines in Nairobi time as
  "Thu 6:40 pm" (`@cral/types#nairobiDeadline`, shared with the screens).

#### Before turning it on (production, owner)

In this order:

1. Payments work on production.
2. One real payment has gone through, and one real refund has come back.
3. Run both queries below and settle what they show, by hand.
4. Ops -> Settings -> Services -> "Hire payments", turn it on. Every
   accepted, unpaid hire that isn't over gets a 24-hour deadline at the next
   sweep, so clear waiting papers that day.

Both queries only read. `/100.0` is for reading only. Times are UTC.

Accepted hires that overlap on one car or one driver, from before HS1
stopped it. One of each pair has to be moved or cancelled:

```sql
SELECT CASE WHEN a.vehicle_id = b.vehicle_id THEN 'vehicle ' || a.vehicle_id
            ELSE 'driver ' || a.driver_id END AS shared,
       a.ref AS ref_a, a.status AS status_a, a.pickup_at AS pickup_a, a.dropoff_at AS dropoff_a,
       a.gross_amount / 100.0 AS kes_a, a.payment_request_id IS NOT NULL AS has_payment_a,
       b.ref AS ref_b, b.status AS status_b, b.pickup_at AS pickup_b, b.dropoff_at AS dropoff_b,
       b.gross_amount / 100.0 AS kes_b, b.payment_request_id IS NOT NULL AS has_payment_b
  FROM bookings a
  JOIN bookings b
    ON a.id < b.id
   AND (a.vehicle_id = b.vehicle_id OR a.driver_id = b.driver_id)
   AND a.pickup_at < b.dropoff_at
   AND b.pickup_at < a.dropoff_at
 WHERE a.status IN ('confirmed', 'active')
   AND b.status IN ('confirmed', 'active')
 ORDER BY a.pickup_at;
```

Hires that started or finished with no payment on them. They are never paid
out (see Payouts), so a person decides what the renter and the owner owe:

```sql
SELECT ref, status, pickup_at, dropoff_at,
       gross_amount / 100.0 AS amount_kes,
       merchant_net_amount / 100.0 AS owner_kes
  FROM bookings
 WHERE status IN ('active', 'completed')
   AND payment_request_id IS NULL
 ORDER BY pickup_at;
```

### Handover

- **A pickup needs the full price paid** to open and to complete (HS3, 409
  `booking_not_paid`), while "Require payment" is on.
- **The pickup code can't be skipped** (HS1): the condition step needs a
  verified code (409 `code_not_verified`). It also accepts a `confirmed`
  session, because the merchant's sheet runs condition, confirm and complete
  again when the last one was refused, for the hirer's papers say.
- **The pickup code is a separate secret from the booking ref.** The ref
  (`CB-260922-001`) is public and read aloud by both sides; the code is a
  one-time secret the hirer reads to the merchant to prove presence.
  Digits from the ref would prove nothing.
- **4 digits** (`PICKUP_CODE_DIGITS`; sign-in and 2FA codes stay 6). Only
  a hash is stored; the code only ever goes out by email, so neither app
  shows it. The renter's trip shows the handover's *state*. The hirer gets
  just that email - no extra "your code was emailed" notification.
- **A booking with no car of the merchant's runs the code the other way**
  (DR4, 2026-11-27; `drivers.md`). For a driver alone, or the driver half
  of a linked booking, the code is texted to the **driver** once the
  booking is paid (`jobs/driver-job-sms.ts`, a `handovers` row with
  `code_holder = 'driver'`, good until `dropoff_at`). The driver reads it
  to the renter, who enters it on the trip page
  (`POST /bookings/{id}/driver-code`, keyed, audited). A right code
  completes the pickup in one step and the booking goes `active` - there
  is no car of the merchant's to check over, and the owner's login is not
  needed at the roadside. Same 4 digits and 5 tries; a spent code falls
  back to the owner's handover above. Car and car + driver bookings are
  unchanged (`code_holder = 'hirer'`, emailed to the renter).
- **The return leg has no code.** The merchant is taking their own car
  back, so there's nobody to authenticate. `createHandover` with
  `kind: "return"` opens at `otp_verified`, `required` =
  `["condition", "confirm"]`; `verifyHandoverOtp` on a return is 409
  `otp_not_required`. The client drives the modal off `handover.required`.
- **This is a reduced version of the spec's protocol** (QR for proximity +
  OTP for identity, both sides confirming a joint condition report). The
  QR step is skipped and confirmation is single-sided; `Handover.required`
  and `.state` are shaped so the full protocol slots in without a schema
  change.

### Deposit, claims and reports

- **The deposit hold is two clocks, not a bug**: 24h after return
  normally; filing a claim extends it to 48h from `bookings.returned_at`
  (`CLAIM_DEPOSIT_HOLD_HOURS`) while CRAL reviews.
- **The booking sweep ends the hold** (HS2, 2027-01-02;
  `bookings/service.ts#releaseEndedDepositHolds`, every 5 minutes): a
  `completed` booking past its `deposit_release_at` gets `deposit_released`
  and one `booking.deposit_hold_released` audit row. Nothing set it before,
  so no hire was ever payable. It moves no money, and runs for unpaid hires
  too. A null `deposit_release_at` (seeded rows) stays out. A claim can't
  extend a hold that has been released (409 `claim_window_closed`).
- **Reports are `claim` (money) or `conduct` (no money).** A claim is
  capped at the deposit held; anything above escalates to a dispute
  (`dsp_`, no disputes table yet) instead of being dropped. All of this is
  server-side; the merchant never sees the deposit or the cap
  (`merchant-portal.md`). Merchant copy says "you have 14 days to report
  an issue"; the window error is `claim_window_closed`.
- **A damage claim needs pickup condition photos on file**
  (`has_pickup_condition_photos`).

### Ratings

`ratings` table (`rev_`, `ratee_type` = `hirer` | `merchant`, `stars` 1-5,
unique `(booking_id, rater_id, ratee_type)`).
`lib/ratings.ts#ratingSummaries` batches `AVG`/`COUNT` so a list stays one
query. Summaries are `{ average, count } | null` - **null, never
all-zero**, until someone rates. Merchants rate hirers
(`BookingSummary.hirer_rating`, `HirerHistory.average_rating` +
`rating_count`); `GET /merchant/profile` carries `merchant_rating`. The
renter-side flow that writes `ratee_type = "merchant"` isn't built yet
(only `seed:demo` and `seed:ratings` write those). Shared
`components/portal/RatingBadge.tsx` (glyph + number, never colour alone).
The customer car page shows real per-car ratings.

`seed:ratings` (owner's call, 2026-12-10) puts ratings on the `seed:hire`
and `seed:parts` data, local and dev only: completed hires rated in either
direction and completed parts orders with reviews, some left unrated. It
has no production mode, because invented stars there would be a fabricated
trust signal. Its hires keep `deposit_released` false, so they are never
payable and stay under "clearing" on the seed merchants' payouts; its parts
orders show as owed but cannot be cut, because a seed merchant has no
verified phone - never give one a phone. Run order: `seed:hire`,
`seed:parts`, `seed:ratings`; clear in the reverse order.

### Hirer trust

**Never fabricate a trust signal.** An early pass hardcoded
`id_verified: true` on the hirer; that's exactly what this product says
never to do. Ops' booking view derives `hirer_id_verified` from the
renter's ID documents being accepted (`RENTER_DOC_KINDS`, all `ok`). The
merchant's `HirerHistory` has no such field; add one only from that same
real source.

### Hiring units (day / hour / trip)

Three units for cars (`vehicles.hiring_unit`): `day` (default), `hour`
(mainly machinery), `trip` (mainly trucks) - "mainly", nothing hard-locks
a unit to a category. Trucks add `km` and `tonne` (`trucks.md`).

- `daily_rate_amount` keeps its meaning and is always set;
  `hourly_rate_amount` / `trip_rate_amount` are nullable. Merchants set
  the unit in the Price & availability modal (`VehicleDetail.tsx`
  `PriceModal`), not at onboarding.
- **`hour` is switched off for vehicles.** The booking flow only collects
  dates and `hire-dates.ts#hireInstants` turns a range into 09:00-to-close
  across every day, so an hourly listing would bill the nights between.
  `updatePriceAvailability` refuses it (422 `hiring_unit_unavailable`);
  the modal offers day/trip (`SELECTABLE_UNITS`). The column, rate and
  pricing branch stay. To switch it on: build a real time-of-day picker,
  then drop the 422 - never the other way round. (Drivers have hourly
  live, with time pickers: `drivers.md`.)
- **A trip listing needs its trip rate** (422 `trip_rate_required`), or it
  would go live at KES 0.
- `customer-bookings/service.ts#unitPricingBasis` is the one place that
  picks rate + quantity: `day` = `daysBetween` (the only unit with a
  minimum-hire gate), `hour` = `hoursBetween` rounded up (min 1), `trip` =
  quantity 1 whatever the dates.
- `bookings.rate_unit` / `rate_quantity` are a **display-only snapshot**
  ("8 hours"). `BookingSummary.days` stays the calendar-day span.
- **Pre-submit totals are the API's own quote** (Phase 7 C3,
  `GET /catalog/vehicles/{id}/quote`, `customer-bookings/service.ts#quoteHire`).
  It runs `createBooking`'s own checks and pricing (`resolveHire`,
  `priceHireLegs`, `computeBookingPricing`, extracted, not copied), returns
  gross per leg and a total equal to the `total_due` the booking(s) get,
  and never commission. It does not check availability: the request may
  still 409 `dates_unavailable`. The client formats cents only; the old
  `hiring-units.ts#quoteTotal` is gone. A driver alone is priced the same
  way by `GET /catalog/drivers/{id}/quote` (`quoteDriver`, Phase 7 C4: the
  unit the renter picked, `driver_unavailable` left to the request);
  `drivers-api.ts#driverQuote` is gone. The unit label
  (`KES X / trip`) follows the listing everywhere.
- The public catalog's price sort/filter uses `daily_rate_amount` across
  units: an approximate signal, not a price claim.

## Payouts

Contract `openapi/merchant-payouts.yaml` (+ `openapi/admin-payouts.yaml`
for Ops); code `modules/payouts/`, `modules/admin-payouts/`,
`apps/merchant/src/pages/Payout*`, `apps/admin/src/pages/payouts/`.

- **Runs are cut on a schedule and paid by Finance in Ops.**
  `modules/payouts/schedule.ts` + `jobs/payout-cut.ts` (06:00 Nairobi
  daily) cut one run per approved, active merchant with payable bookings
  whose day it is: M-Pesa `weekly` = Monday, `monthly` = the 1st, bank
  always the 1st. The destination is read then and frozen on the run
  (M-Pesa = verified `users.phone`; bank = the merchant's account). A
  merchant with no valid destination is skipped and logged. **Cutting
  never moves money**; Finance pays a run from Ops
  (`POST /admin/payout-runs/{id}/pay`, Idempotency-Key, audited
  `payout_run.pay`), which goes out through `lib/disbursements.ts`
  (`payments.md`). `POST /admin/payout-runs {merchant_id}` cuts one now
  (API only).
- **A hire is payable when it is completed, released and paid in full** (HS2):
  `payouts/service.ts#wherePayableHire` is the one copy, read by
  `payableBookings` and the daily cut's `EXISTS`. Paid means
  `bookings.payment_request_id` names a payment whose `purpose` is `full`; a
  late or duplicate payment never sets it. `POST /bookings/{id}/pay` also
  accepts `deposit` (15%), and a hire with only that paid is never payable
  and not "clearing" (owner's call, 2027-01-02: "Full payment only"). Hires completed before HS2 follow the same rule: the paid ones
  become payable at the first sweep, the unpaid ones never do. A payable
  fixture needs `test/helpers.ts#markBookingPaid`.
- **"Clearing" counts hires paid in full only**, on Payouts and the dashboard. "On
  hire" still counts every active booking, paid or not.
- **`cutPayoutRun` is the single place that decides what a run
  contains.** A second copy of those rules is how a merchant gets paid
  twice.
- **Garage orders join the same runs** (Phase 4 GS3): a completed order
  becomes a line with `order_id` (unique too) through the same
  `cutPayoutRun`; `payoutPosition` counts them (`garage.md`).
- **A booking pays out exactly once**: `payout_run_lines.booking_id` is
  globally unique. The service checks first for a clean error; the
  constraint is what holds under concurrency.
- **Line amounts are snapshots and totals are their sum**, never
  recomputed from `COMMISSION_RATE`. Lines denormalise hirer name,
  registration and dates so they render if a booking is archived.
- **Statuses**: `scheduled / processing / paid / failed` (`PAYOUT_STATUS`
  in the merchant `status.ts`). `settleDisbursement` moves a run to `paid`
  or `failed` and notifies the merchant; `payout_runs.provider_code` holds
  the provider's transaction code.
- **"Next payout" counts scheduled runs and payable-but-uncut bookings**,
  so the tile and the run beneath it agree. The next run is a live
  projection, never stored (a stored projection needs a reconciliation
  job). `payoutPosition` is the one source (`merchant-portal.md`,
  Dashboard).
- **Receipt is a PDF, statement is CSV**: a receipt is forwarded to a bank
  or accountant, a statement wants a spreadsheet. `pdfkit`. Both download
  through `apiBlob` in `apps/merchant/src/lib/api.ts`, which keeps the
  bearer header; a plain `<a href>` would save a 401 page.
- **The receipt's palette is the one copy of brand hexes in the backend**
  (`modules/payouts/receipt-pdf.ts`): `@cral/ui` pulls in React, which the
  API must not bundle. A brand v3 means updating those five values with
  `tokens.ts`.
- **Payout copy names the real destination** (`destinationPhrase`), not
  "M-Pesa" for a bank run.
- **"Query this payout" is real**: a `payout_queries` row + its
  `audit_log` row in one transaction, then a support email after commit
  (a bounced email must not lose the query). Idempotent.
- The "Fees" card shows fees only (no deposits, no percentage).

## Code anchors

- Merchant serializers drop the deposit: `serializeDetail`, contract `BookingDetail`, client `bookings-api.ts`; the column `bookings.deposit_amount` stays.
- `merchant_net` is the merchant's share; `bookings.rate_quantity` was backfilled for day bookings made before units existed.
- Ratings written by `rateHirer`.
