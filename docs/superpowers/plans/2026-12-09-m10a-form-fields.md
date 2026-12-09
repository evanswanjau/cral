# M10a - Merchant shared form fields on v2: implementation plan

> Built natively by the build session (Opus). The shipper runs the gate.
> From the M10 plan draft (M10a section) and its Fable plan review
> (header decisions and items 9-14, 20), on top of merged M9b (#173).
> **Split for size:** the full M10a rewrites about 1,600 lines of v1
> fields, a diff well over 1,500 lines. This PR is **M10a1** (sale,
> premises and product fields plus the shared `components/form/`).
> **M10a2** takes the vehicle field sets (`ClassFields`,
> `VehicleDetailsFields`), `DriverFields`, `DriverPhoto`, `RateField`,
> `Combobox` and the AddVehicle / AddDriver / VehicleSheets leftovers.

**Goal (M10a1):** `components/sale/SaleFields.tsx`,
`components/outlet/OutletFields.tsx` and `components/parts/ProductFields.tsx`
on `@cral/ui/v2` (`Field`, `Select`, `Chip`, `Button`), so Add a car for
sale, the sale edit sheet, Add premises, the premises edit sheet, Add a
product and the product edit sheet are v2 all through. Same props, same
values sent, same validation. No API, contract, money or payout-rule
change. No canvas or preview screen shows a form: v2 tokens, flagged in
each file header.

## Files

- New `components/form/FormRow.tsx` (`FormRow`, `TextArea`, `rowAria`):
  the `cr-field` shell for controls v2 lacks (a text area, a group of
  toggles). Label linked by `for`/`aria-labelledby`, message with its own
  id, `aria-invalid`/`aria-describedby` on the control, a required mark
  that is `aria-hidden` while the control carries `aria-required`.
- New `components/form/form.css` (`m-form-*`): the two-column grid (the
  v1 `O.formFields` track), full-width rows, the required mark for v2
  `Field`/`Select` (CSS `:has([aria-required="true"])`, alt text empty),
  disabled look, text area, wrapping chip group, 44 px checkbox row,
  fitment set.
- Rewrite `SaleFields`, `OutletFields`, `ProductFields`. Not planned
  here: Textarea/Switch/RadioCard as separate files (M10a2 builds the
  Switch and RadioCard it needs; the text area lives in `FormRow.tsx`).

## Payload safety (done first, before any markup)

- `SaleFormValue`, `EMPTY_SALE`, `fromListing`, `saleFormErrors`,
  `toInput` moved byte for byte to `lib/sale-view.ts`; the fee helper
  line became `saleFeeLine` there (same words, same `fmtKes`).
- `OutletFormValue`, `EMPTY_OUTLET`, `outletFormMissing` moved to
  `lib/premises-view.ts`.
- Product rules were already in `lib/product-view.ts` (M7a); the inline
  fitment-year sanitiser became `yearText` (`digits(s).slice(0, 4)`).
- The components re-export the old names, so `AddSaleListing`,
  `SaleSheets`, `AddPremises` and `PremisesSheets` import unchanged.
- `lib/__tests__/form-fields.test.ts` pins `toInput`, `fromListing`,
  `saleFormErrors`, `saleFeeLine`, `outletFormMissing` and the locked
  `outletEditBody` on fixtures with literal expected values, the key set
  `toInput` sends, and that the component exports are the same function
  objects as the lib ones.

## Rules kept

- Sanitisers identical: stock and threshold digits only, fitment years
  four digits, registration trimmed and upper-cased in `toInput`,
  `maxLength` 120/60/60/60/4000 as before. (No date field in M10a1; the
  `todayIso` minimums are in the M10a2 fields.)
- Locked selects: a live or paused listing disables every field and
  select CRAL checked against the logbook (price, offers, viewing area
  and description stay open); a locked premises disables name, county
  and address (hours, phone and services stay open). The sheets still
  send `saleEditBody` / `outletEditBody`.
- Every v2 `Select` options list starts with `""` and v1's placeholder
  words, except the two whose value is never blank: "Open to offers?"
  (a boolean, default yes) and "What these premises are" (garage or
  parts, default garage). v1 had no blank there either.
- The take-home preview: same API call, same 350 ms debounce, no call
  while the price has an error, now the price field's hint.
- Copy unchanged. New words only where v1 had none visible: the fitment
  row's labels (v1's `aria-label`s Make, Model, First year, Last year,
  Engine are now visible labels), a hidden "Car N" legend, and "Remove
  car N" as the remove button's name.

