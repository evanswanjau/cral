# M7b - Merchant parts orders and delivery fees on v2: implementation plan

> Built natively by the build session (Opus). The shipper runs the gate.
> From the M7 plan (M7b section) and its Fable plan review (all M7b and
> "Both" items, orchestrator decisions c, d and e). No separate plan
> review for M7b; the review's items are applied below.

**Goal:** `/parts-orders` and `/parts-orders/:id` (`pages/PartsOrders.tsx`)
and the Delivery card on the premises page
(`components/parts/DeliveryFees.tsx`) on `@cral/ui/v2`. Same calls and
payloads as v1, except the refund's Idempotency-Key, which is now held by
the caller and bound to the picked items. No API change, no money rule
change; every figure is an API field, gated by status, never summed or
subtracted on the client.

**Spec:** `docs/decisions/parts.md` (Fulfilment; Problems, refunds and
Ops; Built in PT7, PT8), `apps/api/src/modules/parts-orders/{orders,fulfilment,settlement,checkout}.ts`,
`apps/api/src/modules/outlets/service.ts#setDeliveryFees`,
`parts-products/schemas.ts#DeliveryFeesSchema`,
`middleware/idempotency.ts`. No canvas or preview screen: v2 tokens,
flagged in the file headers.

## Bugs fixed

1. Refunded orders (shop refund of every item, Ops refund, customer
   cancel of an unsent order; all `refunded`) showed "YOU KEEP": the API
   keeps a fully refunded order's money columns (PT8). Rows too.
2. "CUSTOMER PAID" was `total` (`gross_amount`), which drops by the
   refunded lines once a partly refunded order settles: on a completed
   order with a refunded item it now reads "Customer paid, after refunds".
   While the problem is open `total` is still the payment.
3. `in_progress` read "Getting it ready" on a delivery the shop had sent.
4. Refund had no confirm and a new Idempotency-Key per tap (minted inside
   `mutationFn`), so a retry after a lost response was a new key.
5. The Delivery card in fee mode with an empty field saved KES 0 (free)
   silently; a fee with cents was rounded on re-save; a free zone loaded
   as "a fee of 0".
6. The list stopped at 50. Any load error read "isn't on your account".

## Files

- `lib/parts-orders-view.ts` (pure), `lib/__tests__/parts-orders-view.test.ts`.
- `lib/parts-products-api.ts`: `useShopOrderPages(filter)` (key
  `["parts-orders", filter, "pages"]`, invalidated by `["parts-orders"]`);
  `useShopOrders` stays for the nav badge and Today; `ShopOrder` gains
  `cancellable_from` (on the wire since PT8); `refundItems` takes
  `{ itemIds, key }`.
- `components/parts-orders/{OrderRows.tsx, OrderParts.tsx, OrderSheets.tsx, parts-orders.css}`.
- `components/parts/DeliveryFees.tsx` to v2; `PremisesDetail.tsx` passes
  `onRefresh`.
- `pages/PartsOrders.tsx`.

## Rules (`parts-orders-view.ts`), each from the API

- `orderStatus`: paid "To send" / "To get ready" (pickup); in_progress
  "Sent" / "Ready to collect"; ready "Delivered" / "Collected"; completed
  "Done"; problem "Problem reported"; refunded "Refunded to the customer";
  cancelled "Cancelled" (never set on a store order: `cancelUnsent` writes
  `refunded`; shown plainly, no money or refund claim).
- `nextStep(o, now)`: paid uses `sendBy`; in_progress, ready
  (`auto_confirm_at`, "it confirms itself on"), problem
  (`seller_answer_by`, past or not; disputed: "CRAL support decides and
  you'll get a notification"), refunded, completed. Nothing about payout
  runs (no built Payouts copy says it for parts).
- `sendBy(o, now)`: paid only. Before `cancellable_from`: "Send it by
  {Nairobi time}. After that the customer can cancel." (pickup: "Get it
  ready by"); after: "The customer can cancel this now. Send it." (pickup
  "Get it ready.").
- `orderMoney(o)`: cancelled none; refunded "Refunded to the customer.
  Nothing from this order is paid to you.", no figures; problem
  "Customer paid" (`total`, unchanged while open) and "What you keep is
  set once the problem is settled."; paid, in progress, ready,
  completed: "Customer paid" ("after refunds" on a completed order with a
  refunded item), "You keep, after CRAL's service fee" (`take_home`), and
  on a delivery with a fee > 0 the fee and "What you keep includes the
  whole delivery fee" (commission is on items only, `priceCart`).
- `rowMoney(o)`: "You keep X" on paid/in_progress/ready/completed;
  "Paid X, held" on problem; nothing on refunded or cancelled.
- `lineKeep(o, item)`: an item's `take_home` only on paid, in progress,
  ready and completed orders, and never on a refunded item.
