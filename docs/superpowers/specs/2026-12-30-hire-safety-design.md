# Hire safety: hold the dates, pay in time, pay the owner

Status: **approved by the owner**, 2026-12-30, with the full-refund rule for
stuck hires. Nothing here is built.
Written against `origin/develop` at #204 (`ca37358`).

Items marked **(call)** were chosen by the writer, not the owner.

## Why

The 2026-12-30 review found that hire can lose bookings and money:

1. An owner can accept two requests for the same car and dates.
2. A hire can run from pickup to completed with no payment and no pickup code.
3. A completed hire is never paid out: payouts need `deposit_released`, and
   nothing in the live code sets it.
4. A booking cancelled while a pickup is open becomes `active` again.
5. The renter never sees the pickup address.

1, 2 and 4 were reproduced against the API. In 2, the unpaid completed hire
was also not payable after its hold passed, which shows 3.

## Goals

- One car, or one driver, is never promised to two renters for the same time.
- The first request accepted holds the dates, and only for a limited time.
- A renter never loses the dates because CRAL was slow, within a 24-hour cap.
- No pickup without payment and the pickup code.
- A paid, completed hire reaches the owner's next payout run.
- Money that arrives for a booking that is closed goes back.

## Non-goals

- Switching on real payments, payouts or refunds in production.
- Ops cancelling or refunding a hire; an alert for failed refunds.
- Changing the 25% late-cancellation rule beyond the stuck-hire case below, or paying the owner's share of it.
- Showing the owner's phone number to the renter.
- Hourly vehicle hire, garage, parts or car sales.

## Anti-goals

- Releasing dates from a renter who has paid, or whose payment is still being
  decided.
- Telling an owner that money is coming when nobody has paid.

## Constraints

- **Money must work in production before the clock runs there.** With the
  `console` payment adapter no one can pay, so every accepted hire would be
  released; with the `console` payout adapter every refund fails. So the
  payment-dependent rules sit behind a switch (next section).
- CLAUDE.md conventions apply: contract first, audit rows in the same
  transaction, UTC in storage, Nairobi for display, no commission percentage
  and no deposit shown to merchants.
- `applySettlement`, `cutPayoutRun` and `lib/disbursements.ts` stay the only
  copies of their rules.

## Approaches

