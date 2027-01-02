# Payments: money in and money out

Read before touching STK push, callbacks, settlement, refunds, payouts'
disbursement or anything under `adapters/payment` / `adapters/coopbank`.
Contract `openapi/payments.yaml` (written after the code - a recorded
deviation from contract-first). Plans with runbooks:
`docs/plans/payments-daraja.md`, `docs/plans/coopbank-integration.md`
(Linear "CRAL - Co-op Bank integration", COD-89..93; COD-93 holds the
owner/Co-op blockers).

## Rails

- **Money in** is an M-Pesa STK push. Three adapters, picked by
  `PAYMENT_ADAPTER`: `daraja` (Safaricom, live on the dev/demo
  environment), `coopbank` (Co-op Connect, the go-live plan) and
  `console` (local/tests). Co-op is **not** replaced by Daraja; both stay.
- **Money out** (merchant payouts, renter refunds) goes through Co-op
  Connect via `lib/disbursements.ts` (`DISBURSEMENT_ADAPTER`).
- Daraja B2C (payouts/refunds over Daraja) is not built; "B2C Hakikisha"
  is for spec §10's payout name check, later.

## Money in

- **The wire format is the adapter's; the settle rules are the
  service's.** `PaymentAdapter` has `parseCallback` and `correlatesOn`;
  `modules/payments/service.ts#applySettlement` is the single copy of the
  rules, shared by every rail's callback and the status sweep. A copy per
  provider is how two rails drift apart.
- **Correlation differs per rail.** Co-op echoes a `MessageReference` we
  choose. Daraja has no echo field (`AccountReference` is 12 chars and
  never returned), so its `CheckoutRequestID` from the ack is the only
  link: `correlatesOn: "provider"`.
- **The `payment_requests` row is written before the prompt goes out.**
  Push-then-insert left a charged renter with no row when the insert
  failed. If the push throws, the orphan `pending` row is marked `failed`,
  which doesn't block a retry.
- **A success only settles if the amount matches.** A callback is weakly
  authenticated at best; a mismatch is recorded `failed` with a
  `payment.amount_mismatch` audit row.
- **Daraja's callback is HTTP Basic**: credentials embedded in the URL
  sent with each STK push (`DARAJA_CALLBACK_USER`/`_PASSWORD`); the API
  refuses to boot in production without them. **Co-op's is not
  authenticated** (Co-op sends no credentials) and so is trusted for
  nothing - see the callback bullet below.
- **A booking's late or duplicate payment goes back** (HS1, 2027-01-01;
  closes open item B for bookings). `applySettlement` locks the payment row,
  then the booking. Booking already paid: refund the new payment in full,
  `booking_duplicate`. `confirmed`, `active` or `completed`: apply it (a
  completed hire was used, so the money is owed). Any other status: refund in
  full, `booking_closed`, and `payment_request_id` stays null. These two
  reasons are one refund **per payment** (`refunds_booking_payment_reason`);
  the others stay one per booking and reason (`refunds_booking_reason`).
- **"Paid" means `bookings.payment_request_id` names a `full` payment**
  (`lib/booking-paid.ts`), never "some payment succeeded": a payment that
  went back also reads `success`, and the 15% deposit alone doesn't pay for
  a hire. A full payment also ends the booking's hold, declines overlapping
  requests and tells both sides (HS3, `bookings-payouts.md`).
- **A booking past its pay deadline can't be paid** (409 `hold_ended`, HS3).
  A prompt sent in time and answered late is refunded as `booking_closed` if
  the dates have been released by then.
  `recordRefund` refunds that payment, not the newest one.
- **Garage orders pay through the same path** (Phase 4 GS3,
  `garage.md`): `startStkPush` writes the row before the push for a
  booking or an order, and `applySettlement` hands an order's settled row
  to `modules/garage/order-settlement.ts`. Money that can't be applied
  there (a quote paid twice, an order already cancelled) is refunded, never
  kept.
- **Parts checkouts pay through the same path** (Phase 5 PT7,
  `parts.md`): `payment_requests.checkout_id`, and `applySettlement` hands
  a checkout's settled row to `modules/parts-orders/settlement.ts`, which
  splits it into one part order per shop or refunds what can't be applied.
