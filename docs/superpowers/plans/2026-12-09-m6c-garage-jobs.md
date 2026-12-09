# M6c - Merchant garage jobs on v2: implementation plan

> Built natively by the build session (Opus). The shipper runs the gate.
> The jobs half of M6 (`2026-12-09-m6b-garage.md` split it at the
> list/detail boundary). Plan review items come from the M6 Fable plan
> review (M6b items moved here), applied below.

**Goal:** `/garage/orders` and `/garage/orders/:id` move to
`@cral/ui/v2`, with extra work and "Your work on this car". These pages
also serve parts orders from quote requests (`kind: part`, PT1). Same
calls, payloads and invalidations; money words only from API fields,
gated by status.

**Spec:** `docs/plans/redesign.md` (Merchant), `docs/decisions/garage.md`
(GS3, GS4), `parts.md` (PT1 orders, wrong-part dispute), `payments.md`
(refunds), v2 tokens. No canvas or preview screen: built from v2,
flagged in the file headers.

## Global constraints

- No API, contract or money change. Never a "%", never a hirer's
  deposit, never "commission"; "after CRAL's service fee" in shillings
  is kept. Figures only from the API (`total`, `take_home`,
  `amount_due`, each quote's `total`/`take_home`, `quote-preview`);
  nothing added or subtracted on the client.
- No Idempotency-Key on start, ready, extra send or extra withdraw (v1
  sent none; `garage.md`: they move no money). Checked against
  `lib/garage-orders-api.ts` and the routes.
- Merchant copy "-" only. `usePageTitle`. R6 tab order untouched. A
  parts order never says "garage" or "job".

## Files

- `lib/garage-jobs-view.ts` (pure, tested),
  `lib/__tests__/garage-jobs-view.test.ts`.
- `lib/garage-orders-api.ts`: `GarageOrderPage`,
  `useGarageOrderPages(filter)` (key `["garage-orders", filter,
  "pages"]`, 50 a page, cursor). `useGarageOrders` stays for the nav
  badge and Today. v1's `ORDER_STATUS`/`orderStatus` (hex colours) go.
- `components/garage/{OrderRows.tsx, OrderParts.tsx (mast, quote card,
  money card, problem card), ExtraQuoteForm.tsx, YourWorkOnThisCar.tsx}`
  on v2; reused from M6b: `QuoteSlip` (gains `totalLabel`),
  `QuoteLinesEditor`, `ConfirmSheet`, `useQuotePreview` (now exported
  from `QuoteForm.tsx`), `garage.css`, `garage-view.ts` (`quoteBody`
  scope `extra` says "more days").
- `pages/GarageOrderList.tsx`, `pages/GarageOrderDetail.tsx`.

## View rules (`garage-jobs-view.ts`)

- `orderStatusView(o)`: v1's words with tones; "Done" for completed;
  parts in a dealer's words.
- `nextStep(o)`: v1's lines, fixed: unpaid "hasn't paid yet"; completed
  "What you keep is paid in a payout run"; problem in the API's notice
  words.
- `orderMoney(o)`: null on awaiting_payment and cancelled; refunded no
  figures; problem paid so far plus "The payment stays with CRAL until
  it's settled", no keep; else paid so far, keep, payout line.
- `rowMoney(o)`: keep once paid; "Quoted X" (`amount_due`) only while
  awaiting payment; "Paid X, held" on a problem; else nothing.
- `quoteKeep(o, q)`: sent and not expired, or accepted, and only while
  paid, in progress, ready or completed. `quoteState`, `quoteTotalLabel`.
- `openExtra(o)`: the API's rule (sent, expired too, or accepted and
  unpaid). `orderActions(o)`: start on paid (garage); ready and quote
  extra on in progress with none open; parts ready on paid or in
  progress; withdraw on the open extra; `readyBlocked` words by state.
- `orderWords(kind)`, `orderPageCounts`, `nairobiDate`.

## States

