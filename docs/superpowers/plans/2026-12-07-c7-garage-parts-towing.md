# C7 - Garage, parts and towing on v2: implementation plan

> For agentic workers: this plan is built natively by the build session
> (Opus) and reviewed by Fable (plan, then diff). The shipper runs the
> gate. Steps use checkboxes.

**Goal:** the customer pages for garage, parts and towing on v2, reusing
C1-C6 pieces, with the R2 launch switch still holding.

**Spec:** `docs/plans/redesign.md` (C7 row, Review focus 1, R2 launch
switch), `docs/decisions/services.md` "Launch switch", `garage.md`
GS2-GS4, `parts.md`, the parent session's C7 brief.

## The split (recorded here, as the brief asks)

About 4,000 lines across three verticals is too much for one clean PR.
C7 ships as three PRs, one after another, each off fresh `develop`:

| PR | Branch | Pages |
|----|--------|-------|
| C7a garage | `feature/redesign-c7-services` | `/garage` (request form, your requests), `/garage/requests/:id` (quotes, accept), `/garage/orders/:id` (pay, extra work, confirm, problem), `/my-cars`, `/my-cars/:id`, `/my-parts` |
| C7b1 parts money path | `feature/redesign-c7b-parts` | `/cart`, `/checkout`, `/parts-orders`, `/parts-orders/:id` |
| C7b2 parts shop | `feature/redesign-c7b2-parts-shop` | `/parts`, `/parts/c/:slug`, `/parts/p/:id`, reviews |
| C7c towing | `feature/redesign-c7c-towing` | `/towing` (request, quote, track) |