- `orderActions(o)`: sent on paid; handed over on paid and in_progress;
  refund and dispute on problem and not `seller_disputed` (refund hidden
  after a dispute: v1 parity).
- `refundAttempt(ids, prev, mint)`: one key per attempt bound to the
  sorted item ids; the same ids keep the key, other ids or a reopened
  sheet get a new one. Picks are fixed inside the sheet.
- `refundNotes(o, ids)`: "What you keep drops by these parts."; "Every
  part on this order is then refunded, so the delivery fee goes back
  too." only when picks + already refunded = every item, on a delivery
  with fee > 0 (`settleIfDone`); "The order stays open until every
  reported part is settled." when problem items stay unpicked.
- `refundOutcome(o, ids)` after a failed refund and a re-read: picks all
  refunded -> done; order no longer `problem` -> moved; else still open.
- Delivery fees: `feeDraft(m)` (null -> doesn't deliver, 0 -> free, else
  a fee with `shillingsText`); `zoneFee(draft, current)` (untouched sends
  `current` unchanged; empty refused; 0 refused "Pick Free delivery";
  string-split parse; at most KES 1,000,000, the API's max);
  `deliveryFeeBody`.

## States

List: skeleton + SlowBar, ErrorState, OfflineState, offline line over
cached data, EmptyState per filter, "Show more" through the cursor, chip
counts kept while a filter loads. Page: skeleton, not found (404
`order_not_found`), error, offline; resets when the order id changes.
After a failed sent, handed over, refund or dispute the order is re-read.
Sheets mount only when open, block close while pending, errors inside,
confirm off offline. Every move off offline. Refund picks are full-row
labels (44 px, visible focus).

## Review focus

1. No take-home on refunded orders or refunded lines; none on problem.
2. Refund asks first; one key per attempt bound to the sorted ids.
3. Fee amounts sent equal what was shown; blank never means free.
4. Phone and address only as the API sends them (open deliveries).

## Plan review (Fable) - applied

From `m7-plan-review.md` (M7b, Both, decisions c, d, e):

- Problem: no "You keep" figure ("set once the problem is settled");
  nothing subtracted on the client.
- Per-line take-home hidden on refunded items and every line of a
  refunded order (and on problem and cancelled orders).
- Idempotency-Key bound to the sorted item ids; new key when the picks
  change or the sheet reopens; picks fixed inside the sheet.
- After a failed refund: re-read; no longer a problem (or the picks are
  refunded) closes the sheet as done.
- No "paid in a payout run" wording (not from built Payouts copy).
- sendBy past `cancellable_from` and still paid: "The customer can cancel
  this now. Send it.", times in Africa/Nairobi.
- `cancelled`: "Cancelled", no money or refund claim.
- "The delivery fee goes back too" only when ticked + already refunded =
  every item, on a delivery with a fee > 0.
- `{amount: 0}` loads as Free; typed 0 in fee mode refused ("Pick Free
  delivery"); empty refused; cents kept.
- Refund hidden after a dispute: v1 parity, recorded.
- 44 px refund picks (full-row labels) with visible focus.
- No T&C detail on screen beyond lines tied to the action in view
  (72 h, 48 h, cancel-after, fee goes back): recorded in
  `merchant-portal.md`.
- Owner item: a refunded order keeps `take_home` on the wire; payouts
  safe (`payableOrders` takes completed only), display only. Already in
  `redesign.md` from M6c; M7b adds the parts case. `kesText` rounding is
  already listed (M7a).

## Diff review (Fable) - applied

No musts. All applied:

1. Errors show the API's message only for an `ApiClientError` under 500
   with a code other than `unknown_error` (`apiWords`); otherwise a plain
   line. A refund that may have landed: "We couldn't tell if it went
   through. Try again - it won't refund twice." Tested.
2. The Delivery card's save error uses the same guard.
3. When every refundable item is `not_received`, the picks, the refund
   sheet and the next step drop "back with you" (`notReceivedOnly`).
   Tested.
4. Each order move writes the returned order into `["parts-order", id]`
   before the re-read (invalidation kept).
5. A late re-read after a failed refund closes the sheet only if the
   refund sheet and that attempt are still the ones open (refs); the
   dispute re-read only if the dispute sheet is still open.
6. The refund sheet lists only picked items still in problem; the body
   keeps the attempt's ids (and key).
7. Recorded as an omission in `merchant-portal.md`: a customer's
   cancel of an unsent order reads "Refunded to the customer" (no
   `cancelled_at` on the wire; needs a contract-first field).
8. "Mark it sent" is the primary button while paid; "Mark it delivered"
   is primary once sent.
9. The Delivery sheet's dead error branch (only a fee can be refused)
   is gone.
10. The Delivery card says it's offline when Change is off.
11. The dispute textarea's focus rule is scoped (`.m-po-dispute`).
12. Refund picks show focus with `:has(:focus-visible)`, not
    `:focus-within`.