List: skeleton + SlowBar, error, offline, offline line over cached data,
EmptyState per filter, "Show more" (off offline), to-start count from
page 1 kept while a filter loads. Page: skeleton, "Not found" on 404,
error, offline, offline line; every move off offline. After a failed
start, ready, extra send or withdraw: the error inline and the order
read again. The withdraw sheet stays open while its call runs. State
resets when the order id changes on the same route.

## Review focus

1. No keep figure on awaiting_payment, cancelled, refunded or problem,
   with non-zero API totals.
2. An expired sent extra still blocks ready; Withdraw only; the line
   saying why "The car is ready" is missing.
3. Parts orders never say garage or job.
4. Same calls, payloads, invalidations; no new Idempotency-Key.
5. Nav badge and Today unchanged (`useGarageOrders`).

## Plan review (Fable) - applied

From `m6-plan-review.md`, the M6b items moved to the jobs half:

- 1 (MUST): order money gated by status, not by `total` (the API writes
  `gross_amount`/`merchant_net_amount` at accept): hidden on
  awaiting_payment, cancelled, refunded; tests use non-zero totals.
- 2 (MUST): rows hide take-home on unpaid, cancelled, refunded; "Quoted
  X" only when `status === "awaiting_payment"` (`amount_due` is also set
  for an accepted-unpaid extra).
- 3 (MUST): an expired sent extra counts as open (`openExtra`, 409
  `extra_pending` on ready and a new extra): Withdraw only, with words
  that it blocks "ready" until withdrawn.
- 4 (MUST): a line says why "The car is ready" is missing while an
  extra is open, by its state (waiting, accepted unpaid, expired).
- 10: on `problem` no keep line; paid so far plus "The payment stays
  with CRAL until it's settled", the API's own words (`raiseProblem`
  notice), also in `nextStep`.
- 11: "after CRAL's service fee" kept, shillings only, never a rate.
- 12: one Nairobi formatter (`nairobiTime` from M6b, `nairobiDate`
  added), tested.
- 15: parts orders never say garage or job (back link "All orders",
  "Order" ref, dispute words); markup test on every status.
- 25: the `["garage-orders"]` prefix invalidation reaches the "pages"
  key, the page's `["garage-order", id]` re-read reaches its service
  record; the to-start count reads page 1.

Also carried from the M6b diff reviews: entity decoding in the test's
`text()`, reset on id change, kind-neutral list copy, "Show more" and
"Show older jobs" off offline, `aria-invalid` on failing lines and the
note (via the shared editor and the form).

## Diff review (Fable) - applied

1. `quoteKeep`: a paid quote unchanged (keep while paid, in progress,
   ready, completed); an unpaid quote keeps only as an extra on a job in
   progress. An Ops release or refund leaves an open extra sent or
   accepted-unpaid on a completed, problem or refunded order: no keep.
   The original while awaiting payment stays without a keep figure (the
   brief's hard rule: no take-home on `awaiting_payment`), a deliberate
   narrowing of the review's suggestion.
2. `quoteState(o, q)` and `quoteTotalLabel(o, q)` take the order: a dead
   unpaid quote reads "Closed, not paid" and "Quoted" (a cancelled
   original is not "Accepted, not paid yet"; a leftover extra is not
   "Waiting on the customer").
3. Tests: completed with a sent or accepted extra keeps nothing; a
   cancelled original's label is "Quoted".
4-5. A failed withdraw or extra send also shows its error on the page:
   the re-read can close the sheet or the form.
6. `PriceSlip` gains `announce` (default true, customer pages
   unchanged); read-only slips (a job's quotes, past work) pass false.
   The live form keeps announcing.
7. The extra form focuses its first field on open; Cancel returns focus
   to "Quote extra work".
8. Withdraw sheet: "Once withdrawn, the customer can't accept it."
9. "Your work on this car" titles an entry by its part name when set.
10. List lede and chip kind-neutral: "Nothing is handed over or started
    until the customer has paid CRAL", "Active (N paid, waiting on you)".
11. The offline line also shows when only a withdraw is offered.