- **The renter's pay screen** (Phase 7 C3, `apps/customer`
  `components/booking/PayPanel.tsx`, `lib/keyed-attempt.ts`,
  `lib/pay-state.ts`): one `Idempotency-Key` per attempt, shared by a double
  tap and kept across a network failure, 5xx, 429 or
  `idempotency_in_progress`; a new one for "Try again" after `expired`,
  `failed` or `cancelled`. Polls 3 s while `pending`, then 10 s for two
  minutes after a prompt ends so a late callback lands; a `pending` row past
  `expires_at` reads as timed out at once. **Open (owner's call):**
  `POST /bookings/{id}/pay` never calls `req.idempotency.complete()`, so a
  finished pay key is not stored or replayed; the in-flight prompt rule is
  what stops a second push. Storing the 202 would be a payment-route
  change, not made in C3.
- **There is no "mark paid" endpoint.** The dev settler was removed once
  the real flow worked end to end. If a sandbox callback misbehaves, fix
  the callback path; don't bring a settler back.
- **Lost Co-op callbacks are recovered by the STK Status Enquiry**
  (`modules/payments/status-sweep.ts`, BullMQ every 5 min): `coopbank`
  rows still `pending` 2 min to 24 h after creation are asked about and
  fed through `applySettlement` (actor `coopbank-status-query`).
  `interpretStkStatus` settles success only on HTTP 200 + the same
  `MessageReference` + `MessageCode "0"` + a receipt, failure only when a
  leg's `ResponseCode` says so; 404/207/`-13`/unknown stay pending.
- **The real STK Status answer** (first live production push, KES 1,
  2026-11-09, receipt `UK94J2GG2D`): `MessageCode "0"` "FULL SUCCESS" with
  `TransactionMetadata.Items` (`Amount "1.0"`, `PhoneNumber`,
  `Narration`) and the receipt **only** inside the narration as
  `<narration>~<receipt>~<date>`; an unknown reference is `-13`. What a
  cancelled push returns is not yet seen, so it stays pending until it
  expires.
- **Lost Daraja callbacks are recovered by STK Push Query** (2026-12-06,
  same sweep, `reconcilePendingDarajaPayments`): `daraja` rows pending 2
  min to 24 h are asked about by `CheckoutRequestID`.
  `interpretDarajaStkQuery`: HTTP 200 + `ResultCode` "0" settles success
  (no receipt or amount in a query answer; it's our own authenticated
  call, so the amount check has nothing to refuse), any other `ResultCode`
  is a failure in Safaricom's words, an HTTP 500 `errorCode` ("being
  processed", "temporarily unavailable") waits. Why: a local ngrok
  callback URL had rotated away, so local payments never settled.
- **SMS out of credit blocks payment testing**: paying needs a verified
  phone, which needs an SMS code. On 2026-12-06 TextSMS returned `402
  Insufficient credits` on dev and production, and dev had never reached
  a payment. Local `.env` uses `SMS_ADAPTER=console` until it's topped up.

## Daraja specifics

- Sandbox app products: "Lipa Na M-Pesa Sandbox" (STK, built), "M-Pesa
  Sandbox" (B2C, not built).
- Sandbox has no shortcode or passkey of your own: everyone uses `174379`
  + the portal's passkey. Your own arrive at go-live with
  `DARAJA_BASE_URL=https://api.safaricom.co.ke`.
- The callback URL travels with each push, so nothing is registered with
  Safaricom. Local dev needs a tunnel (its URL rotates); the dev API's
  `DARAJA_CALLBACK_URL` points at itself.

## Co-op Connect specifics

- **Co-op's own Postman collection is authoritative** (received
  2026-11-04, "CRUZ RIDE AUTO LIMITED"). Every path is in `COOP_PATHS`
  (`adapters/coopbank/client.ts`), spelt as Co-op spells them, trailing
  slashes included: STK `FT/stk/1.0.0` (body `MobileNumber` / number
  `Amount` / `Narration` / `OperatorCode`), STK status
  `Enquiry/STK/1.0.0/`, Transaction Status v3, Pesalink v2, IFT v3, Send to
  M-Pesa v2, plus read-only account APIs (`adapters/coopbank/account.ts`:
  Pesalink validation, balance, mini and full statement, not wired to a
  screen). Enquiries and Pesalink/IFT carry `UserId`
  (`COOPBANK_USER_ID`); STK needs `COOPBANK_OPERATOR_CODE`. The collection
  has no responses, so every reader assumes the public 1.0/2.0 envelope -
  check against the first live answers.