`/garage/requests/:id` and `/garage/orders/:id` also serve a parts
*request* and its order (PT1, `kind: "part"`), so C7a covers those
(the wrong-part report is the order page's problem form), and
`/my-parts` too (it shares their pieces and links back from them). C7b
is the parts shop. Each PR updates the C7 Status row with its
own figures; the row reads "built" after C7c.

## The launch switch (R2) - how "every route" is read

The brief says every one of these routes stays a 404 / Coming soon on
production. R2 (`services.md` "Launch switch", redesign.md Review focus
1) gates only the **public browse and create pages**; a customer's own
request, order and car pages stay open on purpose, so an order or
payment that exists keeps working if the switch is turned off. C7 keeps
R2 and pins both sides with a test:

- Gated (Coming soon with Notify me when off): `/garage`, `/towing`,
  `/parts`, `/parts/c/:slug`, `/parts/p/:id`, `/cart`.
- Never gated (own pages, behind sign-in): `/garage/requests/:id`,
  `/garage/orders/:id`, `/my-cars`, `/my-cars/:id`, `/my-parts`,
  `/checkout`, `/parts-orders`, `/parts-orders/:id`.
- The API side is already pinned by `routes/__tests__/launch.test.ts`.
- Links *into* a gated page from an own page show only when the switch
  is on (today's `useLaunch()` checks in MyCars and the service record
  stay).

The report to the parent says this reading in one line.

## Global constraints

- No commission %, no deposit to a merchant, no fabricated trust signal.
  "Visited by CRAL on <date>" shows only from `outlet.visited_on`.
- No money, fee or payment rule change. Every amount is the API's
  (`total`, `amount_due`, quote lines). The client adds nothing.
- English only, short. Loading, error, empty and offline states on
  every page (`detailState`, the C6 list pattern).
- First-route JS under 150 KB gz per main route, in Status.
- No AI attribution in commits or PRs.

## Review focus

1. A reload mid-M-Pesa prompt on a garage order shows "waiting", never
   a fresh Pay button (`garagePayView` with `sentAt: null`).
2. A double tap on Pay, Accept, Yes-add-extra or Confirm sends one
   request with one Idempotency-Key (keyed attempts; Pay keeps its key
   across a network failure).
3. An extra-work quote that expired or was withdrawn shows no Yes/No.
4. Launch switch off: gated paths render Coming soon; own paths render
   their page (route-table test).
5. A part order reads as a part order everywhere (dealer, "right part",
   "Wrong part"), never "garage" or "job".

---

## C7a - garage

### Task 1: the route table and the switch test

**Files:** create `apps/customer/src/lib/service-routes.ts`; modify
`routes.tsx`; test `lib/__tests__/service-routes.test.ts`.

- Produces: `SERVICE_PATHS: ReadonlyArray<{ path: string; service:
  "garage" | "parts" | "towing"; gated: boolean }>` and
  `gatedService(path): Service | null`.
- `routes.tsx` wraps an element in `LaunchGate` exactly when
  `gatedService(path)` is not null (helper `serviceRoute(path, el)`).
- [ ] Test: each gated path maps to its service; each own path is
  `gated: false`; every `SERVICE_PATHS` path appears once in `routes`
  (walk the route tree), and a gated one's element is a `LaunchGate`
  with that service, an own one's is not.
- [ ] Test: `LaunchGate` markup with the switch off is the Coming soon
  hold, with it on is the child (render with a stubbed launch config if
  `useLaunch` allows; otherwise test the pure `gateView(ready, on)`).

### Task 2: pure garage status (`lib/garage-status.ts`)

Moved out of the pages, so they can be tested:

- `requestStatusLine(r)` (moved from `YourGarageRequests`).
- `orderNext(o): string` (today's `whatNext` / `whatNextPart`, copy
  unchanged except shortened where long).
- `orderTone(o): StatusTone` - awaiting_payment/paid/in_progress
  pending; ready review; completed verified; problem/cancelled/refunded
  rejected.
- `quoteState(q): string` (today's `QuoteLines` state line).
- `garagePayView(o, { sentAt, now }): PayView | null` - null when
  nothing is due; maps the order's payment for the due quote: pending
  -> sent/waiting (reload: waiting), failed -> failed, cancelled ->
  cancelled, expired -> timed-out, none or another quote's payment ->
  ready.
- `extraAsk(o, q): boolean` - sent, not expired, order in_progress.
- Tests for each, including Review focus 1, 3 and 5.

### Task 3: v2 pieces (`components/garage/`)

- `garage.css` (`.cral-gar*`), reusing `account.css` rows and
  `trip.css` cards.
- `QuoteCard` (props only): outlet, visited date when real, total,
  days, condition/fulfilment chips for a part, itemised lines on the
  v2 `PriceSlip` (API total), validity, Accept button.
- `OrderPay`: the C3 `PayStage` driven by `garagePayView`, a keyed
  attempt on `payGarageOrder(id, phone, key)` (optional key added to
  the client call; same endpoint, same body), phone prefilled from the
  account's verified phone. `PayStage` gains optional `paidTo` /
  `plateKind` only if needed; otherwise the paid state is the order
  card's job (OrderPay renders nothing when nothing is due).
- `TextArea` in the v2 field shell for the problem note and the
  request description.
- `CarFields` on v2 `Select` / `Field`.

### Task 4: pages

- `GarageHome`: v2 head and the request form on top (v2 fields, same
  rules and draft key), the sub-site sections below as C4 kept them.
- `YourGarageRequests`: C6 rows.
- `GarageRequestPage`: `detailState` states, QuoteCards, close
  request, Plate for the order ref.
- `GarageOrderPage`: head with Plate (`G-` ref), StatusBadge +
  `orderNext`, OrderPay, quotes, extra-work ask, confirm, problem
  form, cancel; polling unchanged (4 s while pending).
- `MyCars`, `CarServiceRecord`: C6 frame and states.

### Task 5: docs, measure, ship

- `garage.md` "Garage pages on v2", `customer-portal.md`, `redesign.md`
  C7 row (C7a figures), this plan's review sections.
- Measure `/garage`, `/garage/orders/:id` first-route JS.
- Fable diff review, shipper, delete node_modules.

## C7b - parts / C7c - towing

Planned in this file before each starts (read `parts.md` /
`services.md` towing first), same task shape: pure status module with
tests, v2 pieces, pages, docs, measure, ship.

## Plan review (Fable, 2026-12-07) - applied

1. Late callback: poll 10 s for two minutes after a prompt ends
   (`promptEndedAt`, `garagePollMs`); 409 `already_paid` /
   `payment_in_flight` re-reads the order.
2. `garagePayView` maps success-on-due to "waiting", never returns
   "paid" (`GaragePayView` type); `PayStage` untouched. Cancel and "I've
   changed my mind" hide on the local "sent" too (`live`).
3. Garage keys aren't replayed: after a failed accept, confirm, cancel or
   extra answer the page re-reads; `actionLanded` decides (tested).
4. `payGarageOrder` takes a required key.
5. Route paths stay literal for `tools/check-links.mjs`: `{ path,
   element: gate(path, el) }`.
6. LaunchGate tested through the pure `gateView`; every service-prefixed
   route must be in the table.
7. `/my-parts` moved into C7a.
8. Part words: `PART_ORDER_LABELS`, extra-work titles by kind, Plate
   kind "Order"/"Job" (refs `G-` and `P-`).
9. The "CRAL holds the money" line stays in `OrderPay`, by kind.
10. `PriceSlip` gets `totalCents`; tested with lines that don't sum to it.
11. Coming soon keeps `YourGarageRequests` (same export, quiet, framed).
12. `detailState` on every page; actions disabled offline with a line;
    the next-step line is `role="status"`; empty and offline on My cars,
    service record, My parts.
13. The report lists the ungated paths.

## C7a diff review (Fable, 2026-12-07) - applied

- A pay request in flight blocks Cancel, "I've changed my mind" and the
  other actions, and they block Pay (`payBusy`, `blocked`); Pay stays
  busy until the read shows the live prompt.
- A lost pay answer re-reads the order and says to check the phone;
  409 `idempotency_in_progress` reads like `payment_in_flight`.
- Closing a request re-reads after a failure; a closed request's badge
  is "Closed" whatever its order did; a garage job reads "Booked".
- `superseded` quotes read "Replaced by a newer price".
- "Lowest price" only on the cheapest still-valid quote, and only when
  there are two or more; the slip's title is "Price" (no doubled title).
- Not-ready screens link to My cars and My parts; the service record
  says job or part order by entry; the phone field takes focus only
  after "Change number"; Coming soon's request list isn't double-framed.
- Not done: per-field `aria-invalid` and focus on the request forms (one
  form-level alert, as before). The `routes.tsx` import in a node test
  passed the measure run.

## C7b1 - parts cart, checkout and store orders (2026-12-07)

The parts store split again (about 1,900 lines): C7b1 the money path,
C7b2 the shop browse and product pages with reviews.

- `components/pay/MpesaPay.tsx`: the C7a pay panel made generic
  (`send(phone, key)`, `attemptFor`, `holdLine`); `OrderPay` wraps it.
- `lib/parts-checkout.ts` (tested): `checkoutScreen`, `checkoutPayView`,
  `checkoutPollMs` / `checkoutEndedAt`, `problemText`, `feeWords`,
  `STORE_STATUS`, `storeTone`, `storeNext`, `canCancelStore`,
  `storeActionLanded`.
- `/checkout`: the checkout id goes in the address (`?checkout=`), so a
  reload mid-prompt returns to the same payment. Create and pay each take
  one attempt's key (`createCheckout(input, key)`, `payCheckout(id, phone,
  key)`); the parts routes replay a key, so a lost create is one checkout.
- Store order page: v2 trip frame, the API's lines on `PriceSlip`,
  confirm / problem / cancel re-read after a failed call; cancel asks
  first. `ReviewItems` keeps its v1 look until C7b2.

### C7b1 diff review (Fable) - applied

1. Two steps, so one checkout can't become two payments: the form only
   creates the checkout ("Continue to pay", one keyed attempt) and moves
   to `?checkout=`; every prompt is sent from there.
2. Fixed by 1: no pay panel on the form, so preview reads can't remount it.
3. A closed checkout says what happened to the money (`closedWords`,
   tested): never "nothing was charged" when money came; it keeps reading
   while a prompt is live and for two minutes after.
4. The form's fields lock while the checkout is being created.
5. The checkout screen has offline and not-found states (`PageState`).
6. "Paid" takes focus and is a status.
7. A missing delivery address shows on the address field after Continue,
   not as a cart alert.
8. Store order items link to the product while parts is open.
9. Fixed by 1: one offline line.

## C7b2 - parts shop, product page and reviews (2026-12-07)

- `lib/parts-shop.ts` (tested): `stockLine`, `cardStock`, `fitsWords`,
  `fitmentWords`, `deliveryWords`, `visitedLine`, `ratingWords`,
  `qtyRoom`, `productCardProps`, `shopSearch` (drops values not on the
  lists).
- `/parts`: the `/buy` frame with a search box and category chips; the
  v1 `FilterSheet` and pills stay, as `/hire` kept them. Cards are v2
  `ListingCard`s (`ProductCard` deleted).
- `/parts/p/:id`: `detailState` / `PageState`, `PhotoStrip`, v2 Select
  and Button, report on v2 fields.
- `Reviews.tsx` on v2, `ReviewItems` included (finishes C7b1's note).

### C7b2 diff review (Fable) - applied

1. Part photos are shown whole (`object-fit: contain`) on the product
   page and shop cards, as v1 did, so a label or number isn't cropped.
2. "Spare parts" goes back to the results as they were when the shopper
   came from them; a direct visit links to `/parts`.
5-7. `shopSearch` drops a year without a make or model and a county not
   on the list; the page reads year and county from it, so no tag shows
   for a filter that isn't applied (tested).
9. The report's thanks sits in an always-mounted status and takes focus.
11. No empty rating row when the count is 0.
- Kept: a card without a photo shows the v2 empty frame; category chips
  replace history like the other filters; the star picker has no arrow
  keys (as in v1).

## C7c - towing (2026-12-07)

- `lib/towing-status.ts` (tested): `TOW_STATUS`, `towTone`, `towQuote`
  (a figure or "agreed on the call", only on quoted, accepted and
  completed), `towNext`, `canAcceptTow`, `sortTows` (open first).
- `TowRequestForm` on v2 fields and the garage form shell; `TowingHome`
  takes `/garage`'s plain head; `YourTowRequests` on C6 rows with badges,
  Accept asked first, re-read after any accept; `framed` like the garage
  list, so Coming soon isn't double-framed.
- There is no tracking in the API (lead capture: CRAL calls), so "track"
  is the request's status and next line; nothing invents a position or ETA.

### C7c diff review (Fable) - applied

1. Request dates read from the full timestamp (`towDay`, tested); the
   garage date helper takes a date only.
2. One accept at a time: other rows' Accept locks while one is in flight,
   and a confirm closes only when its accept was sent.
3. Focus moves into the "Accept?" question and back to Accept on "Not now".
4. An invalid send focuses the first field in error; the API's phone error
   shows on the phone field.
5. A failed send unlocks the form at once; the list re-reads behind it.
7. The page comment no longer says hero.
