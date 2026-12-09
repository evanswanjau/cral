# M10c - Merchant onboarding later steps on v2: implementation plan

> Built natively by the build session (Opus). The shipper runs the gate.
> From the M10 plan draft (M10c section) and its Fable plan review
> (header decisions and items 1, 2, 20), on top of merged M10a1 (#174),
> M10a2 (#175), M10b1 (#176) and M10b2 (#177).
> **Split for size:** the full M10c (vehicle step, Documents, Review,
> Done, the verify-email card, the rules, CSS, tests, docs, and deleting
> the 1,300 lines of v1 onboarding styles and primitives) comes to well
> over 1,500 lines. This PR is **M10c1**: the vehicle step. **M10c2** is
> Documents, Review, Done and the deletes (planned below, not built).

## M10c1 - the vehicle step (built)

**Goal:** onboarding step 3 for vehicles, trucks and machines (the fleet
list, the vehicle form and its photos) on v2 inside the M10b frame.
Same calls, same draft keys, same commit points. No API, contract,
money or payout-rule change. Not from a canvas or preview screen: v2
tokens, flagged in each file header.

### Files

- `components/onboarding/steps/Vehicles.tsx` rewritten: fleet list
  (`m-ob-fleet`), a `RemoveSheet` (v2 `Sheet`), and `VehicleForm` on the
  shared v2 `VehicleDetailsFields` in a `.m-form` grid, plus County,
  Pickup address, driver/operator and the v2 `RateField`. Props add
  `online`.
- `components/onboarding/PhotoUpload.tsx` rewritten on v2 (`m-ob-photo`),
  props add `online` and `describedBy`.
- `components/onboarding/vehicle-form-words.ts`: captions without U+00B7.
- `components/vehicle/VehicleDetailsFields.tsx`: optional
  `placeholders` (default unchanged: Toyota / Land Cruiser Prado).
- `lib/onboarding-view.ts`: `MIN_PHOTOS`, `detailsOf`, `detailsPatch`,
  `vehicleFormMissing`, `vehicleKindWords`, `fleetLine`, `fleetRate`,
  `photoCountWords`, `photoSlots`, `photoUploadError`.
- `components/onboarding/onboarding.css`: vehicle-step classes.
- `pages/Onboarding.tsx`: passes `online` to `Vehicles`.
- Deleted: the M10a re-exports `components/onboarding/{Combobox,RateField}.tsx`;
  `rate.test.ts`, `rate-view.test.ts` and `vehicle-fields.test.ts` import
  `components/form/` instead. Comments in `components/form/` updated.
- Test: `lib/__tests__/onboarding-vehicles.test.ts`.

### Rules kept

- Calls (all on `ASSIST_ALLOWED_ROUTES`): `POST
  /merchant/onboarding/vehicles` once `vehicleFormMissing` is false (lazy
  create, so photos can attach), a debounced `PATCH .../vehicles/:id`
  (800 ms) and one on Save, `DELETE .../vehicles/:id` on Cancel of a new
  vehicle and on Remove, photo `POST`/`DELETE
  /merchant/onboarding/documents`, previews by `GET .../documents/:id`.
- Draft keys: `detailsPatch` writes exactly the 13 keys v1's form patched
  (tested); type change to non-machinery resets `registrationKind` to
  `plate` (inside `VehicleDetailsFields`, as v1). Every keystroke is
  mirrored to `vehicleDraft` (resume after reload).
- Gate: `vehicleFormMissing` equals `!requiredFilled` of v1 (a copy in
  the test, 185 fixtures); Save also needs 3 photos.
- Photos: 3 to 8 (`MIN_VEHICLE_PHOTOS`, `MAX_PHOTOS`, 422
  `too_many_photos` words shown as the server gives them); 2 MB, JPG,
  PNG or WEBP; uploads kept when a later one fails; blob URL revoked on
  remove; kept when the step is revisited.

### States

- Fleet: Continue off with no vehicle, with "Add at least one vehicle to
  go on." linked by `aria-describedby`.
- Remove: a Sheet asks first, waits for the delete, shows the server's
  error inline; off offline.
- Form: "Check the highlighted fields." or the Save error in one alert;
  Save loading (no U+2026); Save, photo slots and Remove off offline
  with a reason; Back, Cancel, Log out and Exit never off.
- Photo slots off until the vehicle exists, with a line saying so.

### Copy

Dropped: the "What you earn" aside (as Add a vehicle, M10a2) and its
"Only on completed bookings - never while a vehicle sits idle" and
"Nothing is charged while the vehicle sits idle" (banned: "nothing is
charged", "sits idle"); U+00B7 in the fleet row and captions, U+2026 in
"Saving", U+2212 in the fee. Kept: "/day" for trucks and machines (owner
item). Never a percentage, never the deposit, "-" only; "CRAL's service
fee" in the merchant-terms link line only.

### Tests

`lib/__tests__/onboarding-vehicles.test.ts`: `vehicleFormMissing` parity
with v1; `detailsOf`/`detailsPatch` round-trip and keys; fleet row words
(commas, no gearbox for a machine), `fleetRate`; `photoSlots`,
`photoCountWords`; `photoUploadError`; `formWords` ASCII. Markup: fleet
list (named Edit and Remove, Continue on), empty fleet (Continue off and
linked hint), new car (the `.m-form` grid, every field label, photo
slots off, Save on, no "What you earn"), truck and machine variants,
offline (Save off with reason, Cancel on). Bans: "%", deposit,
commission, U+2013/2014/2026/00B7/2212, nothing is charged, sits idle,
working days, verified badge, same day; no v1 font names inline.

### Review focus

1. Same calls and keys; the lazy create and the Cancel delete.
2. The form gate parity.
3. Remove now waits for the server (behaviour change, recorded).
4. The v2 grid at 375 px (one column) and desktop.

## M10c2 - Documents, Review, Done, deletes (next PR, not built)

**Files:** `steps/{Documents, Review, Done}.tsx`,
`onboarding/VerifyEmailCard.tsx` on v2 (keep v1 `CodeInput`, as M10b2),
`onboarding-view.ts` additions, `onboarding.css`, page edits (pass
`online`, `assist`; drop the inline `style` on the submit error). Then
delete `onboarding/styles.ts` and `onboarding/primitives.tsx`.

**Pure rules:**
- `submitBlockers(draft)`, in `assertCompleteForSubmission`'s order
  (`merchant/service.ts:1140`), test against it: email
  (`emailVerified`); then `detailsBlockers(draft, false)` (first name,
  surname, ID, KRA; phone, phone verified; company fields; payout); at
  least one vehicle unless `driversOnly`/`garageOnly`/`sellsOnly`; per
  vehicle county, truck type and payload, machine type, 3 photos, the
  three `VEHICLE_DOC_KINDS`, insurance expiry (present, not past); owner
  docs (`national_id`, `kra_pin`, plus the three company kinds for a
  company); **terms last** ("Terms must be accepted."). Review shows the
  first one when Submit is pressed.
- `docGroups(draft)`: company, yours, then per vehicle (Review order).
- `expiryError(iso)`: client side of 422 `expiry_in_past`.
- `doneNext(draft, offers)`: "what happens next" by offering, backed
  claims only. Vehicles: "Approved and live: we let you know" (the
  `"{reg} is live"` notification, `admin-vehicles/service.ts:914`).
  Drivers, garage (premises), sellers (Cars for sale), fleet: each line
  verified in `apps/api` before it is written; no review time, no badge.

**Drops:** Review's "Usually within two working days" and "Nothing to
pay to list - our fee applies only to completed bookings" (item 2); Done's
"We pick this up within two working days", "Document review - free" and
its vehicle-only body for other offerings, "add the verified badge once
you're approved", the decorative check glyph. Ban "nothing to pay",
"working days", "free to list", "no cut", "same-day", "verified badge".

**Kept:** submit syncs the draft before `submitDraft`; the landings
(drivers-only `/drivers/new`, sells-only `/sales/new`, garage or parts
`/premises/new` with `?kind=parts`); the cache set before navigate;
under assist no terms toggle, no Submit and no verify card ("The owner
finishes this part"; `/auth/otp/*` is not on the assist allowlist);
verify email by `/auth/otp/request` and `/auth/otp/verify`, purpose
`signup`; `email_not_verified` flips back to the card; "Submitting" with
no U+2026; Submit off while it runs and offline.

**Delete grep (item 20):** after M10c2 no file imports
`components/onboarding/{styles,primitives}`; delete both. Still left,
named: `portal/styles.ts` (`P`: AppHeader, Modal, Toast, AppLayout; M11
shell sweep) and `auth/styles.ts` (`S`: AuthShell, auth primitives,
SignIn, CreateAccount, ForgotPassword, ResetPassword; M10d). The M10a
re-exports under `components/onboarding/` were deleted in M10c1.

**Tests:** `submitBlockers` order (each rule broken alone, then pairs:
the first in API order wins; terms last); `doneNext` per offering and
mixes; Review under assist has no Submit, no terms toggle, no verify
card; bans as above.

## Plan review (Fable) - applied

Covered by the M10 Fable plan review (`m10-plan-review.md`; no separate
review for M10c):

- Header decisions: "commission" and "%" banned in markup tests (applied
  in M10c1); "CRAL's service fee" in shillings only (the terms link
  line); M10d in scope later; M11 shell sweep deferred.
- 1 (must, `submitBlockers` mirrors `assertCompleteForSubmission` in
  full, terms last, tested): **M10c2**, specified above (order checked
  against `merchant/service.ts:1140-1243`). M10c1's own gate,
  `vehicleFormMissing`, is fixture-tested against v1.
- 2 (must, drop Review's "Usually within two working days" and "Nothing
  to pay to list..."; ban "nothing to pay"): **M10c2** (Review). M10c1
  bans "working days" and drops the vehicle step's own fee lines
  ("nothing is charged", "sits idle"). The same review-time claim in API
  event bodies is an owner item in `redesign.md`.
- 20 (should, the delete grep covers the O, P and S style files and the
  M10a re-exports): the M10a re-exports are deleted in M10c1 (importers
  re-pointed first); the O, P and S importers are named above; O and the
  onboarding primitives go in M10c2.

## Diff review (Fable) - applied

No musts. All fourteen applied:

- 1: a 404 on Remove means already gone: the row comes off
  (`deleteOutcome`, tested).
- 2: the API's message only for an explained 4xx `ApiClientError`, else
  the friendly fallback (`errorWords`, tested), on Remove and Save.
- 3, 4: the lazy create keeps its promise in a ref; Save awaits it
  (`ensureVehicleId`, tested: no second `POST`) and sets the server id
  before the `PATCH`.
- 5: the Remove sheet says "Its photos and papers are removed too."
  (`documents.vehicle_id` is `ON DELETE CASCADE`).
- 6: after Remove, focus moves to the add button.
- 7: a photo's Remove is off offline (and while a delete runs).
- 8: a photo tile goes only once its delete succeeds (or 404); otherwise
  it stays with an error (`deleteOutcome`, tested).
- 9: no drag-over outline while the slots are off.
- 10: Edit and Remove names include the registration.
- 11: typing clears a Save error.
- 12: field errors are quiet (`quietErrors` on `VehicleDetailsFields`,
  `quietError` on the class fields, `RateField`, County and Pickup
  address); the summary is the one alert. Defaults unchanged elsewhere.
- 13: `merchant-portal.md` names `components/form/RateField.tsx`.
- 14: no middle dot in this plan.