- **Co-op STK stays off until confirmed**: `COOPBANK_STK_PATH_CONFIRMED`
  must be `true` or the adapter refuses (501).
- `npm run coop:check -w apps/api -- <token|balance|mini|statement|validate|stk-status|status>`
  calls one read-only API and prints the answer.
- Public specs (older versions): `GET
  https://developer.co-opbank.co.ke/api/am/store/v1/apis` lists them,
  `.../apis/{id}/swagger` returns each, no login.
- The sandbox token URL is `/oauth2/token` (bare `/token` 302s to the
  gateway login). Co-op's collection uses bare `/token` on production
  (`openapi.co-opbank.co.ke`); `coop:check token` settles it.
- **`POST /payments/coopbank/callback` is the one registered URL** (test
  `dev.api.cral.co.ke`, production `api.cral.co.ke`, IP `46.202.128.68`,
  port 443), read whatever `PAYMENT_ADAPTER` is. **It is a trigger, not
  evidence** (2026-11-09; merged 2026-12-06): Co-op calls it without the
  Basic credentials we set, so `modules/payments/coopbank-callback.ts`
  reads only `MessageReference`, and only for a request of ours still open
  asks Co-op itself (STK Status Enquiry, or Transaction Status for a
  transfer) and settles from that answer. A forged callback can make us
  ask a question, never mark anything paid. Always 200; undecided results
  wait for the sweep. `COOPBANK_CALLBACK_USER`/`_PASSWORD` are gone. The B2B IPN route was the wrong integration and is gone.
- **`adapters/coopbank/client.ts` is the one copy of Co-op's token +
  POST.** `coopPost` returns `{status, body}` for any JSON answer (Co-op's
  statuses carry meaning: 207 partial, 404 unknown reference) and throws
  only when there's no usable answer (a redirect or a non-JSON body). A
  throw means "we don't know", never "the payment failed".

## Money out (disbursements)

- **`lib/disbursements.ts` is the one set of rules** for payouts and
  refunds, like `applySettlement` for money in. `disbursements` table
  (`dsb_`), one row per attempt, written **before** the send.
- Channels: `pesalink` (another bank; `BankCode` from `lib/bank-codes.ts`,
  CBK codes, **unconfirmed** until Co-op's list arrives - an unknown bank
  is 422 `bank_code_unknown`, never a guess), `internal` (a Co-op account,
  IFT) and `mpesa` (Send to M-Pesa).
- **Whole shillings only**: `sent_shillings = floor(cents/100)`, the
  sub-shilling remainder visible on the row, never rounded up.
- A send with no usable answer stays `pending` (money may have moved) for
  the sweep; an outright refusal is `failed`; `processing` waits for the
  callback (same URL as STK, told apart by `Destinations[]`) or
  Transaction Status. `settleDisbursement` is idempotent and moves the
  payout run to `paid`/`failed` (+ merchant notification) or the refund to
  `success`/`failed`.
- A partial unique index allows one live attempt per payout run or
  refund; a `failed` one frees the slot for a retry.
- **`DISBURSEMENT_ADAPTER=console` is refused in production**: the attempt
  fails with "No payout rail is configured", nothing is marked paid, and
  Ops' Pay returns 503 `payout_rail_unconfigured`. `coopbank` needs
  `COOPBANK_SOURCE_ACCOUNT`.
- **Refunds** go out by Send to M-Pesa via `executeRefund`
  (`lib/refunds.ts`). `PaymentAdapter` has no `refund`.
- **A payment's refunds never total more than it took, whatever the
  reasons** (owner, 2026-12-10; `lib/refund-room.ts`). Every place that
  inserts a refund (bookings, garage and part orders, parts checkouts,
  store items) goes through `limitRefund`, which locks the payment row,
  subtracts its other refunds and gives what is left. Less than asked is
  logged and audited as `refund.limited` (asked, room, given, why); it
  never throws, so a settlement or decision is never rolled back by it.
  `createRefundDisbursement` checks again at the send.
  - Counted: `pending`, `success`, and a `failed` refund with any attempt
    handed to the adapter (`sent_at` set), including one the rail refused.
    Only a refund with no handed-over attempt frees its room.
  - **A refund is sent at most once.** One whose own earlier attempt was
    handed to the adapter (or is still open) is never re-sent, since the
    money may have left: "An earlier attempt may have gone out. Check with
    the bank before paying by hand." Only a never-sent refund can go out.
    (A payout run still can be retried after a failure, as above.)
  - One that would pass the payment stops at the send: "Not sent: it would
    pass what the payment took. Check its other refunds before paying by
    hand."
  - No migration: a constraint can't sum rows, and a trigger would throw
    inside a settlement.

