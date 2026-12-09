# M9a - Merchant Settings frame, Business and Payouts on v2: implementation plan

> Built natively by the build session (Opus). The shipper runs the gate.
> From the M9 plan draft (M9a half) and its Fable plan review (all M9a
> items applied below). M9b (Security, Notifications tab and feed) is the
> next PR.

**Goal:** `pages/Settings.tsx` (frame), `pages/settings/BusinessTab.tsx`,
`pages/settings/PayoutsTab.tsx` on `@cral/ui/v2` (Tabs, Field, Select,
Chip, Button, StatusBadge, Sheet, states). The Security and Notifications
tabs mount unchanged (v1) until M9b. No API, contract, money or payout
rule change. No canvas or preview screen: v2 tokens, flagged in each file
header.

**Spec:** `docs/decisions/merchant-portal.md` (Settings, M8),
`identity-auth.md` (payout phone verification, account status),
`payments.md`, `bookings-payouts.md`;
`apps/api/src/modules/merchant/service.ts` (`getProfile`, `patchProfile`,
`requestProfileChange`, `reviewProfileChange`, `updatePayoutSettings`),
`modules/payouts/schedule.ts` (`payoutDueOn`,
`merchantPayoutDestination`, `cutDuePayoutRuns`),
`modules/auth/service.ts` (`startPhoneVerification`,
`account_suspended`, the deletion sweep), `lib/user-phone.ts`.

## Constraints

- Same calls and payloads as v1: `PATCH /merchant/profile`,
  `POST|DELETE /merchant/profile/change-request`,
  `POST /merchant/onboarding/documents`, `PUT /merchant/payout-settings`
  (v1's `toPayload` body), `GET /merchant/payouts/statements`, the
  statement CSV. Same invalidations.
- **One recorded change, phone verification:** offered whenever the saved
  phone is unverified and unedited, not gated on `profile_locked` (v1
  `BusinessTab.tsx:294 && !locked`); it calls
  `POST /auth/phone/verification/start` alone (no PATCH of
  `/merchant/onboarding` with the phone first). Recorded in
  `identity-auth.md` and `merchant-portal.md`; the PR summary names it.
- Never a "%", "commission" terms or a hirer's deposit; merchant copy "-"
  only, no U+2013/2014/2026, no tick glyphs. `usePageTitle`. Tab keys,
  order and `?tab=` URLs unchanged.
- `SaveBar.tsx` and the `set*` styles in `components/portal/styles.ts`
  stay: the v1 Security and Notifications tabs use them. Nothing deleted.
- Form primitives: v2 `Field` / `Select` (blank option first). Settings
  stops importing `components/onboarding/primitives`. `CodeInput` (v1
  `@cral/ui`, shared with sign-in) stays for the phone code, flagged.

## Files

- `lib/settings-view.ts` + `lib/__tests__/settings-view.test.ts`.
- `lib/settings-api.ts`: `startPhoneCheck()`, `confirmPhoneCheck()`;
  stale `merchant_rating` comment fixed.
- `components/settings/{SettingsHead, ProfileFields, AccountDocs,
  PhoneVerify, PayoutMethod (+ Picker), Statements, SaveBarV2}.tsx`,
  `settings.css` (`m-set-`), on `components/vehicles/vehicles.css`.
- Pages: the frame owns the profile query and its states; Business and
  Payouts take `profile` as a prop.

## View rules (`settings-view.ts`)

- `settingsTab`, `tabLabel` ("My profile" for an individual).
- `accountWords`: "Approved by CRAL" only from `approved_at`, "In review"
  when submitted, else "Not sent for review"; "Signed up {Nairobi day}"
  from `member_since` (`merchants.created_at`).
- `statusBanner`: suspended = the API's sentence only; closing = "Your
  sign-in, email and phone number are removed on {day} unless you keep
  the account. No new payout runs are scheduled while it is closing." (sweep keeps the
  merchant; `cutDuePayoutRuns` active only), link to Security.
- `profileDraft`, `profilePatch` (11 keys, pinned), `profileMode`
  (open / locked / requesting / pending), `canEditProfile`,
  `changeFieldsWords`, `profileSaveWords`.
- `canVerifyPhone(p, dirty)`: phone, unverified, no unsaved edit.
  `codeSentWords(masked)`: only the start call's `masked_destination`.
- `docState` (no file = "missing"), `docLine` (Ops's reason, cleaned),
  `docAction` (rejected / expiring always "Upload a new one"),
  `docsFoot`.
- `payoutDraft`, `payoutBody` (= v1 `toPayload`), `payoutDirty`.
- `bankGaps` (bank or account number missing, 422
  `bank_details_missing`), `mpesaGap` (no or unverified phone, 422
  `payout_phone_unverified`): hints, never save blocks; read from the
  draft, which is the saved profile when nothing is unsaved.
- `scheduleWords`: "Money ready for you is added to a payout run on
  Mondays / on the 1st of each month" (`payoutDueOn`); no "paid" verb.
- `methodReason`: companies get the API's "Registered companies are paid
  by bank transfer only."; `bankNameRule`, `bankOptions` (blank first,
  saved bank kept).

