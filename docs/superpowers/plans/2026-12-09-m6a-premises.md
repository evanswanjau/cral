# M6a - Merchant Premises on v2: implementation plan

> Built natively by the build session (Opus), plan reviewed by Fable.
> The shipper runs the gate. M6 is split in two PRs, as M3 and M5 were:
> M6a Premises (this plan), M6b Garage quotes and jobs (next).

**Goal:** the Premises list (`/premises`), page and sheets
(`/premises/:id`) and the add frame (`/premises/new`) move to
`@cral/ui/v2`. Same calls, payloads and invalidations. Every on-screen
claim is backed by `modules/outlets/service.ts` or the
`outlet_review.checklist` seed (migration `20261120090000_outlets`).

**Spec:** `docs/plans/redesign.md` (Merchant), `docs/decisions/garage.md`
(GS1), `parts.md` (parts shops), v2 tokens. No canvas or preview screen:
built from v2, flagged in the file headers.

## Global constraints

- No API, contract or money change. Never a "%", never a hirer's
  deposit, never "commission". Merchant copy uses "-" only, no
  U+2013/2014/2026. `usePageTitle`. R6 tab order untouched.
- A visit is a record, never a badge: no tick, no "verified".
- Stays v1 until later PRs: `components/outlet/OutletFields.tsx` (form
  primitives, until Onboarding, as `SaleFields` did) and
  `components/parts/DeliveryFees.tsx` (mounted unchanged on a parts
  shop's page; the Parts PR moves it).

## Files

- `lib/premises-view.ts` (pure, tested), `lib/__tests__/premises-view.test.ts`.
- `lib/outlets-api.ts`: `useOutletPages()` (`useInfiniteQuery`, key
  `["outlets", "pages"]`, cursor from `next_cursor`/`has_more`, 50 a
  page). `useOutletList` (limit 100) stays for `use-offering`, Today and
  Add a product; the `["outlets"]` prefix invalidation covers both.
- `components/premises/{PremisesRows.tsx, PremisesParts.tsx (mast,
  facts, services, reviewer note), OutletPhotos.tsx (thumbnails, add,
  remove sheet), PremisesSheets.tsx (edit, remove)}`; styles in the
  shared `components/vehicles/vehicles.css` (`m-vh-*`, plus
  `m-pr-services`).
- `pages/PremisesList.tsx`, `pages/PremisesDetail.tsx`, `pages/AddPremises.tsx` (frame).

## View rules (`premises-view.ts`)

- `outletStatus(o)`: the Vehicles words and tones, except pending:
  "Waiting for a visit" only while no visit is on record, else "With
  CRAL" (a send-back with no detail change keeps the visit).
- `servicesWords(o)`: "Spare parts" for a parts shop, else the labels;
  "No services ticked" when empty.
- `visitWords(o)`: "Visited by CRAL on {date}" only when `visited &&
  visited_on`; else "Not visited yet".
- `premisesActions(o)`: send on draft/action/rejected ("Send for a
  visit", then "Send again"); pause on live, resume on paused; remove
  unless live/paused (409 `outlet_live`); edit always ("Edit hours and
  services", or "Edit hours and phone" for a parts shop, once locked).
- `premisesSendBlockers(o)`: a garage with no service
  (`service_types_required`), fewer than 2 photos (`photos_required`), in
  words, before the tap.
- `canRemovePhoto(status, count)`: false when pending, review, live or
  paused and count <= 2. Fixes a bug: v1 showed the button there and the
  API answered 422. When hidden, the line "Keep at least 2 photos. Add
  the new one first, then remove the old one." (the API's advice).
- `outletEditBody(form, status)`: the whole form while
  draft/action/rejected (as v1), else exactly phone, hours, services.
- `lockWords(status)`: "CRAL has these premises" (pending, review) or
  "CRAL approved these premises" (live, paused): name, address, county
  stay as sent; message support (the 409's advice).
- `pauseWords(kind)`: garage "No new requests, and you can't quote until
  you take requests again"; parts shop adds that its products are off
  the shop (catalogue shows only products of live outlets; product
  submit 422 `outlet_not_live`).
- `sentWords(o)`: the API's notify words while no visit is on record.
- `premisesLede(kinds)`: by the kinds held; neutral when none.
- `pageCounts(pages)`: the first page's counts (the whole set).

## States

List: skeleton + SlowBar, ErrorState with retry, OfflineState with no
data, offline line over cached data, EmptyState (first premises),
"Show more", sent-back alert with an Open link when only one. Page:
skeleton, not found (404 `outlet_not_found` words), error, offline.
Thumbnails: their own loading and "Couldn't load" tile; blob URLs
revoked on unmount. Sheets mount only when open, `data-autofocus` on
Back in the remove sheets; errors inline in the sheet.

After a failed send, pause, resume, photo add, photo remove or premises
remove, the page re-reads the premises (`["outlets"]`, `["outlet", id]`):
a lost response may have landed.

## Add frame

Keeps `?kind=parts` preselect (Onboarding and Add a product link to it);
`createOutlet` sends `service_types: []` for a parts shop; on save it
opens `/premises/:id`.

## Copy, and what backs it

- Kept: CRAL visits each address before it takes requests (checklist
  `visit_done`, block, garages and parts shops); photos are checked
  against the visit (`photos_real`); changing name, address or county
  means a new visit (`updateOutlet` clears the visit), shown only when
  `visited`; remove deletes the photos (cascade + storage delete); a parts
  shop gets parts requests from its county once approved
  (`pickOutlets("part", county)`, "can come here": up to five merchants).
- Dropped: "We arrange the visit with you after you send the premises"
  and "We'll be in touch to arrange the visit" (no scheduling exists);
  "so customers know the garage is real" (a trust claim); the "N
  APPROVED" footer word (it counts `live` only): now "N live".

## Money risks

None on premises. A parts shop's Delivery card (shilling fees) mounts
unchanged.

## Tests

Every rule above; `outletEditBody` exact keys; `["outlets"]` prefix
invalidation marks `["outlets", "pages"]`; counts from page one; markup
of rows, mast, services, facts, note and photos via createElement +
MemoryRouter + renderToStaticMarkup, tags stripped first: no "%",
"deposit", "commission", "verified", U+2013/2014/2026; no visit line
without `visited_on`; photo remove hidden at pending with 2 photos.

## Review focus

1. Photo remove never offered where the API refuses; asks first.
2. Locked edit sends only phone, hours, services.
3. No visit claim without `visited_on`; no tick.
4. A parts shop reads as a parts shop (no services card, parts pause
   words, Delivery card intact).
5. `useOutletList` callers (nav, Today, Add a product) unchanged.
6. Add frame keeps `?kind=parts` and lands on the new premises.

## Plan review (Fable) - applied

- 17: pending reads "Waiting for a visit" only with no visit on record,
  else "With CRAL"; the send toast likewise (`sentWords`).
- 18: pause words by kind; a parts shop's say its products leave the
  shop and it can't quote.
- 19: re-read after a failed send, pause, resume, photo add or remove,
  and premises remove.
- 20: hidden photo remove says "Add the new one first, then remove the
  old one".
- 21: add frame keeps `?kind=parts`, no services for a parts shop, lands
  on `/premises/:id` (in the plan and review focus).
- 22: list lede by kinds held, neutral when empty; empty state names
  "garage or parts shop".
- 23: `outletEditBody` keys pinned in a test; locked body exactly phone,
  hours, services.
- 24: tests ban "commission" too; photo remove asks first in a sheet.
- 25: test that `["outlets"]` invalidation reaches `["outlets", "pages"]`;
  counts read from page one (`pageCounts`).

## Diff review (Fable) - applied

- Sheets (edit, remove premises, remove photo) can't close while their
  call is pending, so the toast, the error or the way back lands.
- A 404 wins over kept data: "Premises not found" after a lost-response
  delete.
- Add frame invalidates `["outlets"]` after create (nav, Today refresh).
- Offline: send, pause and resume, add photo and every sheet confirm are
  disabled.
- Failed edit re-reads the premises, as the other moves do.
- List lede stays neutral while more pages remain.
- "Open {name}" shows only when that premises is on a loaded page
  (recorded in `merchant-portal.md`).
- Photo line: "then remove the old one".
- Reviewer note is a labelled section, not `role="alert"`.
- `premises-view.ts` reads `DETAIL_EDITABLE` from `outlets-api.ts`.
- List counts read straight from page one (`pageCounts`), no ref.
- `DeliveryFees` "Saving" without U+2026.