| | How it works | Trade-off |
|---|---|---|
| **A. Clock starts when the renter can pay (owner's pick)** | Dates are held at accept. The pay clock starts once Ops clears the papers, with a 24-hour cap on that wait | Fair to renters; a slow review can block a car for a day |
| B. Clock starts at accept | One clock for everyone | Simplest, but renters lose cars to slow reviews |
| C. No accept until papers are cleared | One short clock | Slows down every first booking |

The owner chose "first accepted, with a timed hold to pay, then release", and
then A.

## The switch (call)

One Ops setting, `admin_super` only and audited: "Require payment to hold and
start a hire". It is off by default in production and on everywhere else.

- **Off:** accepted bookings hold their dates with no deadline and pickup does
  not check payment, as today.
- **On:** the deadlines, releases and payment check at pickup apply.
- **Always on:** the overlap check at accept, the pickup code, safe status
  changes, refunds of late and duplicate payments, and the payout rules.

The owner turns it on in production only after one real payment and one real
refund have both gone through.

## The hold

A held booking keeps the status `confirmed`. The step it is on comes from
whether it is paid and from two stored deadlines. **(call:** a new status would
touch every list, filter and count in three portals.**)**

| Step | Meaning | Ends when |
|---|---|---|
| Papers | Accepted, papers not all cleared | Cleared: go to Pay. Deadline passes: released |
| Pay | Accepted, papers cleared, not paid | Paid: go to Paid. Deadline passes: released |
| Paid | A successful payment exists | Normal hire flow; no clock |

**Deadlines**

- **Papers:** 24 hours after accept (owner), or the end of the hire if that is
  sooner **(call)**.
- **Pay (call):** 12 hours after the step starts, or the pickup time if that is
  sooner, but always at least 1 hour. The 1 hour matters for same-day hires,
  whose pickup is stored as 09:00 and may already have passed.
- If the papers are already cleared at accept, the booking starts at Pay.
- Accepting a quote counts as accept.

**Starting the pay clock.** It starts in the same transaction as the Ops
decision that clears the last paper the hire needs, for every booking of that
renter that is waiting. The sweep also starts it for any booking that was
missed.

**If Ops rejects a paper** during the Papers step, the renter can upload again.
The deadline does not move.

**If papers stop being cleared** during the Pay step because Ops withdraws one,
or the linked driver drops out and a licence is now needed, the booking returns
to Papers with a fresh 24 hours. This can happen once per booking; after that
the existing deadline stands. **(call)**

**If the renter replaces a cleared paper themselves**, the pay deadline stands
and Pay is refused until Ops clears the new one. Otherwise a renter could
extend their own hold. **(call)**

**If papers stop being cleared after payment**, see "Paid, but the hire can't
start".

## Holding and releasing

**Accepting.** Merchant accept and renter accept-quote both, in one
transaction: lock the vehicle row and then the driver row, check for an
overlapping `confirmed` or `active` booking, and update the booking only if its
status has not changed. An overlap is 409 `dates_unavailable`. The overlap test
is the one `createBooking` uses today.

There is no database exclusion constraint in this change, because existing rows
may already overlap and would block the migration. **(call)**

**Releasing.** The booking-expiry sweep moves to every 5 minutes; the old
15-minute repeat must be removed from Redis so that both do not run. A booking
past its deadline becomes `expired`, with a stored reason: `papers_not_cleared`
or `not_paid`. The update is conditional on it still being `confirmed`, unpaid
and past its deadline.

- A booking is not released while a payment prompt less than 15 minutes old is
  undecided. **(call:** this gives a lost M-Pesa callback time to be
  recovered.**)**
- Pay is refused after the pay deadline (409 `hold_ended`), even if the sweep
  has not run yet.
- The amounts on a released booking follow the existing expiry rule, except
  that no refund is recorded when nothing was paid.

**Other requests for the same dates**

- They stay open, and their answer deadlines stop while the dates are held,
  because the owner is not able to answer. They still end when their own pickup
  time passes. **(call)**
- The owner sees "Held for another renter until …" and cannot accept, but can
  decline. The waiting renter is told that someone else has the dates for now,
  and can withdraw.
- When the held booking is paid, overlapping `requested`, `quote_requested` and
  `quoted` bookings for that vehicle or driver are declined with the reason
  `dates_taken`, in the settlement transaction, and those renters are told.
- When a hold is released or cancelled, the waiting requests get a fresh 12
  hours, and open quotes a fresh 48, and the owner is told. **(call)**

## Payment that lands late or twice

`applySettlement` checks the booking inside its transaction:

- `confirmed`, `active` or `completed`, and not yet paid: apply it. A
  `completed` hire was used, so the money is owed and it becomes payable to
  the owner.
- Any other status: record a full refund, reason `booking_closed`.
- Already paid by another payment: refund the new one in full, reason
  `booking_duplicate`. This closes open item B in `payments.md` for bookings.

The refund is sent after commit through `executeRefund` and `limitRefund`. The
current unique rule is one refund per booking and reason. These two reasons
need one per payment, as garage orders already have.

A later cancellation refunds the payment that paid for the booking
(`bookings.payment_request_id`). Today `recordRefund` takes the newest
successful payment, which could be a duplicate that has already gone back.

## Pickup and return

- Opening and completing a pickup both need a successful payment (409
  `booking_not_paid`).
- The condition step on a pickup needs the code to have been verified first.
- Completing a handover updates the booking only from the expected status:
  `confirmed` to `active`, or `active` to `completed`.
- Accept, decline and cancel are conditional on the status that was read.
- Cancelling or releasing a booking closes its open handover sessions.
- Cancelling an unpaid booking never records a fee.
- The driver-only code flow (DR4) already runs only on paid bookings and is
  unchanged.

## Paid, but the hire can't start

A paid hire can be stuck at pickup through no
fault of the renter who paid: Ops withdraws a paper, or the linked driver half
falls through and the renter has no cleared licence. Today the renter cannot
cancel after the pickup time, and an owner's cancellation then keeps 25%.

**Owner's decision, 2026-12-30:** while a paid booking has not been picked up, and its papers are
not cleared or its linked half has fallen through, the renter can cancel for a
full refund at any time, including after the pickup time. An owner cancelling
in the same state also triggers a full refund, with no fee. The 25% rule is
unchanged in every other case.

## Paying the owner

- The booking sweep sets `deposit_released` on a `completed` booking once
  `deposit_release_at` has passed, with an audit row. The 24-hour and 48-hour
  holds are unchanged.
- `payableBookings` and the payout schedule also require a successful payment.
  Both read the same rule.
- "Clearing" on Payouts and the dashboard counts paid bookings only.
- Hires completed before this change: paid ones become payable at the first
  sweep; unpaid ones never do.

## Linked car and driver bookings

Each half keeps its own accept, hold and payment. If one half is declined,
cancelled or released:

- the renter is told, with a link to the half that is left;
- the other half is **not** cancelled automatically **(call)**; the renter can
  cancel it for a full refund (see "Paid, but the hire can't start");
- a driver half that has fallen through no longer counts as a driver when
  deciding whether the renter needs a licence.

## Pickup address

The renter's booking detail returns the vehicle's pickup address once the
booking is **paid**. **(call:** the contract says "confirmed" today, but a hold
can be unpaid, and this keeps private addresses from people who never pay.**)**

- It is read live, so a corrected address reaches the renter.
- Trucks show the route instead, as today. A driver-only booking has none.
- If the owner has not set one, the page shows the county and says to contact
  CRAL support.

## What people see

**Renter, trip page**
```
Papers:   Dates held for you. CRAL is checking your papers.
          We'll tell you when you can pay.
Pay:      Pay by Thu 6:40 pm or the dates are released.   [Pay KES 12,600]
Paid:     Paid. Pick up at 17 Ndemi Road, Kilimani.
Released: These dates were released because payment didn't arrive in time.
          Nothing was charged.                             [Request again]
```
If a payment is still undecided, or a refund is due, the released page says
that instead of "Nothing was charged".

**Owner, booking page**
```
Papers:   Dates held. CRAL is checking the renter's papers (until Thu 9:00 am).
Pay:      Waiting for payment until Thu 6:40 pm.
Paid:     Paid.                                            [Start the hire]
```
"Start the hire" appears only when the booking is paid.

**Ops.** The booking page shows the step and its deadline. The renter review
queue marks renters whose papers are holding a car and lists the soonest
deadline first, because that review now decides whether a hire survives.

**Messages**, through the existing channels:

| Event | Renter | Owner |
|---|---|---|
| Accepted | Step and deadline | - |
| Papers cleared | "You can pay now", with the deadline | - |
| 2 hours left to pay, if the window was over 3 hours | One reminder | - |
| Paid | Yes, with the pickup address | Yes |
| Released | Yes, with the reason | Yes |
| Renter cancels | - | Yes |
| Dates taken by another renter | Yes | - |

## Existing bookings when the switch is turned on

- Confirmed, unpaid, hire not over: start at Papers with 24 hours from the
  switch. The first sweep moves those with cleared papers to Pay.
- Confirmed, unpaid, hire already over: left alone, with no deadline.
- Confirmed and paid: no clock.
- Before release, the owner runs two read-only queries, written with the code:
  overlapping confirmed or active bookings, and hires that ran unpaid. A person
  settles these.

## Done when

Tests in the API suite prove that:

1. Two simultaneous accepts for one car, or one driver, give one 200 and one
   409. The same holds for an accept against an accept-quote.
2. The pay clock starts at accept when papers are clear, otherwise at the
   clearing decision; the 24-hour cap releases the dates.
3. An unpaid hold is released; a paid one never is; one with a fresh prompt
   waits.
4. A payment landing after release, or a second payment, is refunded once.
5. An unpaid booking cannot start a pickup, and the code cannot be skipped.
6. A booking cancelled during a pickup stays cancelled.
7. A paid, returned hire enters a payout run after its hold; an unpaid one
   does not.
8. The address appears only on a paid booking, and only to its renter.
9. Waiting requests do not expire while the dates are held, and get fresh time
   when they are released.
10. After a duplicate payment is refunded, cancelling refunds the original.
11. With the switch off, nothing is released and pickup ignores payment; the
    always-on rules still hold.

A person also takes one car and one truck hire through all three portals on
the dev site, with a sandbox payment.

## Left to the builder

- Column names, function names, file layout and the PR split.
- Exact copy, within the meaning above and the existing copy rules.
- Which decisions files and contracts change; at least `bookings-payouts.md`,
  `payments.md`, `drivers.md`, and the merchant and customer bookings contracts.
