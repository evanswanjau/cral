# O4 to O7 - Ops Money, People, Comms, Settings on v2: plan

> From the code and the API handlers, 2026-12-10, with the plan review folded in. **O4, O4b and all of O5 are built, in review; the rest is not built.** Check the tree.

**Goal:** the last four Ops groups on `@cral/ui/v2`. Restyle only: no new endpoint, no changed body, no money, fee, payout, role or payment rule change (a few extra GETs). **Not
from a canvas:** the preview's only Ops screen is `OpsInbox.tsx`; `docs/brand/canvas` holds only the customer website; the `Cruz Admin *.dc.html` files v1 names aren't in
the repo, and v2 replaces them (`decisions/design.md`). Each file comment says so.

## PRs (changed lines = v1 out + v2 and tests in, estimated)

| PR | Contents | v1 out | Total |
|----|----------|--------|-------|
| O4 | Payouts queue + run (pay sheet) | 390 | ~1,250 |
| O4b | Sign-in, moved out of O8 (no dependency) | 260 | ~500 |
| O5a | Merchants list + My merchants list | 600 | ~1,300 |
| O5b | Merchant file | 740 | ~1,550 (move DeclaredPanel to O5a if over) |
| O5c | Add merchant + agent assist | 550 | ~1,050 |
| O6a | Comms: compose + mass-send sheet | 300 | ~950 |
| O6b | Comms: templates + logs | 210 | ~800 |
| O7a | Settings shell, Services (launch), launch message | 385 | ~1,200 |
| O7b | Settings: Team | 635 | ~1,450 |
| O7c | Settings: Invoicing | 280 | ~950 |
| O7d | Settings: Parts catalogue | 525 | ~1,200 |
| O8 | Leftovers: shell, placeholders (after O7) | 440 | ~700 |

Order as listed, with owner item 3's small API PR before O7b. One PR per session. O6a + O6b merge if under 1,500 when measured.

## Rules for every PR (carried from O3)

- Same calls, params, bodies, query keys (a paged list adds `"pages"`) and `Idempotency-Key`. `ops-menu.ts` and `ops-access.ts` don't change.
- A list goes through `useQueuePages` on the endpoint's own cursor ("Show more"). v1 stops at 25 rows on payouts, merchants, team and comms logs.
- Failure: sheet closes, typed words stay, one `role="alert"` with `explainedWords`, a plain re-read (no React Query fetch: it pauses offline) before anything unlocks. An
  unexplained failure says "couldn't be confirmed", never "failed". `closeUnlessBusy`, `actionsLocked`, focus to the h1.
- States: skeleton; ErrorState + retry; OfflineState; StaleLine over cached data; EmptyState / ClearState; 404 "That isn't on file" + way back (`CaseLoadState`); **403
  "Your account can't open this."** (v1 says "Try again").
