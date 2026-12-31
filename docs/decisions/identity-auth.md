# Identity and auth (public side: merchants and renters)

Read before touching sign-up, sign-in, 2FA, phone verification, sessions
or account status. The Ops console's separate identity is in
`admin-ops.md`. Contract: `openapi/identity.yaml` (rewritten to match the
decisions below, so it is the source of truth again).

## Sign-up and sign-in

- **Sign-up is email + password only** (owner's call, 2026-08-26). Full
  name and phone are collected later, the phone at payout setup where the
  reason is self-evident. An SMS round-trip in front of someone who hasn't
  seen the product is a hard gate, and SMS costs money per send, so you'd
  pay for tyre-kickers. A deliberate deviation from spec §4 ("phone is the
  identity"). Both contacts are still required before an account can
  transact; `GET /auth/registration-state` reports what's outstanding and
  drives the "finish setting up" banner. `users.phone` and
  `users.full_name` are nullable. A duplicate sign-up names the clashing
  field.
- **Sign-in is email + password (or Google) only.** No passwordless SMS
  tab: a phone may not be on file at all.
- **Forgot password always emails a link.** `POST /auth/password/forgot`
  (`channel_hint` is the constant `"email"`); `/auth/password/reset{,/check}`
  take a `token` and nothing else. `/reset-password` only works from the
  link's `?token=`. A renter's link opens on the customer site, a
  merchant's on the merchant portal.
- One-time codes are entered as one box per digit, wherever one is asked
  for. Portal sign-in no longer asks for one (`admin-ops.md`).

## What SMS is for

SMS costs money per send, SIM-swap is a real attack in Kenya, and a texted
code is a poor primary credential. So SMS is **never** used for password
reset, passwordless login or sign-up. It is used for:

1. the opt-in sign-in second factor (below);
2. one-time proof of the payout phone at onboarding (below);
3. notifications, per the merchant's channel preferences
   (`merchant-portal.md`);
4. Ops bulk SMS (`admin-ops.md`).

Everything else goes by email.

## SMS second factor

- **It's a switch**: Settings -> Security -> "SMS code at sign-in"
  (`pages/settings/SecurityTab.tsx`). On calls `POST /auth/2fa/enable`,
  which points the factor at the already-verified `users.phone` and
  returns `{ enabled: true }`. Off (`DELETE /auth/2fa`) needs the
  **password only** (a texted code is still honoured if supplied; the
  Settings switch never sends one).
- **Copy (Phase 7 M9b):** "A code is texted to {masked} every time you
  sign in": `login` challenges every password sign-in while it is on,
  so never "on a new device". `{masked}` is `GET /auth/2fa`'s
  `masked_destination` (`two_factor_phone`), never the profile phone.
- **There are no recovery codes** (owner's call, 2026-09-04). The sign-in
  fallback is an emailed code -
  `POST /auth/2fa/challenge/resend { challenge_id, channel: sms|email }` -
  then support. The `recovery_codes` table stays, unused.
- **A 2FA-pending login carries no tokens.** `POST /auth/login` returns
  `{ next: "2fa", challenge_id, masked_destination, expires_in }` and
  nothing else; the session is created by `POST /auth/2fa/challenge`.
  Don't "fix" this by issuing a short-lived token at the password step.
  `SignIn.tsx` handles the branch with `completeTwoFactorChallenge`.
- **`two_factor_phone` is separate from `users.phone`.** The latter is the
  payout number; changing payout details must not silently move the
  second factor. `enroll2fa` + `verify2fa` (pick a different handset) stay
  in the API for that future need; the UI doesn't use them. **Open (owner
  item, M9b):** an approved phone change moves `users.phone` but not
  `two_factor_phone`, so sign-in codes keep going to the old number until
  2FA is switched off and on again; nothing in the product says so.
- This deviates from the frozen contract's original TOTP design: the phone
  is already on file and an authenticator app is a bigger ask of this
  audience.
- `verifyLoginOtp` and the merchant auth `PhoneInput` are referenced by
  nothing. Don't delete them as dead code; they're kept for a future
  account-settings need. `toE164` is used by `VehicleDetail.tsx`.
  `PhoneInput` moved to `components/auth/PhoneInput.tsx` (same props and
  attributes, v2 field box) when Phase 7 M10d deleted the v1
  `primitives.tsx`.

## A verified phone is never asked again (owner's call, 2026-12-10)

Someone signed in whose `users.phone_verified` is true is not texted a
code to book or buy anything. Only two customer actions read the flag, and
only to refuse a phone that was **never** confirmed (422
`phone_verification_required`): `POST /bookings` (a car, truck, machine or
driver) and `POST /sale-listings/{id}/contact`. Towing, garage and parts
checkout ask for no code at all. Don't add a per-action code.

- `POST /auth/phone/verification/start` on a verified phone texts nothing
  and returns `already_verified: true`; the customer site's `PhoneVerify`
  moves straight on (it used to claim "We've sent a code"). The booking
  page only opens its code step from the account step.
- **A customer is texted nothing at sign-up** (`register` returns
  `next: null`). It used to text a `signup` code no customer screen takes,
  so the first booking then texted a second one for the same number.
- Changing the number clears the flag, so a new number is confirmed once.
- Not codes of this kind, and unchanged: the M-Pesa prompt, the sign-in
  second factor, and handover codes (the emailed code the hirer reads out,
  the driver's 4-digit code), which prove who is at the car.

## Payout phone verification

The payout phone must pass an SMS ownership check before onboarding can be
submitted. `POST /auth/phone/verification/{start,confirm}` (authenticated,
`otp_codes` purpose `phone_verify`); `assertCompleteForSubmission` gates
on `users.phone_verified`; `GET /merchant/onboarding` and
`GET /auth/registration-state` report it. `setUserPhone` normalises to
E.164, clears `phone_verified` whenever the number changes, and maps the
unique-violation to `409 phone_taken`. Spec §10's KES 1 name lookup is a
separate, unbuilt check. A renter can correct an unverified phone.

**Verifying after onboarding (Phase 7 M9a).** Settings' My profile tab
offers "Text me a code" whenever the saved `users.phone` is unverified and
the phone field has no unsaved edit, **whether or not the profile is
locked**: an approved phone change (`setUserPhone` in
`reviewProfileChange`) clears `phone_verified` on a locked profile, and v1
hid the control there, leaving no way to verify. Settings calls
`POST /auth/phone/verification/start` alone (it texts `users.phone`, no
number in); onboarding's `startPhoneVerification(phone)` still PATCHes
`/merchant/onboarding` with the phone first, which Settings no longer
does (`patchOnboarding` has no submitted check, so on a locked profile it
would write `users.phone` outside change review). The code step names only
the start call's `masked_destination`; with a phone change pending, the
code goes to the number still on file.

**SECURITY, open (recorded in M9a, not fixed):** `patchOnboarding`
(`apps/api/src/modules/merchant/service.ts:314`) has no
`onboarding_submitted` check. A locked merchant can
`PATCH /merchant/onboarding {phone}` directly, verify it by OTP, and move
the M-Pesa payout number without review; the route also takes names, IDs
and bank fields. Follow-up: reject those keys after submission (409
`profile_locked`), contract first.

## Sessions

- **A signed-in 401 `invalid_credentials` is not a dead session**
  (M9b): the merchant `lib/api.ts` refreshes and retries a 401 once,
  except that code, so a wrong password on `POST /auth/password/change`
  or `DELETE /auth/2fa` counts once toward `registerFailedAttempt`, not
  twice.

- "Where you are signed in" shows the current device plus a count of the
  others; `POST /auth/sessions/revoke-all` ("sign out everywhere else")
  ends all but the caller's, audit-logged. `Session` carries `user_agent`.
- A revoked session stops working immediately (see `conventions.md`,
  Reliability).
- **`sessions.kind`** is `user` or `assist` (PR AG3). An assist session is
  a sales agent filling in onboarding for the owner: `assisted_by` names
  the agent, it lives 1 hour, has no refresh token, and its token carries
  `asb`. `authenticate()` reads `kind` from the row and holds an assist to
  the onboarding allowlist in `lib/assist.ts` (`403 assist_scope`
  elsewhere). An `asb` claim on a user session is refused. Revoke-all and
  `POST /merchant/onboarding/assist/end` end it. See `admin-ops.md`.

## One login, two portals (2026-12-05)

Design: `docs/superpowers/specs/2026-12-05-one-login-switch-design.md`.

- **One account buys and sells.** The customer site and the merchant
  portal share one session. Someone signed in on either is signed in on
  both, and switches with a link: "Go to your merchant account" / "Start
  selling on CRAL" in the customer account menu, "Switch to buying" in the
  merchant profile menu. No second sign-in.
- **The session is an HttpOnly cookie, not a stored token.** The web apps
  send `X-CRAL-Client: web` and `credentials: "include"`;
  `middleware/web-session.ts` turns any `access_token` response into
  `cral_at` (Path=/) and `cral_rt` (Path=/auth) cookies, `SameSite=Lax`,
  host-only on the API's host, and strips the tokens from the body
  (`signed_in: true` instead). Nothing in `localStorage` can be stolen by
  script; old stored tokens are deleted on load (one more sign-in).
- **Why it works across the two sites:** `cral.co.ke` and
  `merchant.cral.co.ke` both call `api.cral.co.ke`, the same site, so the
  cookie is sent from both. A front end on another site (Vercel's
  `app-cral.vercel.app`) cannot carry it; that is why Vercel is retired
  (`deploy.md`).
- **CSRF:** a cookie-authenticated request that is not a GET must carry
  an `Origin` on `CORS_ORIGINS`, else `403 origin_not_allowed`. CORS
  allows credentials for exactly those origins, so `CORS_ORIGINS` must list
  each front end's exact origin.
- **"Keep me signed in"** is sent as `remember` with the sign-in and only
  decides whether `cral_rt` outlives the browser session (30 days).
- **Bearer clients are unchanged** (tests, scripts, the agent assist
  session). An assist token still arrives in the URL fragment, lives in
  `sessionStorage` for that tab and is sent as `Bearer`; it never
  refreshes.
- **Becoming a merchant** (review finding #19, resolved by this
  decision): there is no separate merchant account. `GET /me` reports
  `active_merchant_id` (the user's merchant, or null), and the first visit
  to the merchant portal's onboarding creates the merchant row
  (`getOrCreateMerchant`). "Start selling" is that path.
- **Merchant auth pages on v2 (Phase 7 M10d, 2026-12-10).** Sign in
  (with the 2FA step), Create account, Forgot and Reset password and the
  assist landing moved to `@cral/ui/v2`; the calls and payloads are
  v1's (`remember` with the sign-in and the code, the 2FA login holds no
  token until `/auth/2fa/challenge`, a resend replaces the challenge id,
  forgot always shows "sent", reset only from `?token=`). The "Continue
  with Google" button and its OR rule are gone: Google sign-in was never
  connected, and a button that only says "not connected yet" fakes a
  feature. Add it back only with a real OAuth flow. Customer auth pages
  are unchanged. Detail: `merchant-portal.md`, "Auth pages on v2".

## Account status and closing an account

`users.status` is `active / suspended / pending_deletion / deleted`.

- **Close account is self-service.** `POST /auth/account/deletion` ->
  `pending_deletion`, purge scheduled 30 days out (`erasure_*` columns),
  every other session revoked, so the account looks deleted everywhere
  but the owner can still sign in to cancel (`DELETE` = "Keep my
  account"). Idempotent. `GET /merchant/profile` carries `account_status`
  + `deletion_scheduled_at`; Settings (not the shell) shows a banner while
  pending: sign-in, email and phone go on that day, and no new payout
  runs are scheduled while it is closing (`cutDuePayoutRuns` takes active
  users only; Finance's cut-now in Ops has no status check).
- Settings -> Security's close-account card and confirm (M9b) say the
  same and no more: other devices signed out, 30 days to keep it, then
  the sign-in, email and phone are removed; no new payout runs while it
  is closing. No listing or "pays out" promise (v1 made both). The
  deletion email (`requestAccountDeletion`) says the same since M9b.
- `runAccountDeletionSweep` (in the daily sweep): past 30 days it scrubs
  the user row's PII, sets `deleted`, revokes sessions and drops
  credentials. It **keeps** `merchants`, `vehicles`, `bookings`,
  `payout_runs` and `audit_log`, so a hirer still sees where they booked.
- `login` rejects `suspended` (403 `account_suspended`) and treats
  `deleted` as invalid credentials; `pending_deletion` can sign in.
  `refreshToken` rejects `suspended` and `deleted` and revokes the
  session, so a suspension ends a live session within one refresh cycle.
  **Nothing in the product sets `suspended` yet**; account suspension is
  its own unbuilt slice.
- **Data export (DPA 2019 access/portability) is deferred, not built.**
  `identity.yaml` used to list `POST /me/data-export`; it was cut with
  the other never-built paths (2026-12-06, review finding #18) so the
  contract shows only what exists. Until it's built, an access request is
  answered by hand: Ops pulls the user's rows and sends them within the
  Act's window. **Owner's call** whether to build self-service export
  before launch; record it here when made.
- Also cut from `identity.yaml` as dead by decision: email verification
  links, `/auth/login/otp` and `/auth/pin/set` (SMS is only ever a second
  factor), the phone/email change pair (replaced by `PATCH
  /merchant/profile` + phone verification) and `/me/delete-request`
  (replaced by `/auth/account/deletion`).

## Endpoint list

`GET /auth/2fa`, `POST /auth/2fa/enable`, `POST /auth/2fa/enroll`, `POST /auth/2fa/verify`, `POST /auth/2fa/challenge`, `POST /auth/2fa/challenge/send`, `POST /auth/2fa/challenge/resend`, `DELETE /auth/2fa` (`disable2fa`). `TwoFactorState` has no `recovery_codes_remaining`.
