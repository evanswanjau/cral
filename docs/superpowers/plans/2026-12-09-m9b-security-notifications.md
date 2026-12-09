# M9b - Merchant Security, Notifications settings and feed on v2: implementation plan

> Built natively by the build session (Opus). The shipper runs the gate.
> From the M9 plan draft (M9b half) and its Fable plan review (all M9b
> items applied below), on top of merged M9a (#172).

**Goal:** `pages/settings/SecurityTab.tsx`,
`pages/settings/NotificationsTab.tsx` and `pages/Notifications.tsx` on
`@cral/ui/v2`. Delete `components/portal/SaveBar.tsx`, the `set*` / `nt*`
styles in `components/portal/styles.ts` and `NOTIFICATION_KIND` in
`components/portal/status.ts` once nothing reads them. No API, contract,
money or payout-rule change. No canvas or preview screen: v2 tokens,
flagged in each file header.

**Spec:** `docs/decisions/identity-auth.md` (SMS second factor, sessions,
account status and closing), `merchant-portal.md` (Notifications, M9a);
`apps/api/src/modules/auth/{routes,service,schemas}.ts` (`login`,
`getTwoFactorState`, `enable2fa`, `disable2fa`, `changePassword`,
`listSessions`, `revokeAllOtherSessions`, `requestAccountDeletion`,
`cancelAccountDeletion`, `runAccountDeletionSweep`),
`modules/notifications/{routes,service,schemas}.ts`,
`lib/notifications.ts`, `jobs/notification-delivery.ts`,
`modules/payouts/schedule.ts` (`cutDuePayoutRuns`).

## Constraints

- Same calls, bodies and order as v1: `POST /auth/password/change
  {current_password, new_password}`; `GET /auth/2fa`; `POST
  /auth/2fa/enable`; `DELETE /auth/2fa {password}` (never a code);
  `GET /auth/sessions`; `POST /auth/sessions/revoke-all`;
  `POST|DELETE /auth/account/deletion` then invalidate
  `["merchant-profile"]` (and `["sessions"]` after a request);
  `GET|PUT /merchant/notification-preferences`;
  `GET /merchant/notifications`, `POST .../:id/read`,
  `POST .../read-all`. No token handling change.
- Never a "%", commission terms or a hirer's deposit; merchant copy "-"
  only, no U+2013/2014/2026. `usePageTitle`. Tab keys, order and
  `?tab=` URLs unchanged; `/settings/security` and
  `/settings/notifications` still redirect.
- Every server action off offline; the shell's own sign-out is not
  touched. 44 px targets, visible focus.

## Files

- `lib/security-view.ts` + `lib/__tests__/security-view.test.ts`.
- `lib/notifications-view.ts` + `lib/__tests__/notifications-view.test.ts`.
- `lib/notifications-api.ts`: `listNotifications(filter, limit?, cursor?)`,
  `useNotificationPages(filter)` (`useInfiniteQuery`, key
  `["notifications", filter, "pages"]`, 30 a page, cursor from
  `next_cursor`/`has_more`); `useNotificationList` goes (its only reader
  was the v1 feed). `["notifications"]` prefix invalidation covers it;
  `useNotificationUnread` unchanged.
- `components/settings/{Switch, SigningIn, SessionsCard, CloseAccount,
  AlertMatrix}.tsx`, rules added to `settings.css`.
- `components/notifications/{FeedRow.tsx, notifications.css}` (`m-nt-`).
- `pages/Settings.tsx`: every tab waits for the profile (Security and
  Notifications read `phone_verified`, the name, the status).

## View rules

`security-view.ts`:
- `twoFactorWords(state, phoneVerified)`: on = "A code is texted to
  {masked} every time you sign in." (`login` challenges on every
  password sign-in while enabled; v1's "on a new device" is false);
  `{masked}` only from `GET /auth/2fa` `masked_destination`, never
  `profile.phone`. Off and verified: an offer. Off and unverified:
  verify first, linking to `?tab=business`.
- `passwordReady(cur, next)`: `cur.length >= 1 && next.length >= 10`
  (`ChangePasswordSchema`, `new_password: z.string().min(10)`).
- `passwordDoneWords(n)`, `revokedWords(n)` (from `sessions_revoked`,
  `revoked`).
- `deviceWords(ua)`, `seenWords(iso, now)` (Nairobi), `sessionWords(rows)`
  (this device + count of others).
- `confirmName(profile)` and `canConfirm(typed, name)`: v1 parity (empty
  name confirms; trimmed, case-insensitive).
- `closeAccountWords(status, at)`: other devices signed out; sign in
  within 30 days to keep it; sign-in, email and phone removed after;
  "No new payout runs are scheduled while your account is closing. Close
  it after your last payout." No listing, payout or "everything is
  removed" claim (the sweep keeps the merchant, listings, bookings).

`notifications-view.ts`:
- `feedKey(filter)`, `NOTIFICATIONS_PAGE = 30`, `notificationNextPage`.
- `firstPage(pages)`: counts, unread and urgent from page one only.
- `urgentRow(first, rows)`: hidden once the same row reads as read in the
  loaded pages. `urgentWords(row)`: "Unread booking request" (it is the
  newest unread booking row, not proof the request still waits).
- `kindIcon(kind)`: v2 icon + word, with a default for an unknown kind.
- `dayGroups(rows, now)`: Today / Yesterday / Earlier by Nairobi day,
  across every loaded page. `whenWords(iso)`.
- `feedFoot(shown, total)`, `FEED_EMPTY(filter)`.
- `channelWords(prefs, phoneVerified)`: SMS only claimed with a verified
  phone (`deliverNotification` needs `phone_verified`).
- `prefsDraft`, `prefsDirty`, `prefsBody(draft, rows)`: every category,
  locked channels sent on (422 `channel_locked` otherwise).
- `lockedWords(phoneVerified)`: "Always sent by SMS" only with a verified
  phone, else "Verify your phone to get this by SMS".
- `switchName(label, channel)`: "Payout sent, SMS".

## States

Feed: skeleton + SlowBar, ErrorState, OfflineState, offline line over
cached pages, EmptyState per filter, "Show more" (off offline and while
refetching), its own error line. Mark read and mark all off offline and
while refetching. Settings tabs: the frame's profile states; 2FA and
sessions have their own skeleton and error with retry; preferences have
skeleton, error, offline. Close account and 2FA off ask in a Sheet
(`data-autofocus` on Back), which stays open while its call runs and on
failure (API words in the Field error, password cleared).

## Dropped as unbacked

"on a new device" (x2: every sign-in asks); v1's toast "it's about your
money" on a locked switch (wrong for the reviewer row); "Listings come
down and no new bookings can be made"; "Hires already running still
finish and still pay out"; "Your account and listings will be
permanently deleted"; "Everything is removed"; "Alerts here also go out
by SMS" without a verified phone; uppercase mono timestamps and the "◍"
glyph; the urgent banner's "is waiting" claim.

## Tests

Every rule above; `prefsBody` keeps locked channels on; the infinite key
sits under the `["notifications"]` prefix; `notificationNextPage`
undefined on `has_more: false`; markup (tags stripped, entities decoded)
of the switch, matrix, sessions, close account card and confirm, the
signing-in card and a feed row: no "%", "deposit", "commission", "new
device", "listings come down", "pay out", U+2013/2014/2026; no SMS claim
without `phone_verified`; each switch has its own name; locked switches
are disabled and described.

## Review focus

1. 2FA off still sends the password only. 2. Locked channels can't be
sent off. 3. The feed reaches past page one. 4. The unread badge
refreshes after mark read (`["notifications-unread"]` invalidated).
5. No deletion promise the API doesn't keep.

## Plan review (Fable) - applied

- 1 (must, orchestrator decision): the close-account sheet keeps v1's
  calls; the false promises are dropped and one backed line is added,
  matching M9a: "No new payout runs are scheduled while your account is
  closing. Close it after your last payout." (`cutDuePayoutRuns` cuts
  for active users only). Owner item in `redesign.md`. Applied.
