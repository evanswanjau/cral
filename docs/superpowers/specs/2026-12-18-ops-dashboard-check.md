# Ops dashboard, PR A: CHECK

Date: 2026-12-18. Mode: CHECK. Brief: `2026-12-18-ops-dashboard-build-brief.md`, PR A (fixes 1-6, 8-10).
Branch `feature/portal-dashboard`, uncommitted, worktree `.claude/worktrees/admin-side-menu-6f9011`.

> Covers the PR A layout, which the owner's redesign replaced the same day,
> before anything shipped. Kept as a record; line numbers no longer match.

**Result: FAIL, four misses. Everything else passes.**

## How it was checked

- Looked at the built page in headless Chrome against the admin dev server already running from that worktree (port 5175). I started no server and stopped none.
- I did not sign in. Ops sign-in needs a texted code and I had no way to read it without going around the sign-in, so the page was driven with **mocked answers** for `/admin/auth/me`, `/admin/inbox` and `/admin/dashboard` (intercepted in the browser; the real API was never called).
- So nothing here is measured on the seeded database. The mock is heavier than the seed on purpose: seven queues, long names, money of `12,345,678.50`, 24 runs.
- Widths: 360, 900, 940, 1000, 1024, 1099, 1100, 1160, 1280. States: loaded, loading, dashboard failed, inbox failed, both failed, all empty, nothing assigned, Finance only.
- Ran the two view test files: 31 tests pass. Ran `tsc` on `apps/admin`: no error in any PR A file; 19 errors in other files on the branch (see "Not PR A").
- Not checked: offline (source only), real seeded numbers, keyboard order by hand, lint, the build.

## Per fix

| Fix | Result | Note |
|-----|--------|------|
| 1 Figures table | **Fail** | Reads in full at 360, 1024 and 1280. Money table is cut off at 1100 and 1160, and by 9 px at 900 (miss 1). |
| 2 Needs you | Pass | Rows, order, chips, bands, "Open" pill, total from the API, 40/44 px rows. |
| 3 Change, zeros, chart | **Fail** | Figures pass. Chart text is far under 11 px (miss 2). |
| 4 Grid | **Fail** | Order and breakpoints right. Skeletons are not the loaded height (miss 4). |
| 5 Rows, dates, errors | Pass | Copy exact; one banner, one Try again; halves that loaded stay. |
| 6 Type and targets | **Fail** | Sizes are 24/20/13/12/11 only. Three figure-row links are 32 px at 360 (miss 3). |
| 8 One clock | Pass | Kicker hidden at 1101 and up, shown below. |
| 9 What a figure counts | Pass | Line present at both widths. |
| 10 Colours | Pass | No hex in `Dashboard.tsx`. |

## Misses, ranked

1. **Money figures are cut off at 1100 and 1160 px, and by 9 px at 900.** `Dashboard.tsx:456` splits the figures card into two tables at 1100. Each half is then 252 px (273 at 1160, 314 at 1280); the Money table needs 298 with an eight-figure amount, and the card's `overflow-hidden` (`:139`) hides the rest. At 1100 "This week" shows as `12,345,67`. This is the bug fix 1 was written to remove. The breakpoint is the brief's own, so the build followed it; the result still fails "never cut". Change: split at `min-[1280px]` instead of `min-[1100px]` (`:456, 458, 463, 470` and the chart's `:569`), and wrap each table in `overflow-x-auto` so a longer figure scrolls instead of vanishing.
2. **Chart text renders at about 7 px, 5 px at 1100.** `Dashboard.tsx:589, 596, 599` set `fontSize="11"` inside a 420-unit `viewBox` that is drawn 250 to 300 px wide, so it scales down. "5 Dec", "Today" and the two values are not readable. Change: take the labels out of the scaled SVG (an HTML row under it for "5 Dec" and "Today"; HTML or unscaled text for the values), or draw the SVG at its real width.
3. **Figure-row links are 32 px tall at 360.** `Dashboard.tsx:509`: "Requested" (twice) and "Payouts cut". The brief asks for 44 px under 900. Change: `flex min-h-[44px] items-center min-[900px]:min-h-0` on that link.
4. **Skeletons do not match the loaded cards.** `Dashboard.tsx:160` (220), `:98` (560), `:101` (420), one height at every width. Loaded, on the mock: Needs you 262 at 1280 and 444 at 360; the lists about 1215; figures 515 at 1280 and 865 at 360. On a phone Needs you landing pushes the Due card down. Change: one height per breakpoint, taken from the seeded page (under 1100 and from 1100).

## Room for PR B

- **Chart slot:** fine. Each day is about 18 px wide at 360 and 1280, enough for two bars; height is fixed by the `viewBox`.
- **Due card head:** not enough room. `Card`'s header (`:140`) is one unwrapped row, and "Due in the next 24 hours" already wraps to two lines at 1280 with only the overdue chip. "{p} pickups, {r} returns" will need its own line at every width, not only under 600. Add `flex-wrap` to the header now or accept that PR B changes it.

## Nice to have

- `:429-431` sign-up rows: at 1100 the name breaks one word per line because the note cannot shrink. Put the note on its own line.
- `:363` "Was due 12 Oct" and `:278` the ref break mid-phrase in the narrow column. `whitespace-nowrap` on both.
- `:334` the payout head wraps to three lines at 1100. Same `flex-wrap` as the Due head.
- `:198` the age chip sits beside the label on some rows and under it on others, so rows are 40, 54 and 60 px with no rules between them. Always put it under the label.
- `:274, 314` `line-clamp-2` ends in "…". The brief's fix text allows two lines; its "See it" line says no "…". Owner's reading needed, not a miss.
- `:139` the card shadow is an `rgba()` typed into the page. Not a hex, but not from the theme either.
- Page height at 1280 is 1422 px on the mock (the lists column is 1215). The 900 px line is a target on seeded data, which I could not load.

## Builder's stated choices

- No divider rules in Needs you: accepted.
- Group label in each table's first header cell: accepted; `scope` cells are intact.
- First chart label through `shortDay` against the last bar's day: accepted.
- Per-wrapper skeletons instead of `DashSkeleton`: right idea, wrong heights (miss 4).

## Not PR A, but it will stop the gate

`tsc` on `apps/admin` reports 19 errors, all `Property 'groups' does not exist on type 'OpsMenuView'` and its follow-ons, in `ops-menu.test.ts`, `garage-view.test.ts`, `orders-view.test.ts`, `parts-orders-view.test.ts`, `payouts-view.test.ts`, `people-view.test.ts` and `services-view.test.ts`. They come from the side-menu rework on the same branch.

Screenshots and measurements are outside the repo, in the session scratchpad (`shots` and `shots2`); a reboot may clear them.
