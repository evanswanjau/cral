# M7a - Merchant Products on v2: implementation plan

> Built natively by the build session (Opus). The shipper runs the gate.
> From the M7 plan (Parts: M7a Products, M7b Parts orders and delivery
> fees) and its Fable plan review, applied below. **Split again:** the
> CSV import page moves to **M7a2** (the M7a diff was already past
> ~1,700 added lines without it); `/products/import` stays on v1 until
> then, unchanged.

**Goal:** `/products` (list, overview tiles), `/products/:id` (page,
sheets, photos, stock history) and the `/products/new` frame move to
`@cral/ui/v2`, with the bugs the plan found fixed. Same calls; an edit
sends only what changed; every claim backed by `modules/parts-products/*`.

**Spec:** `docs/plans/redesign.md` (Merchant), `docs/decisions/parts.md`
(PT4, PT5, PT9, "The merchant's products dashboard"), v2 tokens. No
canvas or preview screen: built from v2, flagged in the file headers.

## Global constraints

- No money rule change. Prices and take-home are the API's cents, shown
  with v2 `formatKes` (exact cents; v1's `fmtKes` rounded a KES 4,054.50
  price to 4,055). Take-home only from `take_home` and `price-preview`;
  never a rate, "%", "commission" or a hirer's deposit.
- Merchant copy "-" only (no U+2013/2014/2026). `usePageTitle`. R6 tab
  order and the nav and Today counts (`useProductCounts`,
  `useShopOrders`) unchanged.
- No Idempotency-Key added or removed: product moves send none, as v1
  (they move no money).
- The client can't know the seller's trust count
  (`parts_approved_products` isn't on the wire): back-to-CRAL wording
  stays v1's conditional "While CRAL is still checking your first
  products"; toasts read the status the API returned.

## API (contract first, small, no money)

- `openapi/merchant-parts.yaml`: `status` gains `with_cral` (pending +
  review, the `with_cral` count); `stock=low|out` leave out removed
  products, as the counts do.
- `ListProductsQuerySchema` gains `with_cral`; `listProducts` filters it
  and adds `status <> 'removed'` to the stock filters.
- Test: `parts-products.test.ts` "list filters (Phase 7 M7a)": with_cral
  lists pending and review only; low/out leave out removed and match
  the counts; removed still lists under All and its own status; an
  unknown status is 422.

## Files

- `lib/product-view.ts` (pure, tested), `lib/__tests__/product-view.test.ts`.
- `lib/parts-products-api.ts`: `ProductPage`, `useProductPages(filter)`
  (key `["parts-products", filter, "pages"]`, cursor),
  `useMovementPages(id)` (key `["parts-product", id, "movements",
  "pages"]`); `useMovements` goes; `useProductList`/`useProductCounts`
  stay for the nav, Today and the offering check. The product
  invalidation also refreshes `["parts-overview"]` (stock counts).
- `components/products/{ProductRows.tsx (rows, overview tiles),
  ProductParts.tsx (mast, notes, facts), StockCard.tsx,
  ProductPhotos.tsx (moved from components/parts), ProductSheets.tsx
  (edit, stock, delete), products.css}`.
- `components/parts/ProductFields.tsx` keeps the v1 look (the Onboarding
  PR moves the form primitives); its rules move to `product-view.ts`.
- Pages: `ProductList.tsx`, `ProductDetail.tsx` (keyed by id),
  `AddProduct.tsx` (frame).

## View rules (`product-view.ts`)

- `productStatus`: Draft, With CRAL (pending and review), Sent back,
  Turned down, On sale (the only verified tone), Paused, Taken down.
- `stockWords` from `stock.state`; `productActions` mirrors the API
  (`EDITABLE`, `SUBMITTABLE`, pause on live, resume on paused and not
  `paused_by_cral`, delete on draft, photos on all but removed, nothing on
  removed but the record).
- `productSendBlockers`: photo, fitment, live shop, in the API's words.
  No `paused_by_cral` blocker (a CRAL pause blocks via
  `merchants.parts_paused_at`, not on the wire; the 409 shows inline).
- `parseShillings` splits the text ("4,054.50" is 405450), never
  `Number(x) * 100`; `shillingsText` shows a stored price with its cents.
- `productEditBody(form, p)`: only changed fields, compared after the
  API's normalising (part numbers upper case, letters and digits, no
  repeats; blank brand, SKU, engine = null; fitment order ignored). The
  fitment list goes up only when it differs.
