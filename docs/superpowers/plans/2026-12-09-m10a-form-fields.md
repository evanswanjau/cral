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

## M10a2

**Goal:** the rest of M10a. `components/vehicle/ClassFields.tsx`,
`components/vehicle/VehicleDetailsFields.tsx`,
`components/driver/DriverFields.tsx`, `components/driver/DriverPhoto.tsx`,
`RateField` and `Combobox` on `@cral/ui/v2`, and the v1 leftovers in
`pages/AddVehicle.tsx`, `pages/AddDriver.tsx` and
`components/vehicles/VehicleSheets.tsx` gone. Same props, same values
sent, same validation; onboarding's Vehicles step (v1 until M10c) keeps
importing the same names and keeps working. No API, contract, money or
payout-rule change. No canvas or preview screen shows a form: v2 tokens,
flagged in each file header.

### Files

- New `lib/vehicle-form-view.ts`: the value shape, the payload mappers
  and the "missing" checks from `ClassFields`/`VehicleDetailsFields`,
  moved byte for byte, plus the fields' inline sanitisers named
  (`seatsText`, `tonnesText`, `vehicleYearText`, `registrationText`).
- `lib/driver-view.ts`: `DriverFormValue`, `EMPTY_DRIVER`,
  `driverFormMissing` moved byte for byte; `driverRateText`; the form's
  own `todayIso` copy dropped for the identical `driver-view` one.
- New `lib/rate-view.ts`: `rateSplit(value, mode)` and `rateDigits`.
- New `components/form/RateField.tsx`, `Combobox.tsx` (moved from
  `components/onboarding/`, which now only re-exports them until M10c)
  and `Switch.tsx` (the "This is me" row). `FormRow`'s label gets an id
  so a listbox can be labelled by it. `form.css`: combobox, KES prefix,
  rate box, switch; the required mark unscoped from `.m-form` (the class
  fields also sit in onboarding's v1 grid).
- Rewrite the four field files on v2 `Field`/`DateField`/`Select`;
  `DriverPhoto` on v2 icons and `drivers.css` (`m-dr-ph-*`).
- `AddVehicle`: v2 `Select`/`Field` in `.m-form` inside `m-vh-card`; the
  onboarding `Earnings` aside dropped (RateField shows the same three
  shilling amounts). `AddDriver`: `Switch`, classes for the photo row.
  `VehicleSheets`: `.m-form`, `rateSplit`, "service fee" words.
- Onboarding `steps/Vehicles.tsx`: only its `Earnings` fee goes through
  `rateSplit` (proved equal); nothing else touched.

### Payload safety (done first)

- Moved code checked against `git show HEAD:` for byte identity, then
  re-exported under the old names from the components.
- `lib/__tests__/vehicle-fields.test.ts` pins `classPayload`,
  `truckPayload`, `payloadKgFromTonnes`, `tonnesFromKg`, the missing
  checks, `EMPTY_VEHICLE_DETAILS`, `formatPlate`/`formatSerial`, the
  sanitisers, `EMPTY_DRIVER` and `driverFormMissing` on literal fixtures,
  and that every re-export is the same function object.
- `lib/__tests__/rate-view.test.ts`: `rateSplit` list fee equals
  `Math.round(gross * PCT / 100)` for every shilling 0 to 200,000 and
  `commissionOn`; net mode equals RateField's old sums; literal pins.
  Because they are equal, RateField, onboarding's Earnings and the price
  sheet use `rateSplit` (display only).

### Rules kept

- Seats only for a sedan, SUV or van; a machine's type and serial path;
  truck type and tonnes for a truck; switching plate/serial clears the
  value; a non-machine resets to plate.
- Locked driver identity: name, phone, ID, KRA PIN, licence number and
  expiry disabled; county and rates open; `driverEditBody` unchanged.
- "" first in truck type, machine type and county; vehicle type,
  transmission, fuel and "Number plate" never blank (v1 had no blank).
- Copy unchanged except: "CRAL's service fee is added on top for the
  price hirers see." (RateField net helper, was "commission"); the price
  sheet's "CRAL's service fee" row and "less KES X service fee" (were
  "commission"); the photo hint "Optional. Face and shoulders."; the
  logbook form hides the gearbox for a machine (PR H6, value still sent).

### Review focus

1. The moved rules are identical and every caller sends the same keys.
2. `rateSplit` equality and that only shillings render.
3. Combobox keyboard, blur and Escape, and its ARIA.
4. Onboarding's Vehicles step still renders the class fields, Combobox
   and RateField through the old paths.

### M10a2 plan review - applied

Covered by the M10 Fable plan review (`m10-plan-review.md`), no separate
review:

- Header decision ("commission" reworded to "CRAL's service fee is added
  on top", recorded) and item 9 (`VehicleSheets.tsx:195/209`): applied.
- 10 (mappers moved first, unchanged, re-exported, snapshot tested):
  applied for `classPayload`, `truckPayload`, `payloadKgFromTonnes`,
  `driverFormMissing`, `formatPlate`/`formatSerial`. `DriverAvatar`,
  `PhotoTile`, `useFilePreview` stay in `DriverPhoto.tsx`: they hold
  state and fetch, so they are not pure.
- 11 ("" first, disabled when locked): applied; the never-blank selects
  recorded above; locked driver fields tested.
- 12 (sanitisers identical incl. date `min` `todayIso`): applied, tested.
- 13 (Combobox a11y: `aria-activedescendant`, option ids, label link,
  close on blur/Escape, 44 px rows): applied. Server-rendered tests cover
  the closed state and the label link; the open list is browser-only.
- 14 (`rateSplit` equality over a range; route the three fee displays
  only if equal): equal for 0 to 200,000, so all three routed.

### M10a2 diff review (Fable) - applied

No musts. Applied:

- 1, 2: Escape while the Combobox list is open is caught on `window` in
  the capture phase (before useDialog's document listener) when the
  target is the input: it stops there and closes the list only. The
  listener goes on close and unmount; the header comment rewritten.
- 3: the active option scrolls into view (`block: "nearest"`).
- 4: nothing is highlighted until an arrow key moves (`active` -1, reset
  on typing and focus); Enter with nothing highlighted keeps the text.
- 5: Add a vehicle has one line under the rate field, "See the merchant
  terms for how CRAL's service fee works.", linked to `customerLegalUrl()`
  (the link sign-up uses; merchant terms live there until the owner
  supplies their own). No fee rule on screen.
- 6: "CRAL's service fee" in RateField and onboarding's Earnings row.
- 7, 8: `Switch` is a plain checkbox (drawn as one, so no
  `role="switch"`), named by its title (`aria-labelledby`), described by
  its line; no pointer cursor when disabled.
- 9: the CSS required mark skips a label that already has FormRow's.
- 11: recorded in `merchant-portal.md`: the gearbox is hidden for a
  machine and still sent unchanged.
- 12: a click on the input reopens the list.
- 13: "no match" is a `role="status"` line outside the list, always
  mounted; without a row, a `label` prop names the input and listbox
  (onboarding passes "Make" and "Model").
- 14: RateField's live `dl` stays mounted, empty until there's an amount.
- 15: the driver rates' hint describes the fieldset; only an error flags
  and points each rate box.
- 17: `.m-dr-ph__problem` margin 0.
- 18: Add a vehicle's width is `.m-vh--add` in `vehicles.css`.
- 20: the licence expiry `min` test runs on a fixed clock.
- Skipped, as the coordinator decided: 10, 16, 19 (onboarding visuals
  and literals, M10c).
