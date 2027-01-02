# Shipping and deploying

Read before changing branches, the gate, the agents, the VPS scripts or
the Vercel project. Why it works this way:
[`docs/prompts/working-cheaply.md`](../prompts/working-cheaply.md).

## Environments

| Environment | URL(s) | Runs | Deploys |
|-------------|--------|------|---------|
| Production | `cral.co.ke`, `merchant.`, `admin.`, `api.cral.co.ke` | VPS `cral@46.202.128.68`, `/srv/cral`, `origin/main`, API on 4100 (`cral-api`) | `~/redeploy.sh`, started by the `release` agent when the owner says so |
| Dev | `dev.cral.co.ke`, `dev.merchant.`, `dev.admin.`, `dev.api.cral.co.ke` | same VPS, `/srv/cral-dev`, `origin/develop`, API on 4200 (`cral-api-dev`), database `cral_dev`, Redis db 1, sandbox Daraja; the portals are static builds served by nginx (`cral-dev-customer`, `cral-dev-merchant`, `cral-dev-admin`), `dev.admin` proxies `/api/` to 4200 like production | automatically, within ~2 minutes of a merge to `develop` |

- One box, shared with other apps: nginx vhosts, the API as a native
  systemd unit, Postgres and Redis in the project's own Docker containers.
  Nothing here may touch the other apps.
- The dev API replaced a Railway deployment on 2026-09-24 (Railway ran out
  of credit). Railway is not used.
- `DEPLOY.md` predates the VPS and is flagged stale at its top; this file
  and the scripts on the box are the truth.

## Who plans, reviews and builds (2026-12-06)

- **Fable** (`claude-fable-5-2`) reviews design docs, phase plans and each
  PR's plan before it is built, and the finished diff before hand-off.
- **Opus 5.5** (`claude-opus-5-5`) writes the plans and builds every PR,
  one per fresh session, and may use sub-agents.
- **`shipper`** (Haiku) still runs the gate, commits, pushes and merges.

## Branches

- **Feature PRs branch off `develop` and merge into `develop`.** `develop`
  is the staging branch: it deploys the dev API and the customer demo.
- **`main` is production.** It only moves by a `develop -> main` release
  PR, which the `release` agent opens when the owner says "ship phase N".
- New env keys go into `/srv/cral/.env` (and `/srv/cral-dev/.env`) before
  the release that needs them.
- `LAUNCH_SERVICES_DEFAULT` (Phase 7 R2): `on` in `/srv/cral-dev/.env`
  (dev runs `NODE_ENV=production`, so it would otherwise start with
  garage, parts and towing closed); unset in `/srv/cral/.env`, so
  production starts closed until the owner flips each in Ops.
- `HIRE_PAYMENT_REQUIRED_DEFAULT` (hire safety HS3): `on` in
  `/srv/cral-dev/.env`, for the same reason; unset in `/srv/cral/.env`, so
  production starts with "Require payment" off until the owner turns it on
  (`bookings-payouts.md`).

## How a PR ships

1. The build session (Opus for design-heavy PRs and anything later PRs
   build on; Sonnet for mechanical PRs against a written spec, owner's
   call 2026-11-18; the build prompt names the model) finishes the code, the roadmap status and the
   matching decisions file, then hands off to the **`shipper` agent**
   (`.claude/agents/shipper.md`, Haiku) **in the background** with the
   branch name, commit message and PR summary. Build sessions never run
   `tsc`, `eslint`, the tests or the build themselves.
2. `shipper` stages the allowed paths, runs **`npm run gate`**, commits,
   pushes, opens the PR to `develop` and merges it. On failure it returns
   only the failing lines; the build session fixes them and hands off
   again.
3. The VPS deploys `develop` by itself (below). Nobody waits on it.
4. At the end of a phase the owner says "ship phase N" and the
   **`release` agent** (`.claude/agents/release.md`, Haiku) merges
   `develop -> main` and starts `~/redeploy.sh` detached. Asked for
   "status" later, it reads `~/deploy-prod.log`. The owner then checks the
   three production sites in a browser.

