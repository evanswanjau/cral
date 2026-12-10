# O2e - the remaining Review queues in the Ops Inbox

> Built natively by the build session (Opus). The shipper runs the gate.
> From the O2e plan draft and its plan review (15 items, all applied),
> with the orchestrator's decisions on top. Part of
> `2026-12-10-o2-review.md`; builds on `2026-12-10-o1-inbox.md`.

**Goal:** three new Inbox queues, contract first, no migration, no
change to any decision, payload or money rule.

| key | who (= the list route's guard) | waiting rule (= the list's default view) | oldest | opens |
|---|---|---|---|---|
| `sale_reports` | `admin_reviewer` + `sales` | `sale_listing_reports.status = 'open'` | `created_at` | `/sales/reports` |
| `sale_disputes` | `admin_reviewer` + `sales` | `sale_records.status = 'disputed'` (`counts.disputed`) | `coalesce(disputed_at, created_at)` | `/sales/disputes` |
| `parts_reports` | `admin_reviewer` + `parts` | `parts_product_reports.status = 'open'` | `created_at` | `/parts/reports` |

All three count toward `total`. Menu order: `sales, sale_reports,
sale_disputes, parts, parts_reports`; group `review`; access objects equal
to the `/sales` and `/parts` menu links.

## Orchestrator decisions

- Build the three queues.
- Viewings and parts reviews: **not built, owner to confirm**. Nothing
  waits on Ops (reviews go live on submit; a viewing waits on the seller).
  Recorded as an owner item in `admin-ops.md` and `redesign.md`; the
  original promise is kept and marked, not deleted.

## What changed

- `openapi/admin-inbox.yaml`: 3 enum keys, `maxItems` 15, a bullet per key
  (who, waiting rule, oldest, each report counts, in total).
- API: `SALE_REPORT_STATUSES` / `PARTS_REPORT_STATUSES` maps read by the
  list rows, the list total and the new counts (`countOpenSaleReports`,
  `countOpenPartsReports`); `countDisputedSaleRecords` beside
  `adminListRecords`. `admin-inbox/service.ts` wires them in `COUNTERS`.
- `packages/types/src/ops-access.ts`: keys and `INBOX_QUEUES` rows.
- Admin: `Reports.tsx` (sales, parts) and `Disputes.tsx` also invalidate
  `INBOX_QUERY_KEY` after a decision and on a re-read failure.

## Tests

- API `admin-inbox.test.ts`: the reviewer key list updated; per-role cases
  (reviewer `sales` / `parts` / `vehicles` / `renters`; support, finance
  and a sales agent holding `sales` and `parts` get none); a `sales` +
  `parts` reviewer's total is the sum of its five rows; closed rows (older)
  are never the oldest, a dispute's oldest is not its `created_at`; no
  report words or `S-` ref in the payload; parity in `settled()` reads
  (reports: count = list total and oldest = first row; disputes: count =
  `counts.disputed`); each page's endpoint defaults to its waiting view.
  Seeds: two listings for disputes (one non-dismissed record per listing),
  paused listing and product; `afterAll` deletes listings and products
  before outlets, categories and merchants.
- Admin: `ops-menu.test.ts` maps a sub-page to its parent link (first
  segment, `/parts-orders` stays itself) against a literal list of
  sub-routes; `inbox-view.test.ts` routes, order across old and new keys,
  and role scoping.

## Not done here

- The disputes list order (`created_at` desc) is unchanged; recorded in
  `car-sales.md`. "Show more" on reports stays an owner item.
- The sale-records `Idempotency-Key` API PR stays queued after O2e.
