# Hire Safety Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement one PR of this plan per fresh session. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One renter at a time holds a car or driver, pays within a deadline, picks up only after paying, and the owner is paid.

**Architecture:** A booking keeps the status `confirmed`; new columns say which step of the hold it is on and when that step ends. One library, `lib/booking-hold.ts`, owns the deadlines, and one library, `lib/hire-dates.ts`, owns the overlap check and row locks. The existing booking sweep starts, reminds and releases. Deadlines and the pickup payment check sit behind one Ops switch; everything else is always on.

**Tech Stack:** Express, TypeScript, Knex/PostgreSQL, Zod, BullMQ, Vitest + Supertest; Vite + React portals on `@cral/ui/v2`.

**Spec:** [`docs/superpowers/specs/2026-12-30-hire-safety-design.md`](../specs/2026-12-30-hire-safety-design.md) (approved 2026-12-30)

## Global Constraints

- Branch from `origin/develop` (this plan was read against `ca37358`, #204). The local `develop` may be behind.
- Papers deadline: 24 hours after accept, or the end of the hire if sooner.
- Pay deadline: 12 hours after the step starts, or the pickup time if sooner, but always at least 1 hour.
- A hold with a payment prompt less than 15 minutes old and undecided is not released.
- "Paid" means `bookings.payment_request_id IS NOT NULL`, everywhere.
- The switch is off by default in production and on everywhere else.
- Contract first; audit rows in the same transaction; notifications are enqueued after commit; UTC stored, Nairobi shown.
- Merchants never see the commission percentage or the deposit.
- No AI attribution in commits or PRs (CLAUDE.md).
- **How this repo runs a task:** the build session writes the test before the code, but does not run `tsc`, `eslint`, the tests or the build. `shipper` runs `npm run gate`, commits and merges to `develop`. So the steps below have no "run it" or "commit" step; each PR ends with the hand-off.

## Review Focus

1. **Payment and release at the same moment:** the renter is either paid with the dates kept, or released with one full refund. Never both, never neither. (Task 3, Task 7)
2. **Switch turned off, then on weeks later:** old deadlines must not release bookings the moment it is turned back on. (Task 5)
3. **Same-day hire accepted at 3 pm:** pickup is stored as 09:00, already past; the renter still gets 1 hour to pay. (Task 6)
4. **Two renters accept quotes for one truck at once:** one is confirmed; the other is told the dates are taken and keeps their quote. (Task 1)
5. **Renter replaces a cleared licence to buy time:** the deadline does not move. (Task 6)

## File map

| File | Responsibility |
|---|---|
| `apps/api/src/lib/hire-dates.ts` (new) | Lock vehicle/driver rows, find overlaps |
| `apps/api/src/lib/booking-hold.ts` (new) | Hold deadlines and step changes; the only writer of `hold_*` |
| `apps/api/src/lib/hire-settings.ts` (new) | The "require payment" switch |
| `apps/api/src/lib/booking-closed.ts` (new) | What follows when a booking closes: handovers, linked half, waiting requests |
| `apps/api/src/modules/bookings/hold-sweep.ts` (new) | Start missed clocks, remind, release |
| `bookings/service.ts`, `customer-bookings/service.ts`, `payments/service.ts` | Call the above; no rules of their own |
| `lib/refunds.ts`, `payouts/service.ts`, `payouts/schedule.ts` | Refund choice, payable rule |

---

## PR HS1: Bookings can't collide, skip steps or keep stray money

Branch `feature/hire-safety-1`. Always on. Commit the spec and this plan with it, and add rows HS1 to HS5 to `docs/plans/verticals-roadmap.md`.

### Task 1: One renter per car or driver

**Files:**
- Create: `apps/api/src/lib/hire-dates.ts`
- Modify: `modules/bookings/service.ts` (`confirmBooking`, `declineBooking`, `cancelBooking`), `modules/customer-bookings/service.ts` (`createBooking`, `acceptQuote`)
- Test: `modules/bookings/__tests__/hire-dates.test.ts`

**Interfaces:**
- Produces: `findDateClash(conn, b: { id?: string; vehicle_id: string | null; driver_id: string | null; pickup_at: Date; dropoff_at: Date }): Promise<{ kind: "vehicle" | "driver"; booking: BookingRow } | null>`
- Produces: `lockAndAssertDatesFree(trx, b): Promise<void>`. Locks the vehicle row, then the driver row (`FOR UPDATE`, always that order), then throws 409.

- [ ] **Step 1: Write the tests**

```ts
it("two accepts at once: one 200, one 409 dates_unavailable, one confirmed row")   // Promise.all on two overlapping `requested` bookings
it("same for two bookings sharing only a driver")
it("an accept and an accept-quote at once: one wins; the loser's quote stays `quoted`")
it("back-to-back hires (A.dropoff_at === B.pickup_at) can both be accepted")
it("accept after the renter withdrew: 409 already_answered, status stays cancelled")
it("decline and cancel are 409 when the status changed after it was read")
```

- [ ] **Step 2: Implement.** Overlap = other booking `confirmed`/`active`, `pickup_at < dropoff` and `dropoff_at > pickup`, id not this one: today's `createBooking` test, moved. `createBooking` calls `findDateClash` and keeps its codes (`dates_unavailable`, `driver_unavailable`). Accept and accept-quote call `lockAndAssertDatesFree` first inside their transaction and always answer `dates_unavailable`. Accept, decline and cancel add `status: booking.status` to their `WHERE`; zero rows throws 409 `already_answered` (accept, decline) or `booking_not_cancellable` (cancel).

### Task 2: No skipped code, no revived booking

**Files:**
- Modify: `modules/bookings/service.ts` (`logHandoverCondition`, `confirmHandover`, `completeHandover`, `cancelBooking`), `modules/customer-bookings/service.ts` (`cancelMyBooking`)
- Create: `apps/api/src/lib/booking-closed.ts`
- Test: `modules/bookings/__tests__/handover-safety.test.ts`

**Interfaces:**
- Produces: `closeOpenHandovers(trx, bookingId: string): Promise<void>`. Every handover not `completed`/`expired`/`failed` becomes `expired`.

- [ ] **Step 1: Write the tests**

```ts
it("condition on a pickup still at otp_sent: 409 code_not_verified, state unchanged")
it("condition on a return needs no code")
it("cancel while a pickup is open: completing it is 409 and the booking stays cancelled")
it("the renter's own cancel closes the open pickup too")
it("completing the same handover twice at once activates the booking once")   // different Idempotency-Keys, one audit row
```

- [ ] **Step 2: Implement.** The condition step accepts `otp_verified` or `condition_logged`. `completeHandover` updates the handover `WHERE state = 'confirmed'` and the booking `WHERE status = 'confirmed'` (pickup) or `'active'` (return); zero rows is 409 `booking_changed` and rolls back. Both cancels call `closeOpenHandovers`.

### Task 3: Late, duplicate and refunded payments

**Files:**
- Create: `apps/api/src/db/migrations/20261230090000_booking_payment_refunds.ts`
- Modify: `lib/refunds.ts`, `modules/payments/service.ts` (`applySettlement`)
- Test: `modules/payments/__tests__/booking-settlement.test.ts`
- Docs: `docs/decisions/payments.md` (close open item B for bookings)

**Interfaces:**
- Produces: `RefundReason` gains `"booking_closed" | "booking_duplicate"`.
- Produces: `recordBookingPaymentRefund(trx, input: { bookingId: string; paymentRequestId: string; reason: "booking_closed" | "booking_duplicate"; requestId: string | null; ip: string | null }): Promise<string | null>`

- [ ] **Step 1: Write the tests**

```ts
it("payment for a cancelled booking: one full refund, reason booking_closed; payment_request_id stays null")
it("same for an expired booking")
it("second successful payment: refunded as booking_duplicate; the first stays on the booking")
it("payment landing on a completed, unpaid hire is applied, not refunded")
it("after a duplicate was refunded, cancelling refunds the original in full")
it("two late payments for one closed booking give two refunds")
it("the same callback twice gives one refund")
it("cancel and settlement at once: cancelled, with exactly one full refund")
```

- [ ] **Step 2: Migration.** Replace the unique constraint on `refunds (booking_id, reason)` with two partial unique indexes: `refunds_booking_reason` on `(booking_id, reason)` where `booking_id IS NOT NULL AND reason NOT IN ('booking_closed','booking_duplicate')`, and `refunds_booking_payment_reason` on `(payment_request_id, reason)` where `booking_id IS NOT NULL AND reason IN ('booking_closed','booking_duplicate')`.
- [ ] **Step 3: Implement.** `applySettlement` locks the booking row after the payment row. If `payment_request_id` is already set: duplicate. If the status is `confirmed`, `active` or `completed`: apply. Otherwise: closed. Refund ids join the existing `refundsToSend`, which currently looks refs up as orders; carry the booking ref instead. `recordRefund` reads the payment in `bookings.payment_request_id`, and its `onConflict` must name the new partial index.

**Hand-off HS1.**

---

## PR HS2: Owners are paid for paid hires

Branch `feature/hire-safety-2`.

### Task 4: Release the hold after return, and pay only what was paid

**Files:**
- Modify: `modules/bookings/service.ts`, `modules/payouts/service.ts` (`payableBookings`, `payoutPosition`), `modules/payouts/schedule.ts`, `jobs/booking-expiry.ts`
- Test: `modules/payouts/__tests__/payable-hires.test.ts`; fixtures in the payouts, admin-payouts and dashboard tests that insert payable bookings now need a payment
- Docs: `docs/decisions/bookings-payouts.md`

**Interfaces:**
- Produces: `releaseEndedDepositHolds(now?: Date): Promise<number>` in `modules/bookings/service.ts`
- Produces: `wherePayableHire(qb, alias: string)` in `modules/payouts/service.ts`: `completed`, `deposit_released`, paid. Used by `payableBookings` and the schedule's `EXISTS`.
- Produces: test helper `markBookingPaid(bookingId: string): Promise<string>` in `test/helpers.ts`; inserts a `success` payment for the gross, sets `payment_request_id`, returns the payment id.

- [ ] **Step 1: Write the tests**

```ts
it("a paid, returned hire is payable once its 24 h hold has passed, not before")
it("a claim moves that to 48 h after return")
it("an unpaid completed hire is released but never payable, and is in no run")
it("a second sweep changes nothing and writes no second audit row")
it("clearing counts paid confirmed/active/completed hires only")
it("the daily cut puts the paid hire on one run line with its merchant_net_amount")
```

- [ ] **Step 2: Implement.** Conditional update on `completed`, not released, `deposit_release_at <= now`; audit action `booking.deposit_hold_released`, one row per booking. Seeded rows have a null `deposit_release_at` and stay out. Run it from the booking-expiry worker.

**Hand-off HS2.** The owner should know: past paid hires become payable at the first sweep. Nothing is sent until Finance presses Pay.

---

## PR HS3: The hold

Branch `feature/hire-safety-3`. API only. Add to `/srv/cral-dev/.env` before merge: `HIRE_PAYMENT_REQUIRED_DEFAULT=on` (dev runs `NODE_ENV=production`).

### Task 5: The switch and the columns

**Files:**
- Create: `apps/api/src/db/migrations/20261230100000_booking_holds.ts`, `apps/api/src/lib/hire-settings.ts`
- Modify: `modules/admin-settings/routes.ts`, `modules/bookings/db-types.ts`, `openapi/admin-settings.yaml`, `.env.example`, `apps/api/vitest.config.ts` (pin `HIRE_PAYMENT_REQUIRED_DEFAULT: "on"`)
- Test: `lib/__tests__/hire-settings.test.ts`

**Interfaces:**
- Produces on `BookingRow`: `hold_step: "papers" | "pay" | null`, `hold_due_at: Date | null`, `hold_restarted: boolean` (default false), `hold_reminded_at: Date | null`, `close_reason: "papers_not_cleared" | "not_paid" | null`. Index on `hold_due_at` where not null.
- Produces: `isHirePaymentRequired(conn?): Promise<boolean>`, `putHirePaymentRequired(required: boolean, admin): Promise<boolean>`, `setHireSettingsKeyForTests(key: string)`. Row key `hire.payment_required`.
- Produces: `GET`/`PUT /admin/settings/hire` with body `{ payment_required: boolean }`. Any Ops role reads; `admin_super` writes.

- [ ] **Step 1: Write the tests**

```ts
it("defaults off in production, on elsewhere; HIRE_PAYMENT_REQUIRED_DEFAULT wins")
it("only admin_super can change it; the change is audited as settings.hire_payment_required_updated")
it("turning it off clears hold_step, hold_due_at and hold_reminded_at on confirmed bookings")
```

- [ ] **Step 2: Implement** on the pattern of `lib/launch.ts`, without its cache: money rules read the current value. The third test must not touch other files' bookings in the shared database, so the clearing function takes an optional list of booking ids, as `cutDuePayoutRuns` does with merchants.

### Task 6: Deadlines and step changes

**Files:**
- Create: `apps/api/src/lib/booking-hold.ts`
- Modify: `lib/renter-papers.ts`, `confirmBooking`, `acceptQuote`, `modules/admin-renters/service.ts` (`decideRenterDocument`), `modules/payments/service.ts` (`initiatePayment`)
- Test: `lib/__tests__/booking-hold.test.ts`, `modules/bookings/__tests__/hold.test.ts`

**Interfaces:**
- Produces, pure: `papersDeadline(start: Date, dropoffAt: Date): Date`, `payDeadline(start: Date, pickupAt: Date): Date`
- Produces: `startHold(trx, booking: BookingRow, now: Date): Promise<BookingRow>`. Does nothing when the switch is off or the booking is paid.
- Produces: `startPayClockIfCleared(trx, bookingId: string, now: Date): Promise<BookingRow | null>`. Papers to Pay; null when nothing changed.
- Produces: `returnToPapers(trx, bookingId: string, now: Date): Promise<BookingRow | null>`. Pay to Papers, once per booking.
- Produces: `holdOf(b: BookingRow): { step: "papers" | "pay"; due_at: string } | null`. Null when paid or not `confirmed`.
- Changes: `papersFor`, `papersNeededForBooking` and `bookingPapers` take an optional last argument `conn`, so they can read inside a transaction. A linked half counts as a driver only when it has one and is not `declined`, `cancelled` or `expired`.

- [ ] **Step 1: Write the tests**

```ts
// pure; times in UTC
expect(payDeadline(d("2027-01-04T10:00Z"), d("2027-01-08T06:00Z"))).toEqual(d("2027-01-04T22:00Z")); // 12 h
expect(payDeadline(d("2027-01-04T20:00Z"), d("2027-01-05T06:00Z"))).toEqual(d("2027-01-05T06:00Z")); // pickup sooner
expect(payDeadline(d("2027-01-04T12:00Z"), d("2027-01-04T06:00Z"))).toEqual(d("2027-01-04T13:00Z")); // same day: 1 h
expect(papersDeadline(d("2027-01-04T10:00Z"), d("2027-01-09T15:00Z"))).toEqual(d("2027-01-05T10:00Z")); // 24 h
expect(papersDeadline(d("2027-01-04T10:00Z"), d("2027-01-04T15:00Z"))).toEqual(d("2027-01-04T15:00Z")); // hire ends sooner

it("accept with cleared papers starts at pay; without, at papers")
it("accepting a quote starts the hold the same way")
it("clearing the ID alone does not start the clock when a licence is needed; clearing both does, on every waiting booking")
it("Ops rejecting a paper that was `ok` during pay returns to papers with 24 h; a second time leaves the deadline")
it("Ops rejecting a paper that was `pending` moves nothing")
it("the renter replacing a cleared paper moves nothing, and pay is 422 papers_not_cleared")
it("pay after the pay deadline is 409 hold_ended, before any sweep")
it("switch off: accept sets no hold and pay has no deadline")
```

- [ ] **Step 2: Implement.** `decideRenterDocument` calls `startPayClockIfCleared` (accept) or `returnToPapers` (reject, only if the document was `ok`) for that renter's `confirmed`, unpaid bookings, in its transaction.

### Task 7: Sweep, release and waiting requests

**Files:**
- Create: `apps/api/src/modules/bookings/hold-sweep.ts`
- Modify: `lib/booking-closed.ts`, `expireStaleBookingRequests`, `applySettlement`, `jobs/booking-expiry.ts`
- Test: `modules/bookings/__tests__/hold-sweep.test.ts`

**Interfaces:**
- Consumes: Task 6 functions, `closeOpenHandovers`, `recordBookingPaymentRefund`.
- Produces: `sweepHolds(now?: Date, onlyBookingIds?: string[]): Promise<{ started: number; reminded: number; released: number }>`
- Produces in `booking-closed.ts`: `overlappingRequests(trx, booking): Promise<BookingRow[]>` (`requested`, `quote_requested`, `quoted`, same vehicle or driver); `declineDatesTaken(trx, booking): Promise<string[]>` (notification ids; sets `declined`, `decline_reason_code: "dates_taken"`); `reopenWaitingRequests(trx, booking, now): Promise<string[]>`.

- [ ] **Step 1: Write the tests**

```ts
it("releases a pay hold past its deadline: expired, close_reason not_paid, no refund row, handovers closed")
it("releases a papers hold past 24 h with papers_not_cleared")
it("never releases a paid booking")
it("waits while a prompt under 15 minutes old is pending; releases once it is older")
it("release and settlement at once: either paid and confirmed, or expired with one booking_closed refund")
it("gives a confirmed, unpaid, unfinished booking with no hold 24 h; leaves one whose hire is over alone")
it("moves a papers hold to pay when the clearing decision was missed")
it("reminds once, with 2 h or less left, only if the pay window was over 3 h")
it("a waiting request past its 12 h does not expire while another booking has a live hold; it does once its own pickup passes")
it("on release or cancel, waiting requests get 12 h and open quotes 48 h from now")
it("on payment, overlapping requests are declined with dates_taken and their renters notified; other dates are untouched")
it("switch off: does nothing")
```

- [ ] **Step 2: Implement.** The release is one conditional update (`confirmed`, unpaid, `hold_due_at <= now`) and sets the same money columns as the existing expiry. "Live hold" means `confirmed`, unpaid, `hold_due_at` set. `declineDatesTaken` runs in the settlement transaction whether the switch is on or off. Every release writes audit `booking.hold_released` and a timeline event.
- [ ] **Step 3: Sweep every 5 minutes.** `scheduleBookingExpirySweep` first removes any repeatable job on its queue whose interval is not 5 minutes; otherwise the old 15-minute one keeps running as well.

### Task 8: Paid before pickup, linked halves, stuck hires, messages

**Files:**
- Modify: `createHandover`, `completeHandover`, `declineBooking`, `cancelBooking`, `cancelMyBooking`, `expireStaleBookingRequests`, `hold-sweep.ts`, `lib/booking-closed.ts`, `applySettlement`
- Create: `apps/api/src/lib/booking-notices.ts`
- Test: `modules/bookings/__tests__/paid-pickup.test.ts`, `stuck-hire.test.ts`; existing handover tests use `markBookingPaid`
- Docs: `bookings-payouts.md`, `drivers.md`, `payments.md`, `deploy.md` (the new env key)

**Interfaces:**
- Produces: `onBookingClosed(trx, booking, now): Promise<{ merchant: Array<{ merchantId: string; id: string }>; renter: string[] }>`. Closes handovers, reopens waiting requests, tells the renter about the linked half and calls `returnToPapers` on it when a licence is now needed. Called by decline, both cancels, request expiry and hold release.
- Produces: `isStuckHire(booking, conn?): Promise<boolean>`. `confirmed`, paid, and either papers not cleared or the linked half `declined`/`cancelled`/`expired`.
- Produces: `canRenterCancel(booking, conn?): Promise<boolean>`

- [ ] **Step 1: Write the tests**

```ts
it("opening or completing a pickup on an unpaid booking is 409 booking_not_paid; with the switch off it is allowed")
it("stuck because Ops withdrew a paper: the renter cancels after pickup time and gets 100% back")
it("stuck because the driver half was declined: same")
it("the owner cancelling a stuck hire late: 100% back, no fee, commission 0, merchant net 0")
it("the owner cancelling a paid, not stuck hire late: 25% kept, as today")
it("the renter cancelling a paid, not stuck hire after pickup time: 409, as today")
it("the owner cancelling an unpaid booking late records no fee and no refund")
it("one linked half closing leaves the other confirmed and notifies the renter")
it("a self-drive car whose driver half closed now needs the licence")
it("paid: owner and renter are notified; renter cancels: the owner is notified")
```

- [ ] **Step 2: Implement** the messages in the spec's table through `notify()`, in one place, `booking-notices.ts`. Deadlines are Nairobi time, as "Thu 6:40 pm". The accept email carries the step and deadline.

**Hand-off HS3.** The owner needs to know that production behaves as before until the switch is on, except for the always-on rules.

---

## PR HS4: What the renter sees

Branch `feature/hire-safety-4`.

### Task 9: Renter contract and trip page

**Files:**
- Modify: `openapi/customer-bookings.yaml`, `modules/customer-bookings/service.ts` (`serializeDetail`, `detailOf`)
- Create: `apps/customer/src/lib/hold-view.ts`
- Modify: `apps/customer/src/lib/{bookings-api,trip-status,booking-road}.ts`, `components/booking/{PayPanel,PayStage}.tsx`, `pages/TripDetail.tsx`
- Test: `modules/customer-bookings/__tests__/hold-fields.test.ts`, `apps/customer/src/lib/__tests__/hold-view.test.ts`

**Interfaces:**
- Consumes: `holdOf`, `canRenterCancel`, `findDateClash`.
- Produces on the renter's booking detail: `hold: { step, due_at } | null`; `dates_held: boolean` (an open request whose dates another renter holds); `close_reason`; `can_cancel: boolean`; `pickup_address: string | null`; `money_back: "none" | "checking" | "on_its_way" | "sent" | "problem"`.
- Produces: `holdView(b, now: Date): { title: string; body: string; canPay: boolean } | null`

- [ ] **Step 1: Write the tests**

```ts
it("pickup_address is null before payment and the vehicle's live address after; null on trucks and driver-only bookings")
it("another renter gets 404, as today")
it("money_back: none when nothing was paid; checking while a prompt is pending; on_its_way / sent / problem follow the refund")
// hold-view
expect(holdView(papers, now)!.title).toBe("Dates held for you");
expect(holdView(pay, now)!.body).toBe("Pay by Thu 6:40 pm or the dates are released.");
expect(holdView(payPastDue, now)!.canPay).toBe(false);
expect(holdView(releasedUnpaid, now)!.body).toBe("These dates were released because payment didn't arrive in time. Nothing was charged.");
expect(holdView(releasedChecking, now)!.body).not.toContain("Nothing was charged");
expect(holdView(waiting, now)!.body).toContain("Someone else has these dates for now");
```

- [ ] **Step 2: Implement.** A paid car or machine with no address set shows the county and "Contact CRAL support for the exact place." "Request again" links to the listing. Cancel shows only when `can_cancel`. The page reads again when `due_at` passes. No canvas covers these states: build from the existing v2 trip components and say so in the PR.

**Hand-off HS4.**

---

## PR HS5: What owners and Ops see

Branch `feature/hire-safety-5`.

### Task 10: Merchant booking page

**Files:**
- Modify: `openapi/merchant-bookings.yaml`, `modules/bookings/service.ts` (`serializeDetail`), `apps/merchant/src/lib/{bookings-api,booking-view}.ts`, `pages/BookingDetail.tsx`, `components/bookings/BookingSheets.tsx`
- Test: `apps/merchant/src/lib/__tests__/booking-view.test.ts`, and the API's `hold.test.ts`

**Interfaces:**
- Produces on the merchant detail: `hold` (as Task 9), `payment_required: boolean`, `dates_held: { until: string | null } | null`, `close_reason`.
- Changes: `nextAction` also reads `payment_state`, `payment_required`, `dates_held`. Produces `holdLine(b, now: Date): string | null`.

- [ ] **Step 1: Write the tests**

```ts
expect(holdLine(papers, now)).toBe("Dates held. CRAL is checking the renter's papers (until Thu 9:00 am).");
expect(holdLine(pay, now)).toBe("Waiting for payment until Thu 6:40 pm.");
expect(holdLine(paid, now)).toBe("Paid.");
expect(holdLine(waiting, now)).toBe("Held for another renter until Thu 6:40 pm.");
expect(nextAction(confirmedUnpaid, now)).toBeNull();
expect(nextAction(confirmedPaid, now)).toEqual({ kind: "pickup", label: "Start the hire" });
expect(nextAction({ ...confirmedUnpaid, payment_required: false }, now)).toEqual({ kind: "pickup", label: "Start the hire" });
expect(nextAction(requestedButHeld, now)).toBeNull();
```

- [ ] **Step 2: Implement.** Decline stays available on a held request. Another renter's name is never shown.

### Task 11: Ops booking page, renter queue and the switch

**Files:**
- Modify: `openapi/{admin-bookings,admin-renters}.yaml`, `modules/admin-bookings/service.ts`, `modules/admin-renters/service.ts` (`listRenters`), `apps/admin/src/lib/{bookings-api,renters-api,orders-view}.ts`, `pages/{BookingDetail,Renters}.tsx`, `pages/settings/ServicesTab.tsx`
- Create: `apps/admin/src/lib/hire-settings-api.ts` (pattern: `launch-api.ts`)
- Test: the admin-renters API tests, `apps/admin/src/lib/__tests__/orders-view.test.ts`

**Interfaces:**
- Produces: `hold` and `close_reason` on the Ops booking detail; `holding_until: string | null` on each renter row (the soonest `papers` deadline of that renter).

- [ ] **Step 1: Write the tests**

```ts
it("waiting sort: pending renters holding a car come first, soonest deadline first, then today's order")
it("the cursor neither skips nor repeats a renter across that boundary")   // limit 1, walk every page
it("holding_until is null once the hold moves to pay, is paid or is released")
```

- [ ] **Step 2: Implement.** `sortValue`'s string gains a leading holding group; "waiting" sorts descending, so the deadline part must be inverted to put the soonest first. The switch goes in Settings, Services, for `admin_super`, with a confirm sheet reading: "Turn this on only after one real payment and one real refund have gone through."

### Task 12: Pre-switch checks for the owner

**Files:**
- Modify: `docs/decisions/bookings-payouts.md`

- [ ] **Step 1: Add two read-only queries**, in the style of "Checking refunds" in `payments.md`: pairs of `confirmed`/`active` bookings that overlap on one vehicle or driver; and `active`/`completed` bookings with no `payment_request_id`. Give ref, dates, status and amount.
- [ ] **Step 2: Add the order for production:** payments working, one real payment, one real refund, run both queries and settle what they show, then turn the switch on.

**Hand-off HS5.** Then, on the dev site, a person takes one car hire and one truck hire through all three portals with sandbox payments: accept, clear papers, pay, pickup code, return. They also let one hold run out.
