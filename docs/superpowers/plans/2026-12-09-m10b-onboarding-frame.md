# M10b - Merchant onboarding frame and early steps on v2: implementation plan

> Built natively by the build session (Opus). The shipper runs the gate.
> From the M10 plan draft (M10b section) and its Fable plan review
> (header decisions and items 3, 4, 5, 15, 16, 17, 18, 19), on top of
> merged M10a1 (#174) and M10a2 (#175).
> **Split for size:** the full M10b (frame, step 1, Your details, the three
> short step-3 screens, tests and docs) came to well over 1,500 lines.
> This PR is **M10b1**: the frame, the Stepper `reached` prop, the assist
> banner, step 1 and the three step-3 screens. **M10b2** takes Your
> details (built once in this session, then held back; the draft is kept
> outside the repo for the M10b2 session, see the end).

**Goal (M10b1):** `/onboarding` gets a v2 frame (top bar with logo, save
state, Log out or Exit; v2 Stepper; assist banner; offline line; footer),
and step 1 plus the Drivers, Premises and Cars for sale step-3 bodies move
to v2. Your details, the vehicle step, Documents, Review and Done stay v1
bodies inside the v2 frame. Same calls, same payloads, same commit
points. No API, contract, money or payout-rule change. No canvas or
preview screen shows onboarding: v2 tokens, flagged in each file header.

## Files

- `packages/ui/src/v2/Stepper.tsx`: optional `reached?: number` (default
  off, so `apps/customer` BuySteps and the preview's buying steps are
  unchanged). A step after `current` up to `reached` is a button (with
  `onStep`), class `is-reached`, hidden words ", started, go to it",
  44 px via `.cr-stepper__btn`. `v2.css` styles `is-reached`; the
  preview's Components page has a "Stepper with reached steps" case.
- `pages/Onboarding.tsx`: rewritten around the frame; the draft, offers,
  commit, submit and landing logic are v1's, line for line.
- New `components/onboarding/OnboardingFrame.tsx` (props only) and
  `onboarding.css` (`m-ob-`).
- `components/onboarding/AssistBanner.tsx`: v2, with a props-only
  `AssistBannerView` for tests.
- `steps/WhatYouOffer.tsx` rewritten; `steps/{Drivers,Premises,Selling}.tsx`
  now thin over the new `steps/NoFleetStep.tsx`.
- New `lib/onboarding-view.ts`: `stepsFor`, `stepTitle`, `saveWords`,
  `afterTyping`, `canJumpTo`, `OFFER_COPY`, `offerCards`, `loadFailure`,
  `ownerName`.
- New `lib/assist-exit.ts`: `leaveAssist({ end })` = `endAssist()` when
  the session may be live (failure ignored), `clearDraft()`, then
  `setSession(null)`. Kept out of `lib/assist.ts` (which
  `onboarding-draft.ts` imports) to avoid a cycle.

## Rules kept

- RequireAuth and the standalone route outside AppLayout; `GET
  /merchant/onboarding` creates the merchant row; under assist no `/me`
  (email from `fetchAssistInfo`).
- Log out: `logout()`, then `/sign-in`, signed out locally even when the
  revoke fails. Under assist: `leaveAssist`, then `/assist?ended=1`.
- No new call. Under assist, every call made here is on
  `ASSIST_ALLOWED_ROUTES` (`GET`/`PATCH /merchant/onboarding`, `POST
  /merchant/onboarding/assist/end`); `GET /launch` is public
  (`auth: false`). Assist-banned PATCH keys still dropped by
  `syncDraftToServer`.
- Commit points: step change, pagehide, hidden tab, submit.
  `["onboarding"]` set before every navigate. `launchReady` awaited
  before `initialOffers` reads `?offer=`.
- A stale commit can't overwrite the save words of a newer one
  (sequence ref).

## States

- Loading: skeletons and `SlowBar` after 3 s (`useSlow`), inside the frame
  (Log out reachable).
- Load failed: `ErrorState` with Try again (`refetch`); offline:
  `OfflineState`. Under assist, `loadFailure` maps a 401 or a 409
  `onboarding_submitted` to "This assist session has ended", whose Try
  again runs `leaveAssist({ end: false })` and goes to
  `/assist?ended=1`.
- Offline line "You're offline." (neutral, role status). Log out, Exit
  and End agent access are never disabled.
- Save words: none on idle; "Saving"; "Saved" only after a resolved
  commit; "Not saved yet" only after a failed one; typing turns "Saved"
  back to nothing.

## Copy

Dropped (unbacked): the earnings example (owner item), "nothing is
charged while you're not working", "It's free", "About 10 minutes",
"Free to list" / "FREE TO LIST" / "Listing is free", "CRAL takes no cut
of the sale", "and it's why hirers trust what they book here", "It takes
a few minutes", the footer's HELLO@CRAL.CO.KE and +254 733 376061 (now
`SUPPORT_EMAIL` and `whatsappLink`, `SUPPORT_PHONE_DISPLAY`), the skewed
rules. Kept with backing: see `merchant-portal.md` "Onboarding on v2".
Never a percentage, never the deposit, "-" only.

## Tests

`apps/merchant/src/lib/__tests__/onboarding-view.test.ts`:
- `onboarding-offer.ts` (none before): `derivedOffers`, `initialOffers`
  (pick, stale Driving pick, parts over `garage_only`, `?offer=` and a
  closed offer), `isDriversOnlyChoice` / `isGarageOnlyChoice` /
  `isSellsOnlyChoice`, `fleetKind`, `lockedOffers`, `defaultCategory`.