- `backToCralWarning`, `savedWords`, `sentWords`, `canRemoveProductPhoto`
  (draft any; else one stays; never removed), `moveWords` (Nairobi time),
  `fitsWords`, `priceWords`, `PRODUCT_FILTERS`, `filterCount`,
  `emptyWords`, `stockChange`, `productFormErrors` (API price bounds),
  `toCreateInput`.

## States

List: skeleton + SlowBar, ErrorState, OfflineState, offline line over
cached data, EmptyState by shop, products and search, "Show more" (off
offline), counts kept from page 1 while a filter loads, search with
Clear. Page: skeleton, "Product not found" only on a 404 (any other
failure is a load error), error, offline; stock history with its own
loading, error and "Show more". Sheets mount only when open, stay open
while their call runs, show their error inside, and re-read the product
after a failure; every move and confirm off offline.

## Review focus

1. A price edit of a live product stays on sale (no fitments sent).
2. No price drift on cents (4054.50 round-trips; no call when untouched).
3. Photo remove never offered where refused; nothing changes on removed.
4. Nav and Today counts unchanged.
5. Every sentence backed by `modules/parts-products/*` or `admin-parts`.

## Plan review (Fable) - applied

From `m7-plan-review.md` (M7a, API and "Both" items):

- MUST: trust can't be known on the client: v1's conditional wording
  kept in the edit sheet; save and send toasts from the returned status
  ("It's with CRAL, off sale until checked" on pending/review).
- MUST: prices keep cents: the field shows "4054.50"; decimals parsed by
  string split; tests for both directions and for 4054.50.
- SHOULD: the diff normalises first (part numbers, blank brand/SKU/
  engine, fitment order); tested.
- SHOULD: `paused_by_cral` send blocker dropped; the API's 409 shows
  inline.
- SHOULD: removed hides edit, photo add and remove (409
  `product_removed`).
- SHOULD: "Send" (not "List it", not "Put on sale"); toast says on sale
  or with CRAL.
- SHOULD: overview take-home tile reads "From orders done this month",
  never paid or earned.
- NIT (import preview says update rows change the price at once): moves
  with the import page to M7a2.
- API SHOULD: `with_cral` in the contract and `ListProductsQuerySchema`
  in the same change, with tests.
- BOTH SHOULD: no T&C detail on screen; only lines tied to the action in
  view (the first-20 check by the Send button, the back-to-CRAL line in
  the edit sheet when a reviewed field changed). Recorded in
  `merchant-portal.md`.
- BOTH NIT: 44 px targets and visible focus (v2 buttons and chips; the
  fitment row's Remove raised from 36 to 44 px).
- Owner item (orchestrator): `parts-orders/fulfilment.ts` notifications
  round with `kesText` while screens show cents; recorded in
  `redesign.md` Status, API copy unchanged.

## Diff review (Fable) - applied

No musts. All applied:

1. `productEditBody` skips the fitment compare when the product is
   universal before and after (a stale hidden list isn't a change); tested.
2. The stock sheet's count keeps digits only on change.
3. `ProductFields` keeps digits only in "How many you have" and the
   low-stock flag.
4. A blank low-stock flag is left out on create (the API defaults to 2;
   `ProductInput.low_stock_threshold` is optional); tested.
5. The take-home preview clears at the start of each new price, so a
   stale figure never shows.
6. Photos change on every status but removed (the API refuses only
   removed); remove still asks first and keeps the last-photo rule.
7. The edit sheet's "A new price and new words show at once" only on
   live; otherwise "Saves at once."
8. The list keeps room for the overview tiles with a skeleton while they
   load; a failed overview stays silent.
9. `productFormErrors` uses `getUTCFullYear()`, as the API does.
10. Draft's tone checked against design.md: v2 has five tones and no
    neutral one, so Draft stays pending, as on Vehicles.
