# Services (towing today)

Read before touching towing, `service_requests`, or adding a service
vertical. "Services" is a deliberate owner's call (2026-09-23) beyond the
older delivery plan; the queue for what comes next is
`docs/plans/verticals-roadmap.md`.

- **Towing and recovery is CRAL-run dispatch, not a hire booking.** No
  merchant, no vehicle, no `computeBookingPricing`: its own table
  (`service_requests`, `svc_`), because "per km or subject to discussion"
  has no fixed price at request time. Contracts
  `openapi/customer-services.yaml` + `openapi/admin-services.yaml`;
  modules `modules/service-requests/` (renter) and
  `modules/admin-service-requests/` (Ops: `admin_support` or
  `admin_reviewer`, the `services` queue).
- **v1 is lead capture, not transactional.** A renter picks
  `mechanical_breakdown` or `accident` and says where they are; an admin
  quotes by hand - a figure, or no `amount_cents` for "subject to
  discussion" (a real state, distinct from "not yet quoted"); the renter
  accepts or cancels. No payment rail and **no computed per-km fare**:
  there's no GPS/routing input to back one, and inventing one repeats the
  fabricated-badge mistake.
- **Ops is emailed whenever it has to act**: a new request, an accepted
  quote ("dispatch") and a cancel after quoting, via `emailDispatch`,
  which escapes the renter's text. The renter isn't notified of their own
  accept. The Ops queue's default "Open" view is `requested` + `quoted` +
  `accepted` (an accepted job most needs someone).
- **Every state change is conditional on the state that was checked**
  (`service-requests/service.ts#transition`, `WHERE id AND status`); the
  loser of a race gets 409 `service_request_changed`.
- `contact_phone` is normalised to E.164 (`lib/identifier.ts#normalizePhone`,
  422 `invalid_phone`); `POST /services/towing` is limited to 5 an hour
  per renter, since each one emails dispatch.
- Customer UI `/towing` (`pages/towing/TowingHome.tsx`, UI3), its own
  public sub-site: the request form is open to visitors, kept in
  `sessionStorage` through sign-in and sent on return (the POST still
  needs an account), with CRAL's phone number for the urgent case and a
  signed-in renter's requests below. `/services/towing` redirects there
  forever, because the quote email's "View request" button pointed at it;
  the email now links `/towing` (still a hardcoded production host). Ops UI
  `pages/services/`, list-and-file idiom; on v2 since Phase 7 O3a2
  (2026-12-10): quote, decline and complete ask first in a sheet (client
  only, same bodies, still no `Idempotency-Key`), the quote sheet shows
  the cents sent or "Subject to discussion", and the quote panel shows
  only once a quote was sent (`quoted_at`), never as paid
  (`docs/decisions/admin-ops.md`).

- **On v2 (Phase 7 C7c, 2026-12-07).** `/towing` has a plain head and the
  request form on top (no hero photo), as `/garage`; same draft key and
  sign-in round trip, per-field errors, one request per tap, and a failed
  send re-reads the list. Your requests show status as a badge plus words,
  the quote as CRAL sent it (a figure or "Price agreed on the call"; never
  a computed fare), and Accept asks first. Words in `lib/towing-status.ts`,
  tested. No API or rule change; `/towing` stays behind the launch switch.

## Launch switch (Phase 7 R2, 2026-12-06)

Owner agreed the switch (spec `docs/superpowers/specs/2026-12-06-cral-redesign-design.md`
section 6). Garage, parts and towing are live, fully built, on local and
dev; on production each is "Coming soon" until the owner launches it.

- **One flag per service** in `platform_settings` `launch.services`,
  `{ garage, parts, towing }` booleans (`lib/launch.ts`). A missing row or
  key falls back to `LAUNCH_SERVICES_DEFAULT=on|off`, else **off when
  `NODE_ENV=production`**, on otherwise. The dev VPS also runs
  `NODE_ENV=production`, so `/srv/cral-dev/.env` needs
  `LAUNCH_SERVICES_DEFAULT=on` (or flip it in dev Ops); production leaves
  it unset.
- **Read through a ~30 s in-memory cache**, cleared on write in the
  process that wrote it; other processes see a flip within ~30 s. Public
  `GET /launch` (`openapi/launch.yaml`) is `no-store`.
