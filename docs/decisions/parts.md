# Spare parts (Phase 5)

Read before touching the parts store (categories, products, stock, cart,
checkout, part orders, reviews), parts outlets, parts requests or parts
quotes. Queue: [`docs/plans/verticals-roadmap.md`](../plans/verticals-roadmap.md)
(Phase 5). Part orders run on the garage order engine, so read
[`garage.md`](./garage.md) first: everything there holds unless this file
says otherwise. Contracts so far: `openapi/customer-garage.yaml`,
`openapi/merchant-garage.yaml`, `openapi/admin-garage-orders.yaml`,
`openapi/merchant-outlets.yaml` (each has a PT1 paragraph). The store PRs
(PT3-PT10) add their own, contract first.

**Launch switch (Phase 7 R2):** while `launch.services.parts` is off, the
store's browse routes (`GET /parts/products`, a product, its reviews),
`POST /me/parts-requests` and checkout create/preview answer 404, and the
customer site shows Coming soon on `/parts*` and `/cart`. Paying an
existing checkout, part orders, reviews of a bought item, product photos
and reports, merchant and Ops routes carry on. See
[`services.md`](./services.md#launch-switch-phase-7-r2-2026-12-06).

Parts has two ways in:

1. **The store** (decided 2026-12-01, not built yet): a multi-seller
   catalogue with search, filters, a cart and one M-Pesa payment. This is
   the main path.
2. **The quote fallback** (PT1-PT2, built 2026-11-19): "Can't find it? Ask
   dealers." A customer describes a part for one of their cars and up to 5
   dealers quote. It stays, for rare parts, and shares everything after
   payment with the store.

**What changed on 2026-12-01:** the 2026-11-19 line "no catalog in v1"
is reversed. The store is now the front of `/parts`, and the request form
moves behind a "Can't find it?" link. Delivery is still the seller's own
(CRAL arranges no riders), but for the store it is priced up front from
the seller's own delivery fees instead of on a quote. A problem is now
raised **per item**, and the seller gets the first chance to accept it.
The 72 h auto-confirm, the payment-held-by-CRAL rule, Ops resolution and
payouts are unchanged.

# The parts store (owner decisions, 2026-12-01)

Agreed in the design session of 2026-12-01 and approved by the owner the
same day, with every *(our call)* below accepted as proposed. Lines marked *(builder's
call)* or *(our call)* were proposed in the session or settled while
writing this down, not asked of the owner one by one; change them freely
in the PR that builds them, and say so here.

## The decisions

- **Store first, quotes as a fallback.** The quote flow is not retired.
- **Seller sets delivery, pickup always free.** Each parts outlet has a
  delivery fee within its own county and a fee for the rest of Kenya,
  either of which can be "doesn't deliver". Collecting at the outlet is
  always offered and free. The customer picks delivery or pickup per
  seller at checkout. CRAL arranges no riders.
- **Problems only, no change-of-mind returns.** A customer can report an
  item as wrong part (doesn't fit the car the listing names), damaged,
  not as described (including "sold as genuine, isn't") or not received.
- **A seller's first 20 products are reviewed by Ops before they go
  live**; after that, new products go live at once and Ops moderates after
  (customer reports, takedowns, pausing a seller).
- **Structured fitment** on a CRAL-owned make and model list, with a
  "fits your car" filter driven by My cars.
- **Commission on parts only.** CRAL takes `commission.parts` (10%) of the
  items; the seller keeps the whole delivery fee. The merchant sees
  shillings only, never the rate (CLAUDE.md global rule).
- **Build approach A:** a new **checkout** (one cart, one STK push) that
  splits into one part order per seller on the existing order engine.
  Rejected: a separate store module with its own orders, payouts and
  disputes (a second copy of the settle, payout and Ops rules, which
  CLAUDE.md forbids), and one STK prompt per seller (a PIN per seller and
  half-paid carts).

## Who can sell

- A parts seller is a merchant with an approved account and at least one
  **live parts outlet** (unchanged from PT1: account approved -> outlet
  approved, with the visit recorded). Every product belongs to one parts
  outlet, which is where it ships from and where pickup happens.
- Onboarding's "Spare parts" offer and `/join/parts` stay as they are.
  Their copy changes from "quote on requests" to "list your stock".

## Categories (CRAL-owned)

- `part_categories` (`pct_`): name, slug, `parent_id` (two levels: e.g.
  Brakes -> Brake pads), sort order, `status` `active` / `hidden`, and
  `used_allowed` (bool, default true) so Ops can stop used items in a
  safety-critical category (e.g. airbags). Ops manages them in the
  console (`admin_super`; audited). A category with products is hidden,
  never deleted.
- Products sit in a **leaf** category only.
- **The starting tree is the owner's to approve.** Nothing is seeded
  until told; the PT3 session proposes a tree for the owner to OK.

## Makes and models (CRAL-owned)

- `vehicle_makes` (`vmk_`) and `vehicle_models` (`vmd_`, make, name),
  managed by Ops the same way as categories. *(our call)* They are
  reference data, so the PT3 session proposes a starting list of makes
  common in Kenya for the owner to OK before it lands in a migration.
- **My cars links to them**: `customer_cars` gains nullable
  `make_id`/`model_id`. New cars pick from the list. Existing free-text
  cars are matched where the text matches one make and model exactly;
  the rest are asked to pick once ("Which model is this?") before the
  fits-your-car filter can use them. Free text stays for display.

## Built in PT3 (2026-12-01)

Migration `20261201090000_parts_catalog`; module `modules/parts-catalog/`;
contract `openapi/parts-catalog.yaml` (and the My cars part of
`openapi/customer-garage.yaml`); console `pages/settings/PartsCatalogTab.tsx`;
customer `components/garage/CarFields.tsx`, `pages/MyCars.tsx`.

- **Where Ops manages them:** Settings -> "Parts catalogue" (a seventh
  tab, not on the Settings canvas), two lists: Categories and Makes and
  models. `admin_super` only, like Team. Add, rename, hide/show; for a
  category also "Stop used parts" / "Allow used parts" and "Add
  sub-category". No delete anywhere (no DELETE endpoint).
- **Two levels, enforced in the service:** a parent must be top level
  (422 `category_too_deep`), a category with children can't be moved under
  another, and a DB CHECK stops a category being its own parent.
- **Names** are unique ignoring case: categories per parent
  (`part_categories_sibling_name_unique`, 409 `category_exists`), makes
  overall (409 `make_exists`), models per make (409 `model_exists`).
  Whitespace runs are collapsed.
- **Slugs** are made at create time and never change: the name's own,
  then prefixed with the parent's (`engine-sensors` beside `sensors`),
  then numbered.
- **Public reads** `GET /catalog/part-categories` and
  `GET /catalog/vehicle-makes` return the active rows as whole lists (no
  paging: short reference lists every screen needs at once). A hidden
  top-level category hides its children; a hidden make hides its models.
- **My cars:** a car sends `model_id` from the list, or typed `make` and
  `model` for one the list doesn't have ("Not listed" in the form).
  `parts-catalog/service.ts#resolveCarModel` is the one place that turns
  either into the row: with `model_id` the text is written from the list;
  typed text that matches one active make and model exactly (ignoring
  case) is linked too. A hidden model is accepted only for a car already
  on it. The API returns `make_id`, `model_id` and `needs_model`; a car
  with `needs_model` shows "Pick the model" on My cars, which opens the
  form with its make already picked when the name matches. With no list
  loaded the form falls back to typing, as before PT3.
- **Starting lists** (owner OK 2026-12-01, as proposed): migration
  `20261201090100_parts_catalog_lists`, 15 top-level categories with
  their sub-categories (no used parts in consumables, gaskets, brake pads
  and hoses, clutch kits, airbags and seat belts) and 21 makes with about
  120 models common in Kenya. It fills only empty tables and links
  existing My cars rows that match exactly. Used tyres are allowed until
  the owner decides (the KEBS position on part-worn tyres is unconfirmed).
- **Audit:** `part_category.created/updated`, `vehicle_make.*`,
  `vehicle_model.*` (admin actor), and `car.updated` now records the
  `model_id` before and after.

## Products

- `parts_products` (`prd_`; `prt_` is taken by password reset tokens):
  merchant, outlet, leaf category, title, brand, description,
  **condition** (`new_genuine` / `new_aftermarket` / `used` /
  `refurbished`), price (integer cents, `addMoneyColumn`), seller SKU
  (unique per merchant, nullable), OEM part numbers (a list, stored
  normalised: upper-case, no spaces or dashes, for exact search),
  `universal_fit` (bool), stock (below), `low_stock_threshold`, status.
- **"Genuine" is the seller's claim**, shown as "Seller says: genuine
  Toyota part", never as a CRAL tick. Nothing CRAL checks backs it.
- **Photos** `parts_product_photos` (`pph_`) through `createUpload()` (JPEG, PNG,
  WebP), 1 to 8, the first is the cover. A product cannot go live with
  none.
- **Fitment** `parts_product_fitments` (`pft_`): make, model, `year_from`,
  `year_to`, optional engine text (e.g. "1.5 1NZ"). Many per product. A
  product is either `universal_fit` or has at least one fitment row before
  it can go live. The customer sees "Seller says it fits: Toyota Fielder
  2007-2012"; it is the seller's claim, and a part that doesn't fit is a
  "wrong part" problem.
- **Statuses** reuse the listing set: `draft / pending / review / action /
  rejected / live / paused`, plus `removed` (Ops takedown; the seller
  can't relist it). A new product of a seller with fewer than 20 approved
  products goes `pending` on submit; after the 20th approval, submit goes
  straight to `live`. *(builder's call)* how the 20 is counted (a column
  set on the 20th approval is simplest; derived from audit is not).
- **Editing a live product** changes it at once (price, stock,
  description), except category, condition and fitment on a seller still
  under the 20-rule, which send it back to `pending`.
- **Price changes never touch an order**: order items snapshot title,
  condition, price and commission when the checkout is created.
- **Used parts are not allowed** in a category with `used_allowed =
  false` (422).

## Stock and reservation

- Each product has `stock_on_hand` and `stock_reserved`; available =
  on hand - reserved. Every change writes a row in `parts_stock_movements` (`psm_`)
  (`adjust`, `reserve`, `release`, `sale`, `return`) with who and why,
  so the merchant's inventory screen can show a history. Movements are
  not audit_log rows (too many); seller adjustments also write audit_log.
- **Reserve at checkout**, in the checkout's transaction, with a
  conditional update (`stock_on_hand - stock_reserved >= qty`). If any
  line can't be reserved the checkout is refused (409 with the lines that
  are short) and nothing is reserved.
- **Reservations hold 15 minutes** *(our call: long enough for an STK
  prompt and one retry)*. A sweep (BullMQ, every minute) expires unpaid
  checkouts and releases their stock. On payment the reserved quantity
  becomes a `sale` (on hand and reserved both drop).
- **Late money**: a payment that settles after its checkout expired is
  applied if the stock can still be reserved; any line that can't be is
  refunded through `executeRefund`, under the existing rule that money
  that can't be applied is refunded, never kept.
- An unpaid checkout can be cancelled by the customer (stock released).
- **Against stock hoarding** *(our call)*: one open (unpaid) checkout per
  customer (a new one cancels the old and releases its stock), checkouts
  rate-limited like garage requests, and a per-line quantity cap
  (default 20, a platform setting).
- **The checkout total is capped at the M-Pesa per-transaction limit**
  (a platform setting; check the live limit on Daraja and Co-op before
  PT7 ships, it has been KES 150,000 and KES 250,000 at different
  times). Over it: 422 `checkout_over_mpesa_limit`, "split your cart".
  No split payments in v1.

## Cart

- *(our call)* **The cart lives in the browser** (localStorage, per
  device) in v1. Anyone can browse and fill it without signing in.
  Checkout needs sign-in (the existing flow, which returns to checkout).
  There is no guest checkout: orders, problems and refunds need an account.
  (Customer phones are not SMS-verified today; only the merchant payout
  phone is. The M-Pesa number is typed at pay time, as for garage orders,
  and refunds go back to the number that paid.) A server cart that follows the customer across
  devices is a later PR if wanted.
- The cart groups lines by seller and shows each seller's delivery or
  pickup choice and fee. Prices and stock are re-read by the server at
  checkout; a changed price is shown before the prompt, never charged
  silently.

## Checkout and payment

- `checkouts` (`chk_`): customer, delivery address and county (when any
  seller delivers), status `awaiting_payment -> paid`, `expired`,
  `cancelled`; total = items + delivery fees; `reserved_until`.
- `POST /me/checkouts` (Idempotency-Key) validates the cart, reserves
  stock, snapshots every line and fee, and creates the checkout. `POST
  /me/checkouts/:id/pay` (Idempotency-Key) runs `startStkPush` for the
  checkout total.
- `payment_requests` gains `checkout_id`; its CHECK becomes exactly one of
  booking / order / checkout. **`applySettlement` stays the one copy** of
  the settle rules; for a checkout it calls a new checkout-settlement
  step (the sibling of `applyOrderPayment`) in the same transaction.
- **Settling splits the checkout into one part order per seller**
  (`orders kind='part'`, `P-` ref, `checkout_id`, `fulfilment`
  `delivery` / `pickup`, status `paid`), with `order_items` (`oit_`) lines.
  Money per order: gross = its items + its delivery fee; commission =
  `commission.parts` x items only (snapshotted per item); net = gross -
  commission (the existing CHECK holds). One payee per order, as ever.
  *(builder's call)* commission is computed per item line in integer
  cents and rounded down (in the seller's favour), never as a float.
- **The `orders` table must loosen.** Today `request_id`, `quote_id` and
  `car_id` are `NOT NULL` (migration `20261122090000_garage_orders`), the
  order's money is "the sum of the paid quotes' snapshots", and the payout
  run reads the car's plate for every order line
  (`modules/payouts/service.ts`). A checkout order has no request or
  quote, and its car is optional (set only when the customer shopped with
  "fits my car"). PT7 makes the three nullable with a CHECK: either
  (`request_id` and `quote_id` and `car_id`, no `checkout_id`) or
  (`checkout_id`, no `request_id`/`quote_id`); its money is the sum of its
  `order_items` snapshots plus the delivery fee; and the payout line shows
  the order ref and item count where there is no plate. Every garage test
  must still pass unchanged.
- A store order on a car (via "fits my car") goes on that car's service
  record once completed, like a quote-fallback part order.
- The seller is notified of a new paid order (feed, and SMS/email per its
  preferences). The customer gets an order page per seller and a
  checkout summary.

## Fulfilment

```
paid -> in_progress (packing, optional) -> ready -> completed
                                             |
                              problem (per item) -> Ops or seller
```

- **Delivery:** the seller marks it dispatched (optional, `in_progress`)
  then delivered (`ready`). **Pickup:** the seller marks it ready for
  collection (`in_progress`, the customer is notified with the outlet's
  address and hours), then collected (`ready`). *(builder's call)* whether
  collection uses a short code like the hire handover; v1 can trust the
  seller's tap because the 72 h window lets the customer object.
- **The 72 h clock starts at `ready`**, then the order auto-completes
  (existing `autoConfirmReadyOrders`). The customer can confirm sooner
  ("Got it, all good").
- **A seller who hasn't dispatched or made it ready within 3 days of
  payment** *(our call)*: the customer may cancel that seller's order for
  a full refund (stock returns). Other sellers' orders are not touched.

## Problems, refunds and Ops

- **Per item.** Within the 72 h window the customer reports one or more
  items: `wrong_part`, `damaged`, `not_as_described`, `not_received`
  (not received covers the whole order). Photos optional through
  `createUpload()`. The order moves to `problem`, stopping the clock.
  **The whole seller order waits** until every reported item is settled;
  other sellers' orders in the same checkout carry on and pay out as
  normal.
- **The seller has 48 h to accept or dispute.** Accept = the part comes
  back (the seller collects it or the customer returns it to the outlet,
  at the seller's cost), the seller marks it received back, and that
  item's money (price; the delivery fee only if the whole order is
  refunded) is refunded through `executeRefund`. Dispute, or no answer in
  48 h, sends it to Ops.
- **Ops** resolves on the existing "Garage jobs and parts" console, now
  showing items: refund items (all or some) or release. Ops can refund
  without the part coming back (e.g. not received). Audited, Idempotency-
  Key, as GS3.
- **Refunds per item need a new key.** The refunds table's partial
  unique `refunds_order_payment_reason` is `(payment_request_id, reason)
  WHERE order_id IS NOT NULL`. One checkout payment is shared by several
  sellers' orders, so two sellers' refunds with the same reason would
  collide, as would two items of one order. PT8 adds `order_item_id` to
  refunds and keys store refunds on `(order_item_id, reason)` (plus one
  row for a refunded delivery fee per order), leaving the garage index
  as it is for orders without a checkout. *(builder's call)* the exact
  shape; the rule is one refund per item, never two.
- **Refunding a paid order** (the 3-day no-dispatch cancel, or Ops
  refunding everything) ends it `refunded`; the existing `cancelled` stays
  unpaid-only.
- **Payout** of a completed order = its net less the net of refunded
  items (and the delivery fee if refunded). The payout line carries the
  adjusted take-home. Stock of a returned item goes back on hand as a
  `return` movement only if the seller says it can be resold.

## Moderation, reports and prohibited parts

- **Ops product queue** (`admin_reviewer`, a new `parts_products` queue):
  products in `pending` (a seller's first 20) and reported products.
  Checklist-first on `lib/review-checklist.ts` like outlets: photos match
  the title, category right, condition plausible, no prohibited item,
  price plausible. Approve, send back (`action` with a note) or reject.
- **Report a listing** (signed-in customer): reason (counterfeit,
  wrong category, prohibited, misleading, other) and note. Reports land in
  the queue; Ops can take the product down (`removed`, note to the
  seller, audited, notified) or dismiss.
- **Pausing a seller's shop**: there is no Ops merchant-pause today
  (`/admin/merchants` has checklist, document decision, approve,
  request-changes and reopen only). PT5 builds "pause this seller's
  parts": every live product goes `paused`, the seller can't resume them,
  audited, notified; Ops lifts it. *(our call)* No automatic strike count in v1; Ops
  sees the seller's takedown history on the case.
- **Prohibited items**: the merchant T&Cs carry the list, and categories
  carry `used_allowed`. **The owner names the list** before PT5 ships.

## Reviews

- A customer can rate a product (1-5, optional text) once per item from a
  **completed** order that wasn't refunded. Shown on the product with the
  real count; no rating is shown with fewer than 1 review, and nothing is
  ever seeded or faked.
- The seller's rating on the product page is the average across its
  products' reviews, with the count. *(our call)* Seller replies and
  review moderation beyond Ops removing abuse are later.

## Search and browse

- Postgres full-text search on title, brand, category and description,
  plus **exact match on normalised OEM numbers and SKUs** (a part number
  typed in the search box finds the part). *(builder's call)* tsvector
  column and index.
- Filters: category, make / model / year (fitment, `universal_fit`
  always matches), "fits my car" (a car from My cars), condition, price
  range, county (of the outlet), delivers to my county, in stock only.
- Sort: relevance (when there's a query), newest, price low-high,
  price high-low. **Cursor pagination only** (`lib/pagination.ts`), keyset
  on the sort key plus id.
- Only `live` products of `live` outlets of approved, unpaused merchants
  with available stock > 0 are shown (out-of-stock shown only when the
  filter is off, labelled "Out of stock", can't be added).

## The merchant's products dashboard

- Portal nav "Products" (shown when the merchant has a parts outlet or
  picked "Spare parts").
- **Overview**: take-home this month (shillings), orders to dispatch,
  open problems, low-stock count, products by status, best sellers by
  units. Nothing is shown that isn't counted from real rows. *(our call)*
  Product page views are not counted in v1, so no views stat.
- **Products list**: search, filter by status / category / low stock /
  out of stock, cursor-paged. Bulk actions: pause, resume.
- **Product detail**: the listing as customers see it, stock with its
  movement history and an "Adjust stock" form (reason required), units
  sold, take-home earned, reviews, open problems, edit, pause, delete
  (a draft only; anything once live is paused, never deleted, because
  orders point at it).
- **Price shown with take-home**: the form asks a preview endpoint for
  "you keep KES X" per unit, as the quote form does. The rate is never
  sent.
- **Low-stock alert**: when available stock crosses down to or below the
  threshold, one notification (feed, plus SMS/email per preferences),
  again only after stock has gone back above it. Out of stock is its own
  line.
- **Delivery fees** are set on the parts outlet (premises detail).
- **Orders** stay in "Jobs and orders" with item lines and the dispatch /
  ready / collected buttons.
- **Bulk CSV**: a downloadable template; upload goes through
  `createUpload()` (CSV has no magic bytes, so *(builder's call)* the
  type check for text: parse it, reject binary). Validate every row, show
  a preview with row errors, then commit in one go. Rows create
  **drafts** (photos are added per product) or update price and stock of
  existing products **by SKU**. Fitment in the CSV as a simple
  `Make|Model|from-to` list per row against the CRAL list; unknown makes
  are row errors, never created.

## Built in PT4 (2026-12-01)

Migration `20261202090000_parts_products`; module `modules/parts-products/`;
contract `openapi/merchant-parts.yaml`; merchant `pages/{ProductList,AddProduct,ProductDetail}.tsx`,
`components/parts/{ProductFields,ProductPhotos,DeliveryFees}.tsx`.

- **Tables:** `parts_products` (`prd_`), `parts_product_photos` (`pph_`),
  `parts_product_fitments` (`pft_`), `parts_stock_movements` (`psm_`);
  `merchants.parts_approved_products` (PT5 increments it on approval);
  `outlets.delivery_in_county_*` / `delivery_elsewhere_*` (null = doesn't
  deliver there). DB CHECKs: condition and status sets, price > 0,
  `0 <= stock_reserved <= stock_on_hand`, fitment years in order. SKU is
  unique per merchant ignoring case (409 `sku_taken`); OEM numbers are a
  GIN-indexed `text[]`, stored upper case, letters and digits only.
- **A draft** can name any of the merchant's own parts outlets (422
  `outlet_not_parts` for a garage or someone else's). The category must be
  an active leaf (422 `category_not_leaf` / `category_not_found`); a
  category with `used_allowed = false` refuses `used` and `refurbished`
  (422 `used_not_allowed`). Fitment models must be active on the list.
- **Submit** needs the account approved (409 `merchant_not_approved`), the
  outlet live (422 `outlet_not_live`), a photo, and fitment or
  `universal_fit`. Under 20 approvals it goes `pending` (or `review` back
  to the reviewer who had it) and the seller gets a feed line
  (`subject_type: parts_product`, CTA `/products/:id`); from 20 it goes
  `live` at once.
- **Editing:** locked while Ops has it (409 `product_locked`) and after a
  takedown (409 `product_removed`). On a live or paused product of a
  seller under the 20-rule, a new category, condition, `universal_fit` or
  fitment list sends it back to `pending`. Price and words change at once.
  Only a draft can be deleted.
- **Stock** changes through `POST .../stock` (a signed change and a
  reason, audited) or, from PT7, checkouts. One conditional update keeps
  on hand >= reserved and >= 0 (422 `stock_below_reserved`); every change
  writes a movement row with the totals after it. "Units sold" is counted
  from `sale` and `return` movements, never stored. Low = available above
  0 and at or under the seller's threshold; out = none available. The
  low-stock *alert* (notification) is PT9; PT4 shows the state and counts.
- **Take-home:** every product carries `take_home` per unit and
  `POST /merchant/parts/price-preview` answers the form, both from
  `lib/commission.ts#takeHome` at `commission.parts` (the same rounding
  as garage quotes, one rule). The rate is never sent.
- **Portal:** nav "Products" right after Premises when the merchant has a
  parts shop or picked spare parts on this device; its badge counts
  products sent back and products out of stock. The list filters by
  status and stock and searches name, brand, SKU or an exact part number.
  The detail screen shows stock with its history, units sold, photos, and
  submit / edit / change stock / pause / delete-draft by status. The
  premises screen of a parts shop has a Delivery card.
- Not from a canvas (none exists for parts products): built from
  `tokens.ts` and the sale-listing screens.
- Moved to v2 in Phase 7 M7a, with the `with_cral` filter and the
  changed-fields-only edit: "Merchant products on v2" below.

## Built in PT5 (2026-12-01)

Migration `20261203090000_parts_moderation`; module `modules/admin-parts/`
(Ops), `modules/parts-store/reports.ts` (customer); contracts
`openapi/admin-parts.yaml`, `openapi/customer-parts.yaml`; console
`pages/parts/{Queue,Case,Reports}.tsx` (nav "Parts", queue `parts` on the
Team tab).

- **Review** is checklist-first on `lib/review-checklist.ts`
  (`platform_settings` `parts_review.checklist`: photos are of this part,
  title and category match, condition believable, not prohibited, fitment
  looks right, price plausible). Every item answered before any decision;
  approve needs no flags, the account approved, the seller not paused and
  a photo. Answers go stale when the seller resubmits (and photo answers
  when a newer photo arrives). `admin_reviewer` with the `parts` queue.
- **The 20-rule count:** a product's first approval sets
  `first_approved_at` and adds one to `merchants.parts_approved_products`
  in the same transaction; a re-approval after an edit doesn't count again.
- **Takedown** (`POST /admin/parts/products/:id/take-down`, note required)
  makes it `removed`, final for the seller, closes its open reports
  (`actioned`) and tells the seller why. Orders already placed are not
  touched.
- **Reports:** `POST /parts/products/:id/reports` (signed in, live products
  only, one open per customer per product, 5 an hour). Ops dismisses or
  takes the product down from `/parts/reports`. The seller never sees who
  reported. Open reports are the `parts_reports` Inbox queue (O2e,
  2026-12-10; each report counts, oldest by `created_at`).
- **Pausing a seller's parts** (`POST /admin/merchants/:id/parts-pause`,
  note required; `.../parts-resume`): every live product goes `paused` with
  `ops_paused`; while `merchants.parts_paused_at` is set the seller gets
  409 `parts_paused` on submit and resume, and Ops can't approve its
  products. Lifting puts exactly the `ops_paused` products back on sale.
  The merchant portal shows "Paused by CRAL" and hides its own resume.
- The case shows the commission at today's parts rate (Ops only), the
  seller's approved count, how many of its products were taken down, the
  shop and its visit date.
- Decisions, takedowns, report resolutions and pauses take an
  `Idempotency-Key`; everything is audited (`parts_product.*`,
  `parts_report.dismissed`, `merchant.parts_paused/resumed`).

### Prohibited parts (default list, for the owner to confirm)

The design left this list to the owner; PT5 shipped with this default in
the reviewer's checklist help, to confirm or change. It is **not yet in the
merchant terms** (that is a copy change for the owner):

- Counterfeit or copied branded parts (sold as genuine when they aren't).
- Used airbags, seat belts, brake pads and brake hoses (those categories
  are new-only via `used_allowed`), and any used safety-critical part a
  reviewer judges unsafe.
- Stolen parts or parts with removed or altered serial numbers, and
  number plates, logbooks or chassis plates.
- Devices that defeat emissions controls, speed governors or odometers.
- Anything illegal to sell in Kenya.

## Built in PT6 (2026-12-01)

Migration `20261204090000_parts_search` (indexes only); module
`modules/parts-store/service.ts`; contract `openapi/customer-parts.yaml`;
customer `pages/parts/{PartsShop,ProductPage,Cart}.tsx`,
`components/parts/ProductCard.tsx`, `lib/parts-store-api.ts`.

- **One public predicate**, `parts-store/service.ts#liveProducts`: product
  `live`, outlet `live`, merchant approved and not parts-paused. Search,
  the product page and public photos all start from it.
- **Allowlist:** the customer sees the part, price, stock available, the
  seller's claims (condition, fitment) as claims, part numbers, and the
  shop's name, county, recorded visit date (only from a real visit) and
  delivery fees. Never the merchant's contact, the commission, reserved
  stock, take-home or a reviewer note (a test checks the JSON).
- **Search:** `q` matches title, brand and description with Postgres full
  text (`simple` config, GIN expression index) or a title substring, or
  exactly an OEM number or SKU ignoring spaces and dashes. **No relevance
  sort** (a deviation from the design's "relevance when there's a
  query"): keyset paging on a computed rank is awkward, so matches come in
  the chosen order, newest by default; price low-high and high-low.
- **Filters:** category by slug (a top-level one covers its children),
  fits by `model_id` (+ `year`) or `make_id` with universal parts always
  matching, condition, the shop's county, max price, and in stock (default;
  out of stock is shown only when asked, labelled). Cursor paging, 24 a
  page behind "Show 24 more", like `/hire`.
- **"Fits my car"**: a signed-in customer with cars linked to the list
  (PT3) picks one; it fills make, model and year. Anyone can pick make,
  model and year in Filters.
- **Pages:** `/parts` (and `/parts/c/:slug`) is results first in the hire
  page's frame, with a "Can't find the part? Ask dealers" box; the PT2
  explainer (now `PartsAbout`, about the quote flow) follows. `/parts/p/:id`
  is the product page with add to cart and "Report this listing" (sign-in
  first). `/cart` groups lines by shop.
- **The cart is on the device** (localStorage `cral.parts.cart.v1`,
  wrapped in try/catch, shared across tabs by the storage event). It keeps
  ids, quantities and what was seen; checkout (PT7) re-reads the server.
  Quantity is capped at the stock available and 20. PT6 shows no checkout
  button: the cart says checkout is on its way.
- Not from a canvas (none exists for the parts store): built from
  `tokens.ts` and the hire search page.

## Built in PT7 (2026-12-01)

Migration `20261205090000_parts_checkout`; module `modules/parts-orders/`
(`checkout.ts`, `settlement.ts`, `stock.ts`, `orders.ts`), job
`jobs/parts-checkout-expiry.ts`; contracts `openapi/customer-parts.yaml`,
`openapi/merchant-parts.yaml`; customer `pages/parts/{Checkout,StoreOrderPage}.tsx`
(`/checkout`, `/parts-orders`, account menu "Parts orders"); merchant
`pages/PartsOrders.tsx` (nav "Parts orders" after Products, badge = to send).

- **Tables:** `checkouts` (`chk_`), `checkout_shops` (`cks_`),
  `checkout_items` (`cki_`), `order_items` (`oit_`); `orders` gains
  `checkout_id`, `fulfilment`, `delivery_fee_*`, `delivery_address`,
  `delivery_county`, and `request_id` / `quote_id` / `car_id` become
  nullable under `orders_shape_check` (a quote order has request, quote
  and car and no checkout; a store order has a checkout, no request or
  quote, `kind = part`, a fulfilment and a fee). `payment_requests` and
  `refunds` gain `checkout_id`; their one-subject CHECKs widen to three.
- **Preview** (`POST /me/checkouts/preview`) re-prices the device cart and
  lists every problem; **create** (`POST /me/checkouts`, Idempotency-Key)
  refuses on the first. Delivery fee = the shop's in-county fee when the
  address county is the shop's, else its elsewhere fee (null = refused).
  Commission per line = line - `takeHome(line, commission.parts)` (one
  rounding rule with the merchant's preview).
- **Holds:** create holds every line (conditional update, products in id
  order) or none; 15 minutes; paying pushes it to at least 10 minutes
  ahead. One open checkout per customer (partial unique index): a new one
  cancels the old and gives its stock back. `expireCheckouts` (BullMQ,
  every 5 minutes) gives back stock of unpaid checkouts past the hold,
  waiting while a prompt is still open.
- **Limits:** 20 of a product per checkout; total at most
  `platform_settings` `parts.checkout_max_total` (seeded KES 250,000;
  **confirm the live Daraja / Co-op limit before go-live**).
- **One prompt** (`POST /me/checkouts/:id/pay`) through `startStkPush`
  (subject `checkoutId`, purpose `checkout`). `applySettlement` stays the
  one copy of the settle rules and calls `settlement.ts#applyCheckoutPayment`
  in its transaction: held stock becomes `sale` movements and the checkout
  splits into one `orders` row per shop (`P-` ref, `paid`, gross = items +
  fee, commission on items only, so the shop keeps the whole fee) with its
  `order_items`. Each shop gets a feed line + SMS/email per its
  preferences (`subject_type: parts_order`, CTA `/parts-orders/:id` in
  both apps); the customer gets a feed line.
- **Money that can't be applied is refunded, never kept**
  (`refunds.checkout_id`, one per payment and reason): paid twice
  (`checkout_duplicate`); paid after the hold with every line gone
  (`checkout_closed`, whole payment); paid after the hold with some lines
  gone (`checkout_short`: those lines, plus a shop's fee when nothing of
  that shop is left), the rest placed. A wrong-amount callback changes
  nothing (the shared rule).
- **Reads:** the customer sees their orders with the shop's address,
  phone and hours; the shop sees lines with take-home, the customer's
  first name, and on a delivery while open (`paid`, `in_progress`,
  `ready`, `problem`) the customer's phone and the address (owner's call,
  2026-12-01; built here rather than PT8 because it is read-only). Never
  the commission.
- **The garage engine skips store orders** for now: its customer, merchant
  and Ops lists, its detail lookups, the 72 h sweep and the merchant
  service record filter `checkout_id IS NULL`. Store orders already count
  in the merchant's money "clearing" (paid, not yet confirmed). PT8 brings
  them into fulfilment, the 72 h sweep, Ops and payouts (the payout line
  currently reads "NO PLATE" for an order with no car).
- Not from a canvas: built from `tokens.ts`.

## Built in PT8 (2026-12-02)

Migration `20261206090000_parts_fulfilment`; `modules/parts-orders/fulfilment.ts`
(+ routes, Ops reads in `orders.ts`); customer `StoreOrderPage.tsx` actions;
merchant `PartsOrders.tsx` actions; console `pages/parts-orders/{Queue,Case}.tsx`
(nav "Parts orders", `admin_support` / `admin_finance`).

- **The shop:** `POST /merchant/parts-orders/:id/sent` (paid -> in_progress:
  "sent" for delivery, "ready to collect" for pickup), `.../handed-over`
  (paid or in_progress -> ready: "delivered" / "collected"; the 72 h clock
  starts). Collection trusts the shop's tap (no code): the 72 h lets the
  customer object.
- **The customer:** `POST /me/parts-orders/:id/confirm` (ready ->
  completed), `.../problem` (ready only: items with `wrong_part` /
  `damaged` / `not_as_described`, or `not_received`, which covers every
  item; the order goes `problem`), `.../cancel` (paid, not sent, 3 days
  after payment: the whole order refunded, the stock returned as `return`
  movements).
- **The shop answers a problem** within 48 h: `.../refund-items`
  (Idempotency-Key; "the parts are back: refund them") or `.../dispute` (a
  note to CRAL). The 48 h is not a lock: Ops can decide any time, and the
  console shows "waiting for the shop" until it runs out or the shop
  disputes.
- **Ops** `GET /admin/parts-orders` (problems first), `GET .../:id` (with
  the commission), `POST .../:id/resolve` (Idempotency-Key): refund the
  ticked problem items, release the rest, a note both sides read.
- **Settling:** once no item is in `problem`, a fully refunded order is
  `refunded` and its delivery fee goes back too; otherwise it completes
  (`confirmed_by` `customer` when the shop refunded, `ops` when Ops
  decided) and its money columns drop by the refunded items, so the payout
  is what is left. A fully refunded order keeps its numbers (it is never
  payable), so `orders_money_check` holds.
- **Refunds per item:** `refunds.scope_key` (an item id, `fee:<order>`,
  `order:<order>`), unique per payment, reason and scope; the garage index
  now applies only to rows without a scope. Reasons `item_refunded`,
  `fee_refunded`, `order_not_sent`. Sent by `executeRefund` after commit.
  All of a checkout's partials together never pass its payment
  ([`payments.md`](./payments.md)). They are taken from the payment that
  bought the order: `paymentOf` skips one that went back whole
  (`checkout_duplicate`, `checkout_closed`), where it used to take the
  oldest (fixed 2026-12-10). If the limit ever skips an item's refund, the
  item still reads `refunded`; `refund.limited` in the audit names it.
- **72 h sweep:** `autoConfirmStoreOrders` runs in the garage confirm job
  (every 15 minutes).
- **Payouts:** a completed store order is payable through the shared
  `payableOrders` / `cutPayoutRun`; its line reads "PARTS ORDER" where a
  garage job shows the plate.
- Not from a canvas: built from `tokens.ts`.

## Built in PT9 (2026-12-02)

Migration `20261207090000_parts_stock_alerts`; `modules/parts-products/{stock-alerts,tools}.ts`;
merchant `pages/ImportProducts.tsx` and the overview tiles on `ProductList.tsx`.

- **Low-stock alerts:** `parts_products.stock_alert` (`none` / `low` /
  `out`) remembers the last alert. `checkStockAlerts` runs in the
  transaction of every on-hand change (a seller's adjustment, a sale at
  checkout, stock back from an unsent order, a CSV import) and tells the
  seller once on crossing into low and once on running out; going back
  above the threshold resets it. Reservations don't alert. Category
  `booking` (the one orders use), so SMS/email follow those preferences.
- **Overview** `GET /merchant/parts/overview`: take-home this month
  (completed store orders since the start of the Nairobi month), orders to
  send, open problems, low / out of stock, products by status, best sellers
  by units in the last 30 days (sale and return movements). Shillings only.
  Shown as tiles on Products.
- **CSV import** `POST /merchant/parts/products/import` `{ csv, commit }`.
  **Deviation from the design:** the browser reads the file and sends its
  text in a JSON body (1 MB, 2,000 rows), instead of an upload through
  `createUpload()` (which only accepts images and PDFs): nothing is stored,
  so there is no file to type-check. Columns: `sku, title, category,
  condition, price_kes, stock, brand, description, oem_numbers, fits, shop,
  low_stock_threshold`. Category is a sub-category slug or
  `Parent > Child`; condition `genuine` / `aftermarket` / `used` /
  `refurbished` (or the full values); fits `Make|Model|2007-2012; ...` or
  `universal`, against CRAL's list (an unknown make is a row error, never
  created). `commit: false` previews every row; `commit: true` applies all
  in one transaction, or nothing while any row has an error. A known SKU
  updates price and sets stock (an `adjust` movement, never below what is
  reserved); any other row becomes a draft. The template downloads from
  the import page.

## Built in PT10 (2026-12-02)

Migration `20261208090000_parts_reviews`; `modules/parts-store/reviews.ts`;
customer `components/parts/Reviews.tsx` (product page, order page, card);
console `pages/parts/ReviewsAdmin.tsx` (`/parts/reviews`); merchant
`/join/parts` and onboarding copy.

- **Reviews** `parts_product_reviews` (`prv_`): `POST
  /me/parts-orders/:orderId/items/:itemId/review` (1-5, optional words),
  only for an item of a **completed** order that wasn't refunded (409
  `not_reviewable`), once per item (unique `order_item_id`, 409
  `already_reviewed`). `GET /parts/products/:id/reviews` lists visible
  reviews newest first with the reviewer's first name only.
- **Averages** come from visible reviews with their real count, one
  decimal: `rating` on search results and the product page, and the
  seller's `shop.rating` across its products. Null (nothing shown) when
  there are none; nothing is seeded or faked.
- **Ops** `GET /admin/parts/reviews`, `POST /admin/parts/reviews/:id/remove`
  (a note; `admin_reviewer` with the `parts` queue; audited) for abuse.
  Sellers can't hide or answer reviews (later, if wanted). Reviews are
  not an Inbox queue: they go live on submit, so nothing waits on Ops
  (O2e: not built, owner to confirm).
- **Copy:** `/join/parts` now leads with listing stock (search by part
  number or car, pay CRAL, deliver or pickup, the first 20 products
  checked, new-only safety categories, CSV import) and keeps quote
  requests as the second way in; onboarding's "Spare parts" reads "List
  your stock; customers buy it from your shop".

## Customer screens

Look and feel follow `/hire` and `/drivers` (results first, the search
box, the filter sheet, the listing card and detail layout), from the
parts canvas if the owner shares one; otherwise built from `tokens.ts`
and flagged "not from a canvas".

- `/parts`: search box (part name or number, and "fits my car"), category
  chips, results grid, filter sheet; the PT2 landing content (how it
  works, FAQ, EarnBand) moves below the results, as `HireAbout` does.
- `/parts/c/:slug` category, `/parts/p/:id` product: gallery, price,
  condition, "seller says it fits", OEM numbers, stock, seller name with
  its outlet's county and recorded visit date, delivery and pickup
  fees, reviews, add to cart, report.
- `/cart`, `/checkout` (sign-in, delivery/pickup per seller, address,
  total, pay by M-Pesa, waiting for the prompt), and the order pages
  under `/my-parts` alongside the quote requests.
- "Can't find it? Ask dealers" on search results with no match and on the
  landing, to the existing request form.
- The customer never sees the commission. The merchant never sees the
  rate or the customer's phone.

## Cart, checkout and store orders on v2 (Phase 7 C7b1, 2026-12-07)

Client only; no API, money or fee change. Not from a canvas file.

- `/cart`, `/checkout`, `/parts-orders`, `/parts-orders/:id` on v2. Rules
  in `lib/parts-checkout.ts`, tested.
- Checkout is two steps, so one checkout can never become two payments:
  the form only creates the checkout ("Continue to pay", one keyed
  attempt; the API replays it) and moves to `?checkout=<id>`; every
  M-Pesa prompt is sent from that screen, for that checkout, through the
  shared `MpesaPay` panel (the C3 money moment). A reload mid-prompt
  reads "waiting" on the same checkout. A late callback still lands (10 s
  reads for two minutes after a prompt ends or the hold runs out), and a
  closed checkout says what happened to the money, never "nothing was
  charged" when money came.
- Every total, fee and the M-Pesa limit are the API's (`PriceSlip` with
  the API total). The cart's own sum is labelled "Parts" and delivery is
  added at checkout, as before.
- Cancelling a store order after 3 days now asks first; confirm, problem
  and cancel re-read the order after a failed call.
- `/checkout` and the order pages stay outside the launch switch (R2);
  `/cart` stays behind it.

## Parts shop and product pages on v2 (Phase 7 C7b2, 2026-12-07)

Client only; no API, money or fee change. Not from a canvas file.

- `/parts`, `/parts/c/:slug` on the `/hire` and `/buy` search frame:
  search box, category chips (a second row for a category's own parts),
  "Fits my car", Filters, county and sort pills, removable tags, v2
  `ListingCard`s, "Show 24 more", every state (loading, slow, offline,
  error, empty, filtered-empty). "Can't find the part?" links to
  `/my-parts`.
- A card's facts are brand, the seller's condition and fit, and a rating
  only with its real count; stock shows only when low ("Only N left") or
  gone. Words in `lib/parts-shop.ts`, tested.
- `/parts/p/:id`: `detailState` screens, the seller's claims labelled as
  such, stock from the live count, "Premises visited by CRAL on <date>"
  only from `visited_on`, delivery fees as the shop set them, add to cart
  with the same cap as the cart, report, reviews.
- Reviews and "Rate what you bought" on v2; stars are a drawn icon. A
  failed review re-reads what the account has.
- `/parts`, `/parts/c/:slug`, `/parts/p/:id` stay behind the launch switch
  (R2).

## Merchant products on v2 (Phase 7 M7a, 2026-12-09)

One small API change, contract first; no money or fee change. Screens
in `docs/decisions/merchant-portal.md` ("Products on v2").

- **`status=with_cral`** on `GET /merchant/parts/products` lists
  `pending` and `review` together, matching the `with_cral` count (the
  merchant's "With CRAL" chip sent `pending` and missed products a
  reviewer had claimed).
- **`stock=low|out` leave out `removed` products**, as the
  `low_stock`/`out_of_stock` counts and the overview already did. A
  removed product still lists under All and `status=removed`.
- The merchant's edit now sends only changed fields: the API treats any
  `fitments` list as a reviewed change (`updateProduct`), so v1's
  always-sent list took a live product of a new seller off sale on a
  price edit. No API change for it.

## Merchant parts orders and delivery fees on v2 (Phase 7 M7b, 2026-12-09)

No API or money change. Screens in `docs/decisions/merchant-portal.md`
("Parts orders and delivery on v2").

- The shop's refund (`POST /merchant/parts-orders/:id/refund-items`) now
  asks first, and its Idempotency-Key is one per attempt bound to the
  sorted item ids, reused on a retry (v1 minted a new key per tap).
- Money on the shop's order follows PT8's columns by status: none on a
  refunded order (it keeps its numbers on the wire), no keep figure on
  an open problem, "Customer paid, after refunds" on a settled order
  with a refunded item.
- Delivery fees: a blank fee is refused (v1 saved it as free), a saved
  free zone loads as Free, cents are kept.

## Found in review, 2026-12-01

- **A delivering seller sees the customer's phone** (owner's call,
  2026-12-01, "build with your suggestions"): on **delivery** orders only,
  from paid until the order completes, refunds or is cancelled; never on
  pickup orders, never on quote-fallback orders, and never afterwards.
  This is the one exception to "a merchant never sees the customer's
  phone". Built in PT8.
- **Tax receipts.** Sellers may owe KRA eTIMS invoices on each sale, and
  CRAL on its commission. Nothing in the design issues them; out of v1
  unless the owner says otherwise.
- The starting category tree and make/model list (PT3), the prohibited
  list (PT5), the M-Pesa limit check (PT7).

## Not in the store v1

Server-side cart across devices; product views; seller replies to
reviews; promotions, discounts and coupons; boosted products; CRAL-run
delivery; change-of-mind returns; variants (one product per size / side:
left and right are two products); a public seller storefront page.

# The quote fallback (PT1-PT2, built 2026-11-19)

Everything below is built and stays. Where it says "no catalog" or calls
the request form the way in, the store sections above now say otherwise.

### Owner decisions (2026-11-19)

- **Paid through CRAL**, upfront when the customer accepts a quote; the
  dealer is paid out after the customer confirms it's the right part.
- **Delivery is the dealer's own**, priced as a `delivery` line on its
  quote. CRAL arranges no riders.
- **Auto-confirm 72 h** after the dealer marks it delivered (or fitted),
  unless the customer reported a wrong part first.
- **Commission** is its own admin-only setting, `commission.parts` in
  `platform_settings`, seeded at the hire rate (migration
  `20261123090000_parts_orders`). Never shown to a merchant: the API sends
  shilling take-home amounts only.

### One engine, not a second copy (PT1, built 2026-11-19)

Migration `20261123090000_parts_orders`; no new module and no new ID
prefix. A parts request is a `quote_requests` row with `kind = 'part'`, a
parts quote is a `quotes` row, a part order is an `orders` row with
`kind = 'part'`. Accept, pay (`startStkPush` -> `applySettlement` ->
`applyOrderPayment`), the 72 h sweep, Ops resolve, refunds and payouts
(`payableOrders` / `cutPayoutRun` / `payoutPosition`) are the GS3 code,
unchanged except for wording and the rate they read
(`verticalOf(kind)` in `modules/garage/service.ts`).

- **Parts outlets** are `outlets` with `kind = 'parts'`, created through the
  same `POST /merchant/outlets` and reviewed in the same Ops outlet queue
  (the checklist's `applies_when: garage` items skip them). A parts outlet
  has no `service_types` (ignored if sent). Same two gates: account
  approved -> outlet approved -> can quote.
- **Onboarding** step 1 offers "Spare parts". It is a premises offer like
  garage services: picked alone (or with garage services and nothing
  else) it sets `merchants.garage_only`, which now means "premises only"
  (no new column; drivers made the same "no offers column" choice).
  Submitting lands on `/premises/new?kind=parts`. The portal's "Garage
  jobs" nav item is now "Jobs and orders" (both kinds); the quote inbox
  holds both kinds.
- **A parts request** (`POST /me/parts-requests`) names one car from My
  cars that **has its chassis number** (422 `car_needs_chassis`: dealers
  quote against it), the part (`part_name`), details, the county and a
  **delivery address**. It goes to up to 5 live parts outlets of approved
  merchants in the county, one per merchant, oldest approval first (422
  `no_dealers_in_county`). `service_type` is null on it (a DB CHECK keeps
  each kind's fields). Same rate limit bucket as garage requests. Reading,
  cancelling and accepting use the `/me/garage-requests/:id` routes; the
  customer's lists take `kind` (default `service`, so the garage pages
  are unchanged).
- **Who sees the address:** only the dealers asked to quote, as with the
  chassis number. Never public.
- **A parts quote** must name `part_condition` (`genuine` / `oem` /
  `used`) and `fulfilment` (`fitted` at the dealer's premises, or
  `delivered`). Delivered needs at least one priced `delivery` line;
  fitted has none (422 `delivery_line_required` /
  `delivery_line_not_needed`). A garage quote names neither (422
  `not_a_parts_request`). `days_needed` reads as days to hand it over. A
  DB CHECK keeps condition and fulfilment both set or both empty.
- **A part order** has ref `P-YYMMDD-NNN` (the `G-` daily counter, its own
  letter) and snapshots the money at `commission.parts` on accept. The
  dealer marks it delivered or fitted (`POST .../ready`) straight from
  `paid` (or after the optional "start", shown as "getting it ready"):
  audit `order.delivered` / `order.fitted`, and the 72 h clock starts.
  **No extra-work quotes** on a part (409 `not_for_parts`): anything else
  is a new request.
- **"Right part"** is `POST /me/garage-orders/:id/confirm` on a part order
  (audit `order.right_part_confirmed`). **A wrong-part dispute** is
  `POST .../problem` (audit `order.wrong_part_disputed`): it stops the
  clock and holds the money for Ops, exactly like a garage problem.
- **Ops** settles it on the GS4 console, renamed "Garage jobs and parts",
  with a Garage / Parts filter (`GET /admin/garage-orders?kind=part`):
  release (the dealer is paid in its next run) or refund (every payment
  sent back by `executeRefund`). The case shows the part, its condition
  and fitted/delivered.
- **Customer screens:** `/my-parts` (account menu "My parts": the request
  form and the list), then the garage request and order pages, which
  read a parts request in its own words ("It's the right part", "Wrong
  part"). `/parts` is the public landing since PT2 (below).
- **Notifications** keep `subject_type: garage_request` / `garage_order`
  so the existing CTAs open the shared pages in both apps.
- **Service record:** a confirmed part order is on the car's record like a
  garage job (it carries `part_name`). The merchant's "Your work on this
  car" panel is not shown on a part order.
- Not from a canvas (none exists for parts yet): the screens are the
  garage ones with parts wording, built from tokens.ts.

### The parts sub-site (PT2, built 2026-11-19)

No API change and no migration: PT1 already sent a new parts request to
every asked dealer (one `notify()` per merchant in the request's
transaction, then `enqueueNotificationDelivery`, so SMS and email follow
each dealer's channel preferences). PT2 adds a test that pins it.

- **Parts is a live service** in `apps/customer/src/lib/services.ts`:
  masthead tab "Parts", front-door door "Buy a part", footer link. Its
  h1 and lede are the canvas `vertDefs` parts copy. The tab is active on
  `/parts` and `/my-parts`. "Coming to CRAL" now holds only buy and sell,
  moved to NEXT.
- **`/parts` is the landing** (`pages/parts/PartsHome.tsx`), public: hero,
  how it works, "you know what you're buying" (chassis, condition,
  delivery on the quote, paid upfront), FAQ, and an EarnBand to the
  merchant site's `/join/parts`. The hero's card goes to `/my-parts`
  (behind sign-in, which returns there) instead of embedding the form: the
  form needs My cars with a chassis number, so it is a signed-in screen.
- **Sitemap** lists `/parts`. About and the front door's copy name parts.
- **Merchant `/join/parts`** (`pages/join/PartsJoinPage.tsx`), on the
  `/join/garages` pattern: CTA `/create-account?offer=parts`, which now
  pre-selects "Spare parts" in onboarding. The merchant landing lists
  parts dealers under "Now open" with their own join link; "Coming to
  CRAL" there and in onboarding is car sellers only.
- Copy says dealers are **visited**: the outlet checklist's
  `visit_done` applies to parts outlets too. No dealer count is shown.
- Unsplash placeholder photo, credited in both `CREDITS.txt` files. Not
  from a canvas: built from tokens.ts.

### Not built

- Picking one named dealer. (The stock catalog this line used to rule out is the store, decided 2026-12-01, above.)
- Request photos; SMS to the customer (feed only, as with garage).
- Unpaid part orders don't expire on their own (the customer can cancel).

### Demo seed (dev only)

- `npm run seed:parts -w apps/api [-- --dry-run | --clear | --server]`
  (2026-12-02): 4 live parts shops on `seed:hire` merchants and 33 live
  products with fitments, stock and one free-licence photo each
  (`seed-assets/parts/NNN.jpg`, credits in `CREDITS.md`; no two the same).
  Same database guards as `seed:hire`; refuses production. SKUs `SEED-NNN`.
