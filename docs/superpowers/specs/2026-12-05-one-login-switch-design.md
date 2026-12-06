# One login, switch between buying and selling

Status: design, approved for building **last**, after every other item on
the 2026-12-05 list (it depends on retiring the Vercel front door).

## Why

A signed-in customer who wants to sell is sent to the merchant portal's
sign-up form, which fails: `users.email` is unique and the customer already
has an account. The owner wants one login for both sides and an easy
switch back and forth, with no second sign-in.

## What the customer sees

- A signed-in customer always sees a way to start selling: the account
  menu, the home hero, `/buy` ("Sell your car") and the hire pages
  ("Earn"). Someone who is already a merchant sees "Go to your merchant
  account" instead.
- One click lands them in the merchant portal, signed in: onboarding if new
  (`getOrCreateMerchant` already creates the draft), the dashboard if not.
- The merchant portal's menu has "Switch to buying", back to the customer
  site, signed in.
- Typing either address while signed in on the other also works: one sign-in
  covers both. Signing out ends it on both.
- The merchant sign-up form, given an email that already has an account,
  says so and offers sign-in instead of a dead end.

## Approaches

- **A. One-time switch code** in the URL, exchanged for a separate session
  on the other site. Rejected: typing the other address still asks for a
  sign-in, and tokens stay in `localStorage`, readable by any script on the
  page.
- **B. One sign-in cookie (picked by the owner, 2026-12-05).** Easiest for
  the customer and removes script-readable tokens from all three apps.
- **C. Merge the merchant portal into the customer app.** Ruled out by
  CLAUDE.md: the apps are deliberately separate.

## Decided

- Sessions move from `localStorage`/`sessionStorage` tokens to an
  `HttpOnly`, `Secure` cookie, on the customer and merchant apps. (Admin
  keeps its own sign-in; it is a separate identity, `admin_identity`.)
- **The cookie is host-only on the API** (`api.cral.co.ke`, no `Domain`
  attribute), so `dev.api.cral.co.ke` and every other subdomain on the
  shared VPS never receive a production sign-in. The frontends call the API
  with `credentials: "include"`. (Builder's call, recorded here: it removes
  the dev leak without moving dev off `cral.co.ke`.)
- `SameSite=Lax` plus an `Origin` allowlist check on every state-changing
  request (CSRF). CORS allowlist with credentials, no wildcard.
- Retire `app-cral.vercel.app` (a different site, so it can't carry the
  cookie) and stand up `dev-app.cral.co.ke` for the dev customer app, in the
  same piece of work.
- SMS 2FA, assist sessions (`sessions.kind = assist`, 1 hour, no refresh,
  onboarding allowlist), revoke-all and suspension all keep working as
  `identity-auth.md` describes; the session row stays the source of truth.
- `identity-auth.md` and `deploy.md` are updated in the same PR.

## Not doing

- No change to admin sign-in.
- No separate "merchant account" with its own password.

## Left to the builder

- Refresh: a second `HttpOnly` cookie scoped to the refresh path, or a
  sliding session; pick one and record it.
- Migration for people signed in at release: they sign in once more.
- How "Remember me" maps onto cookie lifetime.