### Checking refunds (read-only SQL, owner runs)

Payments already refunded more than they took, before this fix. `/100.0`
is for reading only:

```sql
SELECT p.id, p.status, p.order_id, p.checkout_id, p.booking_id, p.phone,
       p.amount_amount / 100.0 AS paid_kes,
       sum(r.amount_amount) / 100.0 AS refunded_kes,
       string_agg(r.id || ' ' || r.reason || ':' || r.status, ', ') AS refunds
  FROM payment_requests p
  JOIN refunds r ON r.payment_request_id = p.id
 WHERE r.status <> 'failed'
    OR EXISTS (SELECT 1 FROM disbursements d
                WHERE d.refund_id = r.id AND (d.status <> 'failed' OR d.sent_at IS NOT NULL))
 GROUP BY p.id
HAVING sum(r.amount_amount) > p.amount_amount;
```

Refunds recorded but never sent (the API stopped between the commit and
the send). Nothing picks these up, and they hold their payment's room:

```sql
SELECT r.id, r.created_at, r.reason, r.payment_request_id, r.order_id, r.checkout_id, r.booking_id, r.phone,
       r.amount_amount / 100.0 AS amount_kes
  FROM refunds r
 WHERE r.status = 'pending'
   AND NOT EXISTS (SELECT 1 FROM disbursements d WHERE d.refund_id = r.id)
 ORDER BY r.created_at;
```

Refunds the limit cut or skipped since. `why`: `already_refunded` (nothing
owed if the room was 0), `refund_not_sent` (see the query above),
`earlier_refund_failed_after_send` (check with the bank, then pay by hand):

```sql
SELECT created_at, action, entity_type, entity_id, after
  FROM audit_log
 WHERE action = 'refund.limited'
    OR (action = 'order.problem_refunded'
        AND jsonb_array_length(coalesce(after::jsonb -> 'skipped_payments', '[]'::jsonb)) > 0)
 ORDER BY created_at DESC;
```

### Open owner items (not built, 2026-12-10)

- **A.** A `failed` refund Ops settles by hand is recorded nowhere, so a
  later refund of the same payment could pay it again. Needs a "settled by
  hand" mark.
- **B.** A merchant invoice paid twice: the second payment is never sent
  back. (Bookings: fixed in HS1.)
- **C.** Co-op's adapter reads any answer of 400 or above as refused, 5xx
  included, though the money may have moved; and `settleDisbursement`
  drops a success that arrives after a `failed`. Refunds now count such a
  send as gone; payouts still treat it as free to retry.

**Payouts, open owner item, not built: `DISBURSEMENT_ADAPTER=coopbank` is
not set in production until these are settled** (found 2026-12-10 for Ops
O4; none can happen while the rail is off, Pay answers 503):

- **a. A failed payout can be paid twice.** As C above: the run reads
  failed, the money may have gone, and Try again sends a second attempt
  under a new reference. Ops O4 adds a warning and a "checked the
  statement" tick; that is friction, not a fix.
- **b. The account and the bank can differ.** The account number is frozen
  when the run is cut; the bank is read from the merchant at Pay, and a
  merchant can change both in between.
- **c. Pay never re-checks the merchant.** A run cut earlier is still paid
  after their approval is reopened, or their account is suspended or
  closing; "cut now" doesn't check either. Whether earned money should
  still go out is the owner's call.
- **d. Pay should carry the last attempt it expects.** Two presses with
  different keys are told apart only by the run's status, so one that
  arrives late, after another has failed, sends a second payment. An API
  change: the body names the last attempt the page showed, and the API
  refuses when a newer one exists. Until then Ops only waits 60 s and
  asks for the statement check, in the one browser that pressed.

## Code anchors

`CoopBankPaymentAdapter` (`PAYMENT_ADAPTER=coopbank`); Daraja rows correlate on `provider_request_id`. The bare Co-op `/token` redirects to `/carbon/admin/login.jsp`.
