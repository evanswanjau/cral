# M3b - Merchant vehicle page on v2: implementation plan

> Built natively by the build session (Opus), reviewed by Fable (plan,
> then diff). The shipper runs the gate.

**Goal:** `/vehicles/:id` moves to `@cral/ui/v2`: photos, documents,
details, price and availability, reviewer note and messages, the
verified badge, pause/resume, duplicate, delete, submit. Same calls, same
rules. M3a moved the list and the add page.

**Spec:** `docs/plans/redesign.md` (Merchant), spec 5.2, v2 tokens. No
canvas or preview screen: built from v2, flagged in the file headers.

## Global constraints

- Never a commission percentage, never a hirer's deposit. Shilling
  amounts only.
- No money or pricing rule change, no API change. The price sheet keeps
  its `commissionOn` preview.
- **One display fix, not a rule change:** the price card's "You keep per
  day/trip" uses `Math.round(amount * 0.9)`, a second hard-coded copy of
  the rate. It moves to `commissionOn` from `@cral/types`, the same
  function the price sheet uses, so the two can't drift. Same figure
  today (rate 0.1).
- Never an unbacked claim. Removed (checked in `apps/api`):
  - "Verified listings sit higher in search" / "lifts you in search
    results": catalog sorts by price, rating or newest, never by badge.
  - "We will remind you a month before it lapses" and "Renewal handled":
    no badge-expiry reminder job exists.
  - "Typical response time is one working day" (reviewer messages): no
    SLA.
  - The Swahili kicker (English only).
  The badge fee stays as shown, KES 1,500: it matches the API's
  `VERIFICATION_FEE`. "Verified" shows only from `verification_badge`.
- Merchant copy "-" only, `usePageTitle`, R6 tab order untouched.
- States: skeleton, SlowBar, error with retry, offline, not found.

## Files

- `lib/vehicle-view.ts` (pure, tested), adds:
  - `canEditDetails`, `isPriceLocked`, `canMessageReviewer`, `canPause`,
    `canVerify` (moved from the page, same rules).
  - `submitBlockers(v)`: the API's seven checks, as words.
  - `keepPer(v)`: `{ label, cents } | null` from `netFromGross`.
  - `badgeCard(v)`: the badge card's title, body, action and whether it
    is actionable, for active / pending / available / not yet.
  - `docLine(kind, info, status)`: the document row's state word and
    sub-line (expiry, sent back with the note, not uploaded).
- `components/vehicles/VehicleSheets.tsx`: Price, Details, Message,
  Verify, Delete on v2 `Sheet`, logic and calls unchanged.
- `components/vehicles/VehicleParts.tsx`: document rows (upload with the
  insurance expiry, replace, remove on a draft), owner document rows,
  photo slots.
- `pages/VehicleDetail.tsx`: rewritten on v2.
- Tests `lib/__tests__/vehicle-page.test.ts`: submit blockers, keep-per
  via `netFromGross`, badge card per state (no search or reminder claim),
  doc lines, edit/pause/message gates, markup of a document row and the
  price card rows (`priceRows`) without "%" or "deposit".
- Docs: `merchant-portal.md` "Vehicle page on v2 (Phase 7 M3b)",
  redesign.md row plus the three owner items in its Status section,
  this plan's review section.

## Review focus

1. Upload insurance asks for the expiry first; every doc upload and
   remove still works per row.
2. Submit is blocked with the API's seven reasons.
3. Delete still needs the registration typed.
4. No "%", deposit or unbacked badge claim in any state.
5. A truck or machine page shows its own fields (payload, serial).

## Plan review (Fable) - applied

- Badge request hidden: the API records intent only (no M-Pesa, no Ops
  queue) and 409s a resend. The card shows only an active badge with its
  date, or a pending request "on record, nothing charged". Dropped "in
  person", "PIN", "booked more", the tick pill.
- Submit checks are seven: truck type and payload, machine type added.
- Price card by unit (`priceRows`); `keepPer` null for km, tonne, hour
  and quote-first; `netFromGross`.
- Approved strip generic, no date; "Commission is taken from completed
  bookings only" dropped.
- Reviewer message copy: "Goes to CRAL's review team"; no reply claim.
- Delete: payout-records line dropped; a failure says to take it down.
- Photos: all the API holds, up to eight.
- Spec rows by kind (machine type, serial; no seats or transmission for
  machines). "Live listing shows the change straight away".
- Kept: per-row busy state, the price lock line, draft/non-draft upload
  toast, answered note, "View all N", +254 payout number, owner rows,
  details API error, expiry `min` of today.