- 5 (must): a locked row says "Always sent by SMS" only with a verified
  phone, else "Verify your phone to get this by SMS"; tested both. Applied.
- 6 (should): "verify first" links to `?tab=business`. Applied.
- 7 (should): the masked number comes from `GET /auth/2fa`
  `masked_destination`, never `profile.phone`; the API gap (an approved
  phone change does not move `two_factor_phone`) is an owner item. Applied.
- 11 (should): each switch has its own accessible name ("Payout sent,
  SMS"); a locked, disabled switch is `aria-describedby` its words;
  markup test. Applied.
- 12 (should): the typed-name confirm and the password inputs are v2
  `Field`s with visible labels; `autoComplete` current-password /
  new-password kept; `canConfirm` true on an empty name, as v1. Applied.
- 13 (should): 2FA off failure (wrong password, 429) keeps the sheet
  open, shows the API's words in the Field error and clears the
  password; no code is ever sent. Applied.
- 14 (should): `passwordReady` needs current >= 1 and new >= 10, source
  commented. Applied.
- 15 (should): "Show more" and the mark buttons are off while
  refetching; `notificationNextPage` undefined on `has_more: false`
  tested. Applied.
- 16 (should): urgent and counts from page one only; the urgent row hides
  once read in the loaded pages. Applied.
- 17 (nit): `kindIcon` has a default for an unknown kind. Applied.
- 18 (should): `P.set*`, `P.nt*` and `SaveBar` importers grepped before
  deleting. Applied (no reader left outside the three replaced files).

## Diff review (Fable) - applied

No musts. All applied:

- 1: `urgentWords` reads "Unread: {title}"; test updated.
- 2: API `lib/notifications.ts` payout category body is "Money has left
  CRAL for your payout account." (no API test held the old string).
- 3: a locked SMS switch reads on only with a verified phone
  (`checked = phoneVerified`); `prefsBody` still sends it on. Tested.
- 4: without a verified phone, unlocked SMS switches are
  `aria-describedby` the verify hint (`m-set-alerts-sms-hint`). Tested.
- 5: the deletion email (`auth/service.ts` `requestAccountDeletion`) says
  what the sweep does and "No new payout runs are scheduled while your
  account is closing"; no "listings deleted" or "still pay out" (no API
  test held the old text).
- 6: `lib/api.ts` skips refresh-and-retry on 401 `invalid_credentials`,
  so a wrong password counts once toward the lockout; unit test in
  `api.test.ts`; recorded in `identity-auth.md` and `merchant-portal.md`.
- 7: the feed keeps page one's counts, unread and urgent in a ref across
  filter changes (the `BookingList` pattern).
- 8: a close-account failure shows inside the sheet (`m-vh__error`,
  `role="alert"`); the sheet stays open.
- 9: `merchant-portal.md` notes Security and Notifications show the
  frame's ErrorState when the profile fails.
- 10: the password hint shows once (the row while closed, the field while
  open).
- 11: `TwoFactorOffForm` is a `<form>`; Enter submits through `turnOff`
  with the button's guards (online, password typed, not busy).
- 12: the urgent banner is `<section aria-label="Unread">`, not
  `role="status"`.
- 13: `FeedRow` shows its action area only for `cta && cta_href` or an
  unread row, matching the link.
- 14: an iPad reads "on a tablet". Tested.
- 15: `seenWords` returns "" for a bad date; the sessions line drops it.
  Tested.