## Tests

`lib/__tests__/form-fields.test.ts`: the mapper pins above; markup of
each field set (createElement + renderToStaticMarkup, tags stripped):
every label's `for` points at a control, "" first in every select but
the two above, `aria-required` on required controls, errors carry
`aria-invalid` and `aria-describedby` to a `role="alert"` message, locked
fields and selects disabled on live sale and locked premises sheets, the
services group labelled and described, a parts shop has no services,
new-parts-only sub-categories, fits-any-car hides the rows. Bans: "%",
"deposit", "commission", U+2013/2014/2026.

## Docs

`merchant-portal.md` "Form fields on v2 (Phase 7 M10a)"; the "v1 look
until the Onboarding PR" lines for M5a, M6a and M7a updated (M3a and M4
wait for M10a2). `redesign.md` Status: M10a1 built, M10a2 and M10b+ not
started.

## Review focus

1. Every form sends the same payload: the moved mappers are identical
   and the sheets still call `saleEditBody` / `outletEditBody` /
   `productEditBody`.
2. Locked fields on the live sale sheet and the locked premises sheet.
3. Labels, errors and required state reach a screen reader.
4. The take-home helper shows shillings only.

## Plan review (Fable) - applied

- Header decision (M10a also moves `parts/ProductFields`): applied in
  M10a1.
- 9 (must, RateField and `VehicleSheets.tsx:195/209` reword to "CRAL's
  service fee is added on top"): moved to **M10a2** with `RateField`;
  not in this diff.
- 10 (must, mappers moved first, unchanged, re-exported, snapshot
  tested): applied for the sale and premises mappers. `classPayload`,
  `truckPayload`, `payloadKgFromTonnes`, `driverFormMissing`,
  `formatPlate`/`formatSerial`, `DriverAvatar`/`PhotoTile`/`useFilePreview`
  move in M10a2 with their files.
- 11 (should, "" first, disabled when locked, tested on live sale and
  outlet sheets): applied; the two never-blank selects recorded above.
- 12 (should, sanitisers identical, tested): applied for these three
  forms (digits, four-digit years, upper-case plate); the date minimums
  are M10a2's.
- 13 (should, Combobox a11y; FormRow required mark + `aria-required`):
  FormRow part applied and tested; Combobox is M10a2.
- 14 (nit, `rateSplit` equality over a range; route the three fee
  computations only if equal): M10a2, with `RateField`.
- 20 (should, M10c delete grep covers O, P, S and the M10a re-exports):
  noted for M10c; the re-exports added here are in
  `SaleFields.tsx` and `OutletFields.tsx`.

## Diff review (Fable) - applied

No musts. All six applied:

- 1: a required group's label adds a visually hidden " (required)"
  (`aria-required` isn't allowed on `role="group"`); the `FormRow`
  header comment says so.
- 2: `.m-form__area` is 16 px (iOS zooms into smaller text).
- 3: once a category is picked, the category error sits on Sub-category,
  not Category.
- 4: a car row's error flags only the controls it names (make and model
  when no model is picked, else the two years) with `aria-invalid` and
  `aria-describedby` to the row's message; `form.css` draws their border.
- 5: the car row's Remove is `variant="danger"`.
- 6: `merchant-portal.md` M10a section: chips are 40 px with a 46 px hit
  area; the `aria-required` claim names inputs, selects and text areas,
  and the group's hidden "(required)".