- **Off closes only the public browse and create routes**, with the same
  404 an unknown route gets (`middleware/require-launched.ts`, mounted per
  route, first): `POST /me/garage-requests`; `GET /parts/products`,
  `/parts/products/:id`, `/parts/products/:id/reviews`,
  `POST /me/parts-requests`, `/me/checkouts/preview`, `/me/checkouts`;
  `POST /services/towing`. Routers stay mounted. **Never gate** anything
  serving an existing request, order or checkout (read, pay, accept,
  confirm, cancel, problem, review), product photos, product reports,
  `/catalog/*`, `/me/cars`, `/merchant/*`, `/admin/*` or a payment
  callback. `routes/__tests__/launch.test.ts` pins this.
- **Sitemap** drops `/towing`, `/garage`, `/parts` while each is off.
- **Flipping it**: Ops Settings -> Services, `admin_super` only (there is
  no separate owner role), `PUT /admin/settings/launch`
  (`openapi/admin-settings.yaml`), audited in the same transaction
  (`settings.launch_services_updated`). No deploy needed.
- **Customer**: `lib/launch.ts#useServices` turns an off service into a
  "coming" entry (no tab, door or footer link); `LaunchGate` shows
  `pages/ComingSoon.tsx` on `/towing`, `/garage`, `/parts*` and `/cart`.
  Coming soon still lists a signed-in customer's own tow and garage
  requests (the quote email links `/towing`). Their request and order
  pages, `/my-parts`, `/parts-orders*` and `/checkout` are never gated.
  Until `GET /launch` answers, the last answer this browser saw is used,
  else off: the site never advertises a service it can't confirm.
- **Merchant**: garage and parts aren't offered in onboarding step 1, on
  the landing page or at `/join/garages`, `/join/parts` while off. The
  menu keeps Premises/Products/jobs/orders for a merchant with real
  premises or a parts shop; a sign-up pick with nothing behind it shows
  only while its service is on (`lib/launch-offering.ts`).
- **Before the first production deploy with this**, the owner lists open
  garage and parts orders and towing requests on production: they keep
  working, but the owner should know they exist.

## Notify me (Phase 7 R3, 2026-12-06)

- **`launch_interest` (`lin_`)**: a phone number (E.164) or email
  (lowercased) left on a switched-off service's Coming soon page, one row
  per contact per service (unique key), with `consent_version` from
  `@cral/types#LAUNCH_CONSENT` (the form renders the same constant's
  text, "We'll message you once when it launches").
- **Public, and tells nobody anything**: `POST /launch/interest` answers
  `202 {}` for new, duplicate and opted-out contacts alike, and stores
  nothing once the service is live. 60 an hour per IP (Kenyan carriers
  share addresses). No public route returns a count. Sign-ups and
  opt-outs are audited (`actorType: "system"`) with no contact in the
  audit row.
- **Opt-out**: every message ends with `<CUSTOMER_APP_URL>/stop/<token>`
  (16 random base32 characters). The page asks for one tap (a link
  scanner can't opt anyone out). `POST /launch/interest/opt-out` always
  answers 204 and stops that contact for every service.
- **Launch-day send, once**: `admin_super`, Idempotency-Key, only while
  the service is live (read uncached). One transaction locks and claims
  every waiting contact (`notified_at`, `notified_run_id`), creates a
  Comms run per channel (SMS for phones, email for emails, audience
  `launch_<service>`) and audits each run (`launch_interest.sent`). The
  job (`jobs/launch-interest-send.ts`) gets only the run id and text,
  reads its contacts from the database, skips any that opted out since,
  and claims each contact (`sent_at`, only if still empty) before sending,
  so a rerun never repeats a message; a failed send clears the claim.
  If the queue refuses the job (or Redis doesn't answer in 5 s) the API
  answers 503 `send_not_started`
  and the run stays "sending" with its contacts claimed: a developer
  starts it (no Ops resend yet).
- **SMS length**: body up to 230 characters, so "CRAL: <body> Stop: <link>"
  stays within 2 SMS in plain letters. Nothing enforces plain letters: an
  emoji or accent makes it longer. The Comms SMS spend counts a launch
  run's full text (prefix and link), not only the body.
- **Opted out stays out**: signing up again after an opt-out answers the
  same 202 and does not undo the opt-out.
- **Open (owner call)**: how long contacts are kept after the launch
  message or an opt-out. Nothing deletes them yet.