- `formatKes` of API fields only; nothing summed; commission in shillings, Ops only, never a %. Nairobi dates (v1 uses the browser's zone in several places).
- 44 px, labels, one h1. ASCII; "-" the only dash; no ellipsis or middle dot (`contact` from the API has one: show ", ").
- A link to another page only where `canOpenOps` allows it; plain text otherwise.
- Every PR updates `docs/decisions/admin-ops.md` (its Settings lines are already out of date).
- Key lifecycle tested: the same key inside one sheet, a new one on reopen and on a `key={id}` remount; 403 words on each page; no "%" on money pages.
- Tests: `lib/*-view.ts` pure rules + `react-dom/server` renders; calls, keys and bodies pinned; role scoping; no banned characters. No DOM or API tests change.

## O4 - Money (`admin_finance`; guard `admin-payouts/routes.ts:12`) - built, in review

Files: `pages/payouts/{Queue,Run}.tsx`, `lib/payouts-view.ts` + test, `review/MoneyParts.tsx`; `payouts/status.ts` deleted. `sales/Money.tsx` is already v2 (O2d2).
`/invoicing` stays unbuilt. Detail: `docs/decisions/admin-ops.md`.

- **Same:** `fetchPayoutRuns(status, cursor)`, `fetchPayoutRun`, `payPayoutRun(id, key)`; keys `["admin","payout-runs","list",filter]` (plus `"pages"`) and
  `["admin","payout-runs",id]`; filters and counts; one key per open sheet; the run page is keyed by id.
- **Figures:** `sendable` in the list, the run and the sheet; `net` only on the run, when it differs.
- **Pay sheet:** account and holder only, never a bank (the run has none). A retry says "It may still have gone.", gives the amount and the narration
  `CRAL payout {ref}` to search for, and needs the tick "I checked the statement. It did not go."
- **After a failed press:** Pay is locked until a plain read of the run lands (it always ends, 35 s). Told by `last_attempt.id` and the attempt count, never the status
  alone. If it can't be read: locked, "Check again". Every refusal code has its own words; A press that
  proved nothing (or `idempotency_in_progress`) locks at least 60 s, then the next sheet needs the statement tick (`lib/payout-pay.ts`).
- **Stuck runs:** "Sending since {date}", past a day "No answer from the bank. Tell the owner."
- **Links:** merchant and booking links only where `canOpenOps` allows (so never for Finance).
- **Not added:** cut now, hold, mark paid.

## O5 - People

Roles: Merchants = `admin_reviewer` + `merchants`; agent filter and column owner only; My merchants = `admin_sales` (own rows, API-scoped) + owner. **There is no suspend,
close or reject of a merchant in the API; none is added.**

**O5a lists (built, in review).** `pages/Merchants.tsx`, `agents/MyMerchants.tsx`, new `lib/people-view.ts` + test; `QueueList.filters` becomes optional.
- Same: `fetchMerchants(cursor, agent)`, `fetchAgents` (owner only), `fetchAgentMerchants({q,cursor})`, `fetchSignupLink`, `resendAgentInvite`; keys
  `["admin","merchants","list",agent]`, `["admin","agents","roster"|"merchants",q|"link"]`.
- Merchants: "most waiting first", "Showing N of T", lede "Merchants with a vehicle, driver or document with us." (v1's "put a vehicle in front of us" misses drivers). Drop
  "Back to vehicle review" (403 without that queue).
- My merchants keeps Call, WhatsApp, Resend invite, Fill in onboarding, the link card (an error now shows; v1 hid the card) and "You can't approve anyone". Resend: "We
  sent a new invite to X. The old link no longer works." only if the handler awaits the send; if it queues, "A link is on its way to X by email."

**O5b file (built, in review).** `pages/MerchantFile.tsx`, `review/MerchantFileParts.tsx`, `lib/merchant-file-view.ts` + test. Same seven calls, key `["admin","merchants","file",id]`, `?from=`, invalidations, checklist-first dock.
- **Reopen review (one click in v1) gets a sheet:** "Reopen {name}'s approval?" - "Their listings come off the customer site until you approve again." / "The daily payout
  run skips them until then." (cut now doesn't check) / "They aren't told." True: `approved_at` is cleared with no `notify` (`admin-merchants/service.ts:865`); public lists need it
  (`catalog/service.ts:126`, `drivers.ts:25`, `garage:295`, `parts-store:65`, `sale-listings/public.ts:37`), so does `payouts/schedule.ts:129`.
- Approve and Request changes stay on kit sheets. v1's "by SMS and email" becomes "They see this in the app. We also try SMS and email."
- **Bug:** "Message merchant" goes to an owner-only page: show it to the owner only. Fleet and driver rows are links only if `canOpenOps` allows them, else plain rows.
- Phone "verified" only from `phone_verified`. Re-read + lock after any failure.
- Deleted (no vehicle page imported any of them): `review/styles.ts` (`RS`, `TONE_BTN`), `status.ts` `statusTone`, `MERCHANT_BADGE`, `DOC_DOT`, `TONE_DOT`, `CHECK_GLYPH`, `READY_TONE` (
  `reviewTone`, `money`, `entityWord`, `BUCKET_ORDER`, `REASON_TEMPLATES` stay), `drivers/Queue.tsx` `DRIVER_STATUS`.

**O5c add + assist (built, in review).** `AddMerchant.tsx`, `AssistPanel.tsx`; delete `agents/ui.tsx`. Same three calls (`assist` confirm sends no key, on purpose: `routes.ts:102`), codes
via `CodeInput`, portal link in a new tab. Keep "They still add the payout details, accept the terms and send it themselves" and "Only take it from them in person". "will
get an email" becomes "We emailed X a link" (or "A link is on its way to X by email." if the handler queues it). The code and link never sit in a query cache. `agentMayStay` re-tested.

## O6 - Comms (owner only; `admin-comms/routes.ts:13`)

**O6a compose.** Split to `pages/comms/{Compose,Templates,Logs}.tsx` (same three routes) + `lib/comms-view.ts` + test. Same audiences, templates, send body and keys.
- **Mass-send sheet:** "Send to up to {count} merchants?" with audience label, channel, subject, the full message, "It starts at once and can't be stopped." "Up to": v1's
  button says "Send to N" from `count`, but the API drops anyone without a verified phone or email on that channel (`service.ts:247`). One merchant: id and name; the name
  comes from the URL and must vanish when the id is edited.
- **Double send, what the review adds:** one key per sheet isn't enough, since a claimed key is taken over after 60 s. So an unexplained failure never unlocks Send by
  itself: re-read Logs for a run created since the sheet opened with the same audience and channel. Found: "Started", no resend. Not found: the sheet must be reopened (a
  new key). `idempotency_in_progress` reads "Still going. Check Logs." Never an automatic retry. Each branch tested. The sheet shows the count and the message's first line
  above the fold, the rest scrolls; "about N SMS each" from the length (a count, not a cost); 314 and 315 characters tested.
- **Double send (worst risk):** `comms-api.ts` mints a key per click, and a hung queue outlives the 30 s client timeout after the run row commits, so a second click
  messages everyone twice. Fix, client only: one key per sheet (as `LaunchSendForm`); an unexplained failure shows "We couldn't confirm it. Check Logs before sending
  again." and locks Send until Logs has been read again.
- Success: "Started. {recipient_count} to message. See Logs." Never sent or delivered.
- **Bugs fixed:** SMS is cut at 320 characters including "CRAL: " (`jobs/comms-bulk-send.ts:66`) and v1 doesn't say: block SMS over 314 with words; "Habari, " starter
  text dropped (English only); browser-computed cost card dropped; "Delivery and opt-outs are tracked" dropped; audience load failure shown.

**O6b templates + logs.**
- Templates: automatic rows become read only. v1 loads their settings description ("A hirer asks for one of your vehicles.") into compose as a message. Same for the
  "Insurance or inspection expiring" quick chip. Save errors shown (v1 silent).
- Logs: cursor added; "Delivery rate" becomes "Sent without an error" (accepted by the sender, not delivered: `comms-bulk-send.ts:62`); "SMS spend" becomes "SMS cost,
  estimated"; "how much of it landed" dropped; `launch_*` rows say "people", not merchants; status Sending / Finished. Opt-outs tile dropped (nothing sets it).

## O7 - Settings

**O7a shell + Services.** `Settings.tsx`, `ServicesTab.tsx`, `LaunchSendForm.tsx`, new `lib/settings-view.ts`. Tabs: **only built ones** (v1 lands on a placeholder):
Services, Invoicing, Team, Parts catalogue. Review rules, Money, Communication and Audit log hidden (no public audit reader). Tabs by API guard: Services every role;
Invoicing `admin_reviewer` + `sales` (`sale-fees/routes.ts:73`); rest owner. Services is read only unless owner (its PUT is
  owner only). A reviewer reaches Invoicing from Sales money's link (Settings is owner-only in the menu); a sales agent is redirected. Each role's tab list tested. `?tab=` links keep working (`/team`, Sales money's link); unknown opens the first.
- Switch sheet (replaces `window.confirm`): "Take garage live?" "Customers can start using it." / "Close garage to new customers?" "Existing jobs and orders carry on."
  The PUT carries all three flags from cache, so it can undo another owner's change: re-read as the sheet opens and build the body from that.
- Launch message sheet: service, "up to {waiting} people", subject, message, "Each one gets it once." only if the handler guarantees it. Key per open form kept. Per-run counts, not v1's `reduce` sum.
  `send_not_started` is an alert (v1 shows it green).

**O7b Team.** Same five calls and keys, but one key per open sheet on Add and Reset (`team-api.ts:26` mints one per click). Sheets: **role change** (old role and queues
to new, listing the queues that stop working), **deactivate** (signed out at once), **reactivate**, **reset password** ("Their password stops working and they're signed out
everywhere"), **add an Owner** ("Can do everything, including payouts and the team"). Self hides actions (API refuses too). The password sheet ignores Esc and the scrim;
"Done" only, "Shown once." Any sheet error shows inside it. Queue chips: add the missing "services", and show only the chips the chosen role can use. Owner item 3 first.

**O7c Invoicing.** Fee bands, boosts, listing fee: same three GET/PUT pairs and cents expressions. Read only for reviewers. A save sheet lists the exact shillings being
sent and, with the tick on, "New sales are charged these amounts."; off, "No fee is charged." A blank is refused first (a blank listing fee saves 0, free, in v1).
"Invoices already raised keep their amount." stays. Background re-read never overwrites unsaved edits.

**O7d Parts catalogue.** Same calls. Hide and Stop used parts ask first ("Hidden from the store. Products that use it stay."); Show doesn't. Rename errors show in the
sheet (v1 toasts behind it). Split tabs into files.

## O4b - Sign-in (early, on its own) - built, in review

`pages/SignIn.tsx`, `components/sign-in/SignInViews.tsx`, `lib/{sign-in-view,signed-out}.ts`. Auth calls unchanged. Ops has no resend call: "Start over" texts a new code. States, each tested: wrong password, disabled account, code wrong / expired, idle timeout back to a full
sign-in (`idle_timeout_2fa_required`), offline, rate limit.

## After O7: still v1 in `apps/admin` (O8)

`Placeholder.tsx` (reached by `/invoicing`, `/disputes`, `/profile`, `/settings/notifications`; the last two are in the profile menu: remove the links or say "Not built yet", don't
restyle a dead end), `AppLayout.tsx`
loading and `NothingAssigned`, `ErrorBoundary.tsx`, `Masthead` / `ProfileMenu` / `SideNav` on `console/styles.ts` (`C`, `PM`; move `ROLE_LABEL` out, then delete), the
inert bell, v1 `CodeInput` (shared, kept), unused `ops-*` CSS and Tailwind colours.

## Owner items (STOP, not built)

Money and security stay with the owner. The rest were settled by the plan
review and are in the sections above.

1. **MONEY, before payouts are switched on** (`DISBURSEMENT_ADAPTER=coopbank`;
   `docs/decisions/payments.md`, open owner items): a. a failed payout may
   have been paid; b. the account is frozen on the run, the bank is read at
   Pay; c. Pay never re-checks the merchant, and "cut now" doesn't either; d. Pay
   should carry the last attempt it expects.
   They gate the rail, not the restyle: O4 doesn't wait.
2. **MONEY:** an attempt written but never handed to the bank is never asked
   about again and blocks a retry; a run unanswered after 7 days isn't
   either. The page says "Tell the owner"; nothing clears it.
3. **SECURITY:** owner item. Its own small PR, before O7b.
4. Comms API: a hung queue leaves a run "sending" for good
   (`comms-bulk-send.ts:38`). Its own API PR.

## Settled by the plan review (non-money defaults, adopted)

- Cut now stays API only, no screen.
- Comms: one key per sheet, with the Logs re-read in O6a. No comms rule
  changes; the screen says what is true: "Merchants who opted out of SMS
  get no email either.", the audience reads "Expiring or expired", and the
  template use count (always 0) is hidden.
- The "services" queue chip is added (the API already gates on it).
- Reopen review keeps its behaviour and "They aren't told."
- The payout run's 10 s re-read stops after 2 minutes, then "Check again".
  The idle limit doesn't change.
- Unbuilt Settings tabs hidden; the cost card and opt-outs tile dropped.