## States

Profile skeleton + SlowBar, ErrorState with retry, OfflineState with no
data, offline line over cached data. Save, request, withdraw, upload,
view, verify and download off offline. Statements: own skeleton, error
with retry, EmptyState "No statements yet". Withdraw asks first in a
Sheet (`data-autofocus` on "Keep it", stays open while running). Failed
saves re-read `["merchant-profile"]`. API error words only for explained
4xx (`apiWords`).

## Dropped as unbacked

"within two working days" (x2); "Hirers never see it"; "Receipts and
payout statements go to this address"; "Same day, to a Safaricom line";
"1 - 2 working days"; the Fees card; "WHEN YOU GET PAID / On completion,
every time" and the long-bookings paragraph; "NET OF COMMISSION" (now
"CSV"); "Back to dashboard"; "✓" glyphs; v1's "has been a merchant
since"; "listings can't be hired" (suspended); "Everything is removed"
(closing).

## Tests

Every rule; `payoutBody` keys and bank-monthly; `profilePatch` keys;
markup of head, banners, fields, docs, payout card, statements and save
bar via createElement + MemoryRouter + renderToStaticMarkup, tags
stripped and entities decoded: no "%", "deposit", "commission",
"working days", `/paid (on|every)/`, "same day", "on completion", tick,
U+2013/2014/2026; no "Approved" without `approved_at`; verify control on
a locked profile; each picker has one chip pressed and its reason line
tied by `aria-describedby`.

## Review focus

1. Payout PUT body identical to v1. 2. No payout timing or fee claim
survives. 3. A locked profile still sends change requests, not PATCH.
4. A rejected document uploads on a locked account. 5. Phone verify
reachable when locked, naming only the masked number.

## Plan review (Fable) - applied

- 2 (must): `scheduleWords` says "added to a payout run on Mondays / on
  the 1st"; no "paid" verb; `/paid (on|every)/` banned in the markup
  test. Applied.
- 3 (must): `canVerifyPhone` ungated on `profile_locked` is a behaviour
  change; recorded in `identity-auth.md` and `merchant-portal.md`, named
  in the PR summary. Applied (plus: start call only, no onboarding PATCH).
- 4 (should): the code step shows `masked_destination` from the start
  call, never the draft or requested number; tested. Applied.
- 8 (should): `bankGaps` hint beside the save bar, and in the card from
  the saved profile so it persists after save. Applied.
- 9 (should): chip pickers with the visible group label "Payout method",
  exactly one pressed (tested), a visible reason line tied by
  `aria-describedby`. Applied.
- 10 (nit): 44 px minimum chip hit area in `settings.css`. Applied.
- 19 (nit): the suspended banner is the API's own sentence only. Applied.
- 20 (nit): real paths in the docs (`POST /auth/phone/verification/start`).
  Applied. The M9b items (1, 5-7, 11-18) and the orchestrator's
  close-account decision belong to M9b; the "No new payout runs are scheduled while it is
  closing" line it backs also appears in M9a's closing banner, recorded
  as an owner item.

## Diff review (Fable) - applied

- 1, 2 (must): the test's banned-glyph regexes and the "Blurry" fixture
  use `\u` escapes; the file is ASCII only (checked on its bytes).
- 3 (must, recorded not fixed): SECURITY owner item at the top of
  `redesign.md` owner items and in `identity-auth.md`: `patchOnboarding`
  (`merchant/service.ts:314`) has no `onboarding_submitted` check, so a
  locked merchant can PATCH `/merchant/onboarding {phone}`, verify by OTP
  and move the M-Pesa payout number without review (names, IDs and bank
  fields too). Follow-up: 409 `profile_locked` on those keys after
  submission, contract first.
- 4: the closing banner says "No new payout runs are scheduled while it
  is closing" (Finance's cut-now in Ops has no status check); test and
  `identity-auth.md`, `merchant-portal.md`, `redesign.md` updated.
- 5, 6, 8: `PhoneVerify` focuses the code input after a send (label
  "Verification code"), the code-texted line is `role="status"`, and it
  tracks which call runs (send or verify) so only that button spins.
- 7: the documents foot reads "A new file goes to a CRAL reviewer"
  whenever an upload shows (editable, or a rejected or expiring file),
  and drops "above" while a change is pending.
- 9: `bankGaps` says "without it" for one gap; test updated.
- 10: the own-name line stays as a stated rule; no enforcement claim.