- `onboarding-view.ts`: every export, `loadFailure` for both assist
  cases and the non-assist and non-API cases.
- `leaveAssist`: the end call is made (and its failure ignored), the
  draft key and the assist token are gone; with `end: false` no call.
- v2 Stepper: off by default (only done steps are buttons, no
  "started"); with `reached`, two reached buttons with their own words
  and one done; no buttons without `onStep`. (`packages/ui` has no test
  runner, so the Stepper markup test lives here.)
- Markup with tags stripped: the frame (Log out / Exit, not disabled
  while leaving, save words, support links, no stepper once submitted),
  the assist banner (agent Exit, owner End agent access, inline alert,
  past help), step 1 (pressed cards, closed hidden unless ticked, locked
  note, no earnings figure), and the three step-3 screens. Bans: "%",
  deposit, commission, U+2013/2014/2026/00B7, same day, working days,
  free to list, listing is free, no cut, nothing is charged, it's free,
  10 minutes, few minutes, a month, verified badge, the old footer email
  and phone.

## Review focus

1. Assist scope: no new endpoint; leaving clears the draft and token.
2. A failed load shows an error, never a blank page; the assist-ended
   mapping.
3. Launch-closed offers stay hidden unless ticked.
4. Save words are honest.
5. Stepper `reached` leaves the customer's stepper unchanged.

## Plan review (Fable) - applied

- Header decisions: the earnings example is dropped (owner item, in
  `redesign.md`); M10d in scope later; M11 shell sweep deferred.
- 3 (must, drop "nothing is charged while you're not working", "It's
  free", the earnings example): applied; banned in tests.
- 4 (must, Log out and Exit enabled offline; only phone Send/Confirm
  disabled): Log out, Exit and End agent access are never disabled
  (tested). Send/Confirm offline: **M10b2** (Your details), built and
  held back.
- 5 (must, ErrorState retry on 401 / 409 `onboarding_submitted` under
  assist clears the session and goes to `/assist?ended=1`): applied
  (`loadFailure` + `leaveAssist`, both tested).
- 15 (should, correct the 422 citation; unit-test the `pickOwnerType`
  flip; owner item company + M-Pesa under assist): citation corrected
  (`mpesa_not_allowed_for_company` is only on `PUT
  /merchant/payout-settings`, `merchant/service.ts:765`); owner item
  recorded in `redesign.md`; the flip test is **M10b2**.
- 16 (should, `detailsBlockers` parity with v1 `requiredFilled`, assist
  cases, fixture tests): **M10b2**.
- 17 (should, `AssistBanner.endForOwner` inline error + retry; agent
  "Exit", owner "End agent access"): applied and tested.
- 18 (should, neutral offline line; `clearDraft()` on assist end):
  applied ("You're offline."; `leaveAssist` clears it, tested).
- 19 (should, Stepper `reached`: own hidden words, 44 px, preview case,
  markup tests both states): applied.

## M10b2 hand-over

Built in this session and held back for size (not in this diff), kept
outside the repo at
`C:/Users/Evans Wanjau/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/side-session-notes/local_4688c473-82c4-481d-81cd-0fda7b363c5d/m10b2/`:
`YourDetails.tsx` (v2, props `draft, fleet, assist, online, onChange,
onBack, onContinue`), `onboarding-view.full.ts` (adds `ownerTypePatch`,
`paysByBank`, `payoutWords`, `idCheckedAgainstLogbook`, `DetailsField`,
`detailsBlockers`) and `onboarding.full.css` (adds the section, box,
choice, phone and verify classes). M10b2 still needs: the page passing
the new props, the `detailsBlockers` fixture tests against a copy of v1
`requiredFilled` (individual, company, bank, M-Pesa same / other, and
assist), the `ownerTypePatch` test, and markup tests (no payout inputs
and no Send under assist; Send and Confirm disabled offline).

## Diff review (Fable) - applied

No musts. All eleven applied:

- 1: `leaveAssist` also clears the picked offers
  (`cral-merchant-offers-v1`); tested.
- 2: `takeAssistTokenFromFragment` clears the draft and offers keys before
  it stores a new token, so owner A's data never reaches owner B. Both
  callers use the new `lib/onboarding-buffers.ts`
  (`clearOnboardingBuffers`: every key under either prefix, any user;
  no imports, so `lib/assist.ts` can use it without a cycle). Tested,
  including that other keys stay and a bad fragment clears nothing.
- 3, 4: the ended state no longer uses ErrorState's "Try again" with a
  refresh icon: an EmptyState-shaped message stays until a "Close"
  button leaves for `/assist?ended=1` (auto-leave would hide it). Body:
  "The owner has sent it for review, the owner ended your access, or the
  hour is up."
- 5: a commit failing with 401 or 409 `onboarding_submitted` under
  assist (`loadFailure`) shows the same ended state.
- 6: typing bumps the commit sequence and `afterTyping("saving")` is
  idle, so a commit resolving after newer typing never says "Saved"; a
  stale failure still says "Not saved yet" unless a newer commit saved.
- 7: no offline line over the OfflineState.
- 8: "Couldn't end the agent's access. Press End agent access again."
- 9: `role="status"` only on the banner's text.
- 10: the offer group has `aria-label="What you offer"`, the lede (and
  the error when shown) via `aria-describedby`.
- 11: in the 480 px container query, `button.cr-stepper__btn` is at least
  44 px wide and centred (labels are hidden there).