**No AI attribution** in commits or PRs (owner's call, 2026-09-22): no
`Co-Authored-By` trailer, no "Generated with Claude Code" line. This
overrides any default the harness supplies.

## The gate

CI (GitHub Actions) is billing-locked: a red check means zero steps ran,
not a failure. **The local gate is the only safety net.**

- `npm run gate` (`tools/gate.mjs`, plain Node) runs, stopping at the
  first failure: `node tools/check-links.mjs --strict` (every in-app link
  against its app's router, UI7), `npm run typecheck`, `npm run lint`,
  `npm run test` for apps/api, apps/merchant, apps/admin and apps/customer
  (admin and customer since R6: their shell rules are pure and tested),
  `npm run build`. Output is captured. A pass
  prints one line per step and `gate passed`; a failure prints the step
  and only the useful lines (tsc `error TS`, eslint problems, vitest `FAIL`
  and assertion lines, at most 40), saves the full log to
  `.git/gate-last.log`, and exits 1.
- Before the tests it checks Postgres and Redis are reachable on the
  `.env` ports and prints the `docker compose -f infra/docker-compose.yml
  up -d` command if not. With no `node_modules/.bin` it says "run npm ci".
  A linked worktree has no `.env`; the gate prints the `cp` from the main
  checkout.
- `--skip-tests` / `--skip-build` are for quick local runs and record
  nothing.
- **Checked once per PR.** On a full pass the gate writes the **tree** it
  tested (the index, i.e. what the next commit contains) to
  `.git/gate-passed` - a tree, not a commit sha, so the commit that
  `shipper` makes after the gate still matches. It skips the record when
  tracked files have unstaged edits (then it didn't test what will be
  committed).
- `.githooks/pre-push` compares each pushed commit's tree with that record:
  a match prints `gate already passed on <sha>` and exits 0; otherwise it
  runs the gate and blocks the push on failure. A hand-made push is still
  checked. Don't bypass it with `--no-verify`.
- The root `"prepare"` script (`tools/install-hooks.mjs`) sets
  `core.hooksPath .githooks` on `npm install`/`npm ci`, and does nothing
  where there's no git checkout (Vercel).
- `.gitattributes` keeps `*.sh` and `.githooks/*` LF: a CRLF checkout on
  Windows would break them.

## Dev auto-deploy

`~/auto-deploy-dev.sh` on the VPS (tracked copy:
`infra/vps/auto-deploy-dev.sh`), run from the `cral` user's crontab every
2 minutes (`*/2 * * * *`). It takes a `flock`, fetches `origin/develop` in
`/srv/cral-dev`, and only when the sha differs from the last one attempted
(`~/.deploy-dev.last`) runs `~/redeploy-dev.sh`, appending to
`~/deploy-dev.log` and writing `<sha> ok|failed <UTC time>` to
`~/deploy-dev.status`.

- A sha is attempted once; a failed deploy isn't retried every tick. The
  next merge tries again, or run `~/redeploy-dev.sh` by hand.
- It never changes `~/redeploy-dev.sh` or `~/redeploy.sh`, and never
  touches production.
- Works unattended because the box's GitHub deploy key needs no agent and
  `sudo systemctl restart cral-api-dev` is passwordless for `cral`.
- Check it: `ssh cral@46.202.128.68 'cat ~/deploy-dev.status'`.
- `~/redeploy-dev.sh` (tracked copy: `infra/vps/redeploy-dev.sh`): fetch,
  reset to `origin/develop`, `npm ci`, build the API and the three portals
  (each into `dist-next`), migrate `cral_dev`, restart `cral-api-dev`,
  health check, then swap every `dist-next` in. A failed build leaves the
  last good sites in place.
- Installed 2026-12-12. Before that the docs said dev deployed itself but
  nothing on the box did it; `/srv/cral-dev` sat at #139 for a week.
- The dev sites send `X-Robots-Tag: noindex` and a `Disallow: /`
  `robots.txt`: demo data lives there. One certificate,
  `--cert-name dev.cral.co.ke`, covers all three (certbot renews it).

## Production deploy

`~/redeploy.sh`: fetch, reset to `origin/main`, `npm ci`, build the API and
the three portals with their production `VITE_*` URLs, **back up the
database** (`~/cral-backup.sh`), migrate, restart `cral-api`, health
check. Every deploy migrates, so it backs up first, under `set -e`: a
failed backup stops the deploy before the schema changes. A nightly
backup also runs from cron (01:00 UTC).

## Share previews (Phase 7 R4)

A shared listing link shows a title, a description and a photo, and the
marketing pages carry their own head tags, without running the app
(`openapi/share.yaml`, `docs/plans/redesign.md` R4).

- **Listing links.** `GET /share/{kind}/{id}` on the API returns the
  customer app's built `index.html` with its `<!-- cral:head -->` block
  filled from the listing (`apps/api/src/routes/share.ts`). Every value is
  HTML-escaped. Anything that is not a live public listing (unknown,
  paused, hidden, deleted, sample, fee-overdue seller, wrong sub-site)
  gets the file unchanged with `200`.
- **How the API finds the built file, per deploy.** It reads
  `CUSTOMER_INDEX_HTML`, else `<repo>/apps/customer/dist/index.html`
  found from its own location, so on the box it is
  `/srv/cral/apps/customer/dist/index.html`, the file `~/redeploy.sh`
  just built. It re-reads the file whenever its mtime or size changes, so
  the hashed asset names are always the current build's. The path is
  logged once ("share: reading the customer shell"). If it can't read the
  file it answers `503`, and nginx serves the static shell instead.
- **Dev:** the dev API reads `/srv/cral-dev/apps/customer/dist/index.html`,
  the build `~/redeploy-dev.sh` swaps in.
- **Marketing pages.** `npm run build -w apps/customer` writes Home's tags
  into `dist/index.html` (no canonical: it is every route's fallback) and a
  copy per page, `dist/how-it-works.html`, `dist/about.html` and so on
  (`vite.config.ts`, copy in `apps/customer/src/lib/seo-pages.ts`).
- **Vercel gets no previews.** `apps/customer/vercel.json` sends every
  path to `/index.html`, so `app-cral.vercel.app` keeps the plain shell.
  It is being retired (below); no work goes into it.
- **Merchant pages (2027-01-02).** `npm run build -w apps/merchant` writes
  `dist/join/drivers.html` with its own title, description and 1200x630
  image (`apps/merchant/src/lib/share-pages.ts`; add a route there for
  another page). The card's source and render script are in
  `docs/brand/share-cards/`; keep the JPEG under 300 KB. Until the
  `merchant.cral.co.ke` server block's `location /` reads
  `try_files $uri $uri.html /index.html;`, the link gets the general tags
  in `index.html`, with no image.
- **Photos:** `og:image` is the listing's first photo at its original
  size (`PUBLIC_API_URL` + the photo path). WhatsApp may skip very large
  images; a resized preview image is not built (open item).

**Owner step (production, not done by any session):** in the
`cral.co.ke` server block, before the existing `location /`. Check the
`root` matches where the build is served, and set
`CUSTOMER_INDEX_HTML` in `/srv/cral/.env` if nginx serves a copy
somewhere else. Then `sudo nginx -t && sudo systemctl reload nginx`.

The listing locations match exact id patterns only, so `/cars/search`,
`/cars/:id/book` and `/trucks/:id/request` stay on the static app:

```nginx
location ~ "^/(?<share_kind>cars|trucks|machinery)/(?<share_id>veh_[0-9A-HJKMNP-TV-Z]{26})$" {
    include /etc/nginx/snippets/cral-share.conf;
}
location ~ "^/(?<share_kind>drivers)/(?<share_id>drv_[0-9A-HJKMNP-TV-Z]{26})$" {
    include /etc/nginx/snippets/cral-share.conf;
}
location ~ "^/(?<share_kind>buy)/(?<share_id>sal_[0-9A-HJKMNP-TV-Z]{26})$" {
    include /etc/nginx/snippets/cral-share.conf;
}
location @cral_shell {
    try_files /index.html =404;
}
# Marketing pages: their own static HTML, then the app's fallback.
location / {
    try_files $uri $uri.html /index.html;
    # Page HTML (index.html, about.html, ...) names hashed assets that
    # change every deploy. Hashed files under /assets/ may keep a long
    # cache in their own location block.
    add_header Cache-Control "no-cache";
}
```

`/etc/nginx/snippets/cral-share.conf`:

```nginx
# With variables, proxy_pass drops the query string: the route reads none.
proxy_pass http://127.0.0.1:4100/share/$share_kind/$share_id;
proxy_set_header Host $host;
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
proxy_set_header X-Forwarded-Proto $scheme;
proxy_connect_timeout 1s;
proxy_read_timeout 3s;
# API down, slow or without a build: the plain static shell, as a 200.
proxy_intercept_errors on;
error_page 500 502 503 504 =200 @cral_shell;
```

While `~/redeploy.sh` rebuilds the customer app, Vite empties `dist`
first, so for those seconds listing links (like every static route
today) can 404. Building to a temp dir and swapping would close that; not
done here.

Merge the `location /` into the existing one (keep its other
settings; change `try_files` and add the `Cache-Control` line). Check after reload:
`curl -s https://cral.co.ke/cars/<a live veh_ id> | grep og:title`, and
`curl -s -o /dev/null -w '%{http_code}' https://cral.co.ke/cars/search`
is `200` from the static app.

## Vercel (customer demo) - being retired

**Replaced by `dev.cral.co.ke` (2026-12-12).** The dev API's
`CORS_ORIGINS` is the three `dev.` portals plus `https://app-cral.vercel.app`
until the Vercel projects (`app-cral`, `cral-merchant`, `cral-admin`) are
deleted; the owner deletes them, then drop that origin. The rest of this
section is history.

**Retired by the one-login change (2026-12-05, `identity-auth.md`).** The
session is now a cookie on the API's host; `app-cral.vercel.app` is a
different site from `dev.api.cral.co.ke`, so the browser won't send it and
nobody can stay signed in there. The replacement is `dev-app.cral.co.ke`
on the VPS (same site as the dev API). Owner steps: DNS for `dev-app`,
an nginx vhost serving the `develop` build of `apps/customer` built with
`VITE_API_URL=https://dev.api.cral.co.ke`, then set the dev API's
`CORS_ORIGINS` to `https://dev-app.cral.co.ke` and delete the Vercel
project. Production's `CORS_ORIGINS` must list `https://cral.co.ke`,
`https://merchant.cral.co.ke` and `https://admin.cral.co.ke` exactly
(cookie writes are refused from any other origin). Until then, the notes
below describe the old setup.


- A real, git-triggered, source-based build: Root Directory
  `apps/customer`, **"Include files outside the Root Directory" on**
  (`sourceFilesOutsideRootDirectory: true`), Install
  `cd ../.. && npm ci`, Build `cd ../.. && npm run build -w apps/customer`,
  Output `dist`. All four set explicitly, not auto-detected: npm
  workspaces pull `@cral/types`/`@cral/ui` from the monorepo root.
- Branch Tracking (Project -> Settings -> Environments -> Production) is
  **`develop`**; it is set in the dashboard only (not reachable through
  the REST API or CLI).
- **If `app-cral.vercel.app` 404s**, check Branch Tracking is still
  `develop` and the four build settings are still explicit. An auto-linked
  `main` with auto-detected settings once promoted an empty build over the
  good one.
- `apps/customer/vercel.json` is one SPA rewrite (`/(.*) -> /index.html`).
  `apps/customer/deploy-vercel.sh` (prebuilt deploy) is a manual fallback
  only.
- (History) the dev API's `CORS_ORIGINS` was `https://app-cral.vercel.app` only.
