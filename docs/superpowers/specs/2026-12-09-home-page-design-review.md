# Customer home page: design review (2026-12-09)

Review of `/` in `apps/customer` (Phase 7 C1) on `develop` at `77d73c0`.
**Review only. Nothing here is built.** The owner picks what to build.
This replaces an earlier draft of the same file; where that draft was
right its points are kept, and where a measurement disagreed with it,
that is said.

How it was looked at: the local API, the customer app and the approved
preview (`packages/ui`, `#/home`), driven in headless Chrome at 360 x 740
and 1280 x 800. Every hero tab, signed out and signed in, with the launch
switch on and off, plus loading, empty, API-down, the lone-date hint, the
Notify me sheet and keyboard order. Numbers below are measured in the
page (`getBoundingClientRect`, `getComputedStyle`, a layout-shift
observer), not read off a picture. Screenshots are outside the repo, in
the session scratch folder `home-review-shots/`. Limits are in section 7.

## 1. Verdict

The hero is good and close to the preview: a confident headline, a tidy
search card, a tab morph that holds its height. The page around it is
not there yet. On a phone the visitor meets the same six services twice
and two solid blue buttons before the headline, the fields truncate
their own text at 360 px, three of the six tabs leave nothing under the
search, a failed photo shows the browser's broken-image mark, and a
signed-in customer's account menu is cut off at the left edge of the
screen. None of this is hard to fix, and none needs an API change. The
one large item is speed: the headline cannot paint until the JS has run,
and the project's own baseline says 2.5 s is out of reach until it can.

## 2. What works

- The headline. Archivo at wdth 110, weight 700, ink `#1A1F2B`, the
  rolled word in Cruz blue. 37.8 px at 360, 72 px at 1280. It is the
  first thing the eye lands on once it gets there.
- The tab morph holds still. Cars to Trucks to Machinery measured a
  layout shift of 0.0003 or less; the search card stays 258 px tall at
  360 on every tab.
- Values carry across tabs, and a county the new tab has nothing in is
  dropped once its list arrives.
- Loading is skeletons in the cards' shape (316 px against a 350 px
  card); shift when the real cards land is 0.003.
- "Where" offers only counties with something live. No dead searches.
- The Coming soon row (seen live with the switch off) is quiet and
  correct: three 44 px buttons, never links, and the masthead and footer
  drop Towing, Garage and Parts with it. The sheet focuses its field,
  and an empty submit gives a clear inline error with icon and words.
- Touch targets: every tab, "See all", the Coming soon buttons and the
  search button are 44 px or taller.
- Nothing on the page claims trust it cannot back. No badge, tick,
  rating or count. No skew anywhere on hire, which is right.
- "New on CRAL" instead of the preview's "Ready this week" is the honest
  title.

## 3. Problems

### Hierarchy

- **The services are listed twice.** The masthead's `NavTabs` row (Cars,
  Trucks, Machinery, Drivers, Buy a car, Sell your car, and Towing,
  Garage, Parts when launched) sits at y=66-110 at 360 px. The hero's
  `Tabs` (the same six words, with icons) start at y=115. Two sideways
  scrolling rows, 5 px apart, with different behaviour: the top row
  leaves the page, the bottom row changes the form. A visitor cannot
  tell which to use. The preview has one row.
- **Two primary buttons.** "Earn with CRAL" is solid `#0F23A8`, 131 x 44,
  in the masthead. "Search cars" is solid `#0F23A8` 370 px below it. The
  page's one job is the search. The preview's header has the logo and a
  text "Sign in", nothing else.
- **Four doors to the merchant side** for a signed-in customer on a
  phone: the "Earn with CRAL" button, "Sell your car" in the masthead
  row, "Sell your car" in the hero tabs, and "Start selling on CRAL" in
  the account menu.

### Layout

- At 1280 px with every service launched, the cards run into the footer:
  the last price line ends at y=885 and the dark footer starts at y=898.
  The section's bottom padding is 8 px. (The earlier draft reported a
  150 px gap here; measured, it is 13 px.) With the Coming soon row
  present the spacing is fine.
- The hero is white with a blue-50 wash; everything below is on the
  `#FAFBFC` canvas. The preview is white from top to bottom. On desktop
  the seam reads as two pages.
- On Drivers, Buy a car and Sell your car there is nothing under the
  search, so the footer comes straight up under it. At 360 the page goes
  from 2,755 px to 1,566 px in one tap; measured layout shift 0.29.
- "Sell your car" at 360 keeps the 160 px field area for one line of
  text. Two thirds of the card is empty.

### Type

- On-system throughout: Archivo for the headline and section title
  (wdth 106), Instrument Sans for UI, Plex Mono on prices only.
- Card prices in Plex Mono read wide ("KES  6,000"). This is the
  approved v2 card, so it is not drift, only an observation.

### Colour

- Disciplined. Ink, Cruz blue for action, neutrals. The only misuse is
  the second solid blue button.
- The masthead's "Earn with CRAL" has an 8 px radius; the hero button has
  12 px. Two shapes of primary button in one screen.

### Imagery

- Nothing above the fold is a photo, by design, so the first card's
  photo carries the page.
- **A photo that fails shows the browser's broken-image icon and the alt
  text** in the top-left of a grey box ("Caterpillar 320 Excavator").
  `PhotoStrip` has no error handling, and a listing with no photo renders
  an empty grey box. On a patchy connection this is what a real visitor
  gets, and it looks broken, not slow.
- The masthead uses the raster logo at 46 px (its "LIMITED" line is not
  readable at that size); the footer uses a different mark, the red
  skewed rule and a "CRAL" wordmark. Two logos on one page.

### Interaction

- **The row lags the tab.** Switching Cars to Trucks keeps the three
  cars on screen under "Hire a truck" until the trucks arrive, at full
  opacity, while "See all" already points at trucks. On 3G that is
  seconds of the wrong thing under the right headline.
- **Fields cut off their own text at 360 px.** Empty dates read
  "dd/mm/yy"; a picked date reads "12/12/202" with the last digit
  clipped. On Machinery, "Where" reads "Anywhe" and "Machine" reads
  "Any machin". The half-width field is 141 px and the icon, padding and
  chevron take most of it.
- The raw `dd/mm/yyyy` face is the least designed thing in the hero. The
  preview has it too, so this is a weakness of the approved design, not
  drift.
- A lone date shows "Pick both dates to see what's free." under the
  card. It pushes the row down 31 px (shift 0.016) and is not announced
  (no `role="status"`).
- Keyboard: the first tab stop is the logo, then nine masthead links,
  Sign in and Earn with CRAL. Twelve stops before the search. The
  masthead's three controls use the browser's default focus ring; the
  rest of the page uses the v2 2 px blue ring.

### States

- **API unreachable: the page says nothing.** The row hides, "Where" is
  disabled at 70% opacity still reading "Anywhere", "Make" is disabled,
  and there is no line to say why. The search button still works, which
  is good, but a greyed-out first field with no reason is where a
  visitor stops.
- Empty (no listings of that kind): the row hides. Safe, but the page is
  then a headline, a form and the footer.
- Loading, the Coming soon row and the Notify me sheet are right.

### Mobile

- **Signed in, the account menu is cut off.** At 360 px the avatar sits
  at x=167-207 because "Earn with CRAL" is to its right, and the 262 px
  menu hangs from the avatar's right edge, so it starts at x=-55. The
  first 55 px of every row is off screen: "eng Otieno", "cations",
  "ookings", "ocuments". At 1280 it is fine. This is on every page, and
  Home is where a returning customer lands.
- The masthead is 110 px tall at 360 and sticky, so it holds 15% of a
  740 px screen while scrolling. The first card's photo starts at y=618:
  below the fold on a 640 px phone.
- The hero tab row fades at its right edge even when scrolled to the
  end, so "Sell your car" looks cut off when it is the selected tab.

### Speed

- `apps/customer/index.html` ships an empty `<div id="root">`. The LCP
  element is the headline, and it waits for about 113 KB gz of JS to
  download and run. `docs/plans/redesign.md` "Baseline" records LCP
  3.49 s on slow 4G after the font preload (budget 2.5 s), FCP equal to
  LCP, and says what remains needs the first screen in the HTML. That
  matches what the code shows. Not re-measured in this review.
- First-route JS is inside the 150 KB budget (113 KB gz, same source).

### Drift from the preview

| Part | Preview | Live | Verdict |
|---|---|---|---|
| Header | Logo and text "Sign in" | Logo, nine-tab `NavTabs` row, "Sign in", solid "Earn with CRAL" | Drift. R6's masthead was never reconciled with C1's hero tabs on this page. |
| Service rows | One (hero `Tabs`) | Two | Drift. |
| Page background | White throughout | White hero, `#FAFBFC` below | Drift, small. |
| Section title | "Ready this week" | "New on CRAL" | Justified: the catalog cannot back "this week". |
| "Where" | Text, "Town or area" | County select, "Anywhere" | Justified: the API filters by county. |
| Trucks | Load from, Deliver to, date | No date | Justified: truck search takes no date. |
| Machinery | Where, Machine, From | Adds Until | Justified: the search needs a pair. |
| Card photo | Always present | Broken-image mark on failure | Gap: the preview never had to show a failure. |
| Footer | Four quiet links on neutral-50 | Site-wide dark footer | Site-wide, out of scope here. |
| Date field | Raw `dd/mm/yyyy` | Same | Not drift. Weak in both. |

## 4. Top 5 fixes by impact

### Fix 1. One service row and one primary button on Home; a menu that fits

**What changes.** On `/` only, the masthead drops its `NavTabs` row: the
hero tabs are the navigation there. "Earn with CRAL" becomes a text link
in the same style as "Sign in" (neutral-700, 600, 14 px, 44 px tall), on
every page. The account menu is positioned from the viewport's right
edge on a phone, not from the avatar, so it is always fully on screen.
Other pages keep their masthead row.

```
360 px, signed out                    360 px, signed in
[logo]     Earn with CRAL  Sign in    [logo]     Earn with CRAL  (AO)
[car] Cars  [truck] Trucks  [mach]…   …
Hire a car                            +--------------------------+
+--------------------------+          | Achieng Otieno           |
| Where                    |          | +254 700 000 000         |
| ...                      |          | Notifications          2 |
                                      | My bookings              |
1280 px                               +--------------------------+
[logo]                          Earn with CRAL   Sign in
[car] Cars  [truck] Trucks  [mach] Machinery  [driver] Drivers  …
Hire a car
```

**The menu itself (owner, 2026-12-10).** The one service row drops
from six flat tabs to three, in this order:

1. **Buy and sell**: one tab, both. Inside it, two choices: Buy a car,
   Sell your car.
2. **Hire**: Cars, Trucks and Machinery move inside it as choices, each
   keeping its icon (car, truck, machinery).
3. **Drivers**: last, on its own.

```
360 px, Hire picked
[tag] Buy and sell   [car] Hire   [driver] Drivers      <- one row, fits, no scroll
Hire a car
( [car] Cars ) ( [truck] Trucks ) ( [mach] Machinery )   <- choices inside Hire
+--------------------------+
| Where ...                |

360 px, Buy and sell picked
[tag] Buy and sell   [car] Hire   [driver] Drivers
Buy a car
( [tag] Buy a car ) ( [key] Sell your car )
+--------------------------+
| Make ...   Budget ...    |
```

- Three tabs fit a 360 px row, so the row stops scrolling and the
  right-edge fade goes.
- The headline still rolls: "Buy a car", "Sell your car", "Hire a car",
  "Hire a truck", "Hire a machine", "Hire a driver". A choice inside a
  tab morphs the fields exactly as a tab does today.
- The choices are v2 `Chip`s (single select, 44 px tall), round, never
  skewed.
- Which tab is picked on first load is not set by this order. Until the
  owner says otherwise it stays Hire, with Cars picked ("I immediately
  want to hire", 2026-11-26), so the first frame in Fix 2 is unchanged.
- The masthead row on other pages follows the same order and grouping.
- Not seen in the preview yet. The preview's Home changes first and the
  owner looks at it before the app follows (approach B).

**Files.** `apps/customer/src/components/site/Masthead.tsx`,
`header-tabs.ts`, `AccountMenu.tsx`, `apps/customer/src/index.css`
(`.cral-mast`); `apps/customer/src/lib/home-search.ts` (`HOME_ORDER`,
`HOME_SERVICES` become three tabs with choices),
`apps/customer/src/pages/Home.tsx`; `packages/ui/preview/screens/Home.tsx`;
`docs/decisions/customer-portal.md` (the masthead and Home lines).
**Type.** Design only.
**Risk.** Launched towing, garage and parts have no hero tab, so on Home
they would be reachable from the footer only (owner call 3). The
masthead height changes between Home and other pages; `--cral-mast-h` is
already published from a `ResizeObserver`, so sticky blocks follow.
**Measure.** At 360: masthead 110 px to 66 px; the hero tabs move from
y=115 to y=71 and the first card photo from y=618 to y=574. One element
with a solid `#0F23A8` background above the fold. The menu's left edge
is 8 px or more at 360. Tab stops before the search: 12 to 3.

### Fix 2. Paint the hero before the JS arrives

**What changes.** The build writes the signed-out first frame of the
Cars tab into `index.html`'s `#root` for `/` only: masthead, tab row,
"Hire a car", the search card with its three empty fields and the
button, and three card skeletons. Its CSS is already in the
render-blocking entry stylesheet. React then renders over it. R4 already
writes per-route HTML at build time, so the step has a home.

```
<div id="root">   (static, from the build)
  [logo]                 Earn with CRAL  Sign in
  Cars  Trucks  Machinery  Drivers  Buy a car  Sell your car
  Hire a car
  [ Where: Anywhere v ] [ From ] [ Until ]   [ Search cars ]
  [skeleton] [skeleton] [skeleton]
</div>
```

**Files.** `apps/customer/vite.config.ts`, `apps/customer/index.html`,
`apps/customer/src/main.tsx`, `apps/customer/src/pages/Home.tsx` (the
first frame must be renderable without data),
`docs/plans/redesign.md` "Baseline".
**Type.** Design and build. No data, no API.
**Risk.** The static frame and React's first render must match to the
pixel or the page flashes. The static frame is always signed out; a
returning customer's avatar swaps in afterwards, so reserve its 40 px.
Fields in the static frame are not usable until the JS runs: keep them
looking ready but do not let a tap do nothing for long (the JS is
113 KB; on slow 4G that is about a second after paint).
**Measure.** The Baseline method in `redesign.md`: LCP on slow 4G, median
of three, before and after. Target under 2.5 s. Layout shift on load
stays under 0.01.

### Fix 3. Fields that fit a 360 px phone and read as a booking

**What changes.** The v2 `DateField` gets a face: "Add date" when empty,
"Sat 12 Dec" when set, over the phone's own picker (no calendar library,
no weight). In a half-width field the leading icon is dropped so the
text has room. Machinery's type field offers "Any type". Because the
preview is the source of truth, the preview's Home changes first and the
owner looks at it before the app follows.

```
360 px, Cars                       360 px, Machinery
Where                              Where           Machine
[pin  Anywhere               v]    [Anywhere   v]  [Any type   v]
From            Until              From            Until
[Add date    ]  [Add date    ]     [Sat 12 Dec ]   [Add date   ]
[        Search cars          ]    [     Search machinery      ]
```

**Files.** `packages/ui/src/v2/Field.tsx`, `packages/ui/src/v2/v2.css`,
`packages/ui/preview/screens/Home.tsx`,
`apps/customer/src/pages/Home.tsx`. `/hire` and the booking pages use
the same `DateField` and gain with it.
**Type.** Design only (a v2 component).
**Risk.** A face over a native input must still open the picker on tap
on Android Chrome and iOS Safari, and must keep the label and value for
screen readers. Test on a real phone before it ships.
**Measure.** At 360, no field's text is wider than its box on any tab
(`scrollWidth <= clientWidth`). No "dd/mm" anywhere on the page.

### Fix 4. A row that follows the tab, and never the wrong one

**What changes.**
- Changing tab swaps the row to skeletons at once; the old cards never
  sit under the new headline.
- Buy a car gets "New for sale": the three newest sale listings, from
  the endpoint `/buy` already uses. A boosted car keeps its skew, the
  one angled thing on the page.
- Drivers: owner call 4. Until decided, no row.
- Sell your car: no row, and the card shrinks to its content.
- The section keeps its height while it loads, and the area under the
  hero never collapses to nothing: where a tab has no row, the Coming
  soon row or the footer follows after normal section spacing.
- With no listings of a kind, one line instead of a hidden row.

```
Hire a truck                       Buy a car
[search card]                      [search card]
New on CRAL            See all     New for sale           See all
[skel] [skel] [skel]               [card] [card] [card]

No trucks listed yet.   See cars
```

**Files.** `apps/customer/src/pages/Home.tsx`, `home.css`,
`apps/customer/src/lib/sales-api.ts` (read only), the sale card props
`/buy` uses.
**Type.** Design only. The Buy row is client work on an existing
endpoint.
**Risk.** The Buy row adds one request on that tab only. Sale cards must
show no hire unit ("/ day").
**Measure.** Layout shift on any tab change under 0.05 (0.29 today on
Drivers). On a delayed trucks response, zero car titles under "Hire a
truck".

### Fix 5. A designed photo fallback on cards

**What changes.** In the v2 `PhotoStrip`, a photo that is missing or
fails shows a neutral-100 panel with the listing kind's icon centred in
neutral-400. No browser mark, no visible alt text; the alt stays for
screen readers. While a photo loads, the same panel without the icon.

```
+---------------------------+
|                           |
|         [car icon]        |
|                           |
+---------------------------+
Toyota RAV4 2020
Nairobi
```

**Files.** `packages/ui/src/v2/PhotoStrip.tsx`, `ListingCard.tsx`,
`v2.css`, the preview's components page. Home, `/hire`, `/buy` and the
detail pages all gain.
**Type.** Design only (a v2 component).
**Risk.** The icon must not read as a trust or status mark: neutral
only, no tick, no colour.
**Measure.** Block the photo requests: no card shows a broken-image mark
or alt text at 360 or 1280.

## 5. Smaller notes

- API unreachable: keep "Where" enabled with "Anywhere" only, and put
  one quiet line under the card: "Can't load places right now. You can
  still search."
- Keep the page white under the hero, as the preview does, or decide
  the grey canvas on purpose and write it down.
- Give the listing section 32 px of bottom padding so cards never touch
  the footer when the Coming soon row is absent.
- Put the lone-date hint inside the card's held space and give it
  `role="status"`, so it neither moves the row nor goes unannounced.
- Give the masthead's logo link, "Sign in" and "Earn with CRAL" the v2
  focus ring.
- Stop the tab row's right-edge fade once the row is scrolled to its
  end.
- "List it in the merchant portal. Same login." uses an internal name.
  A person selling one car does not know what a merchant portal is.
- The page title reads "Cral - Cruz Ride Auto Limited"; everywhere else
  the name is "CRAL".
- "New on CRAL" can show three of the same vehicle when one owner lists
  a fleet in one go (seen locally: three identical Isuzu FRR cards).
  Worth one card per owner in this row, later.
- The masthead is built from inline hex values, not v2 classes. When it
  is next touched, move it onto v2.

## 6. Owner calls

1. On Home only, may the masthead drop its row of service links, since
   the hero tabs already list them?
2. May "Earn with CRAL" become a plain text link on every page, so the
   search is the only solid blue button?
3. Once towing, garage and parts launch, should they join Home's hero
   tabs, or be reached from the footer and other pages only?
4. Under the Drivers tab, do you want three drivers shown (photos of
   people, sorted as `/drivers` sorts them), or nothing?
5. Is a build step that writes Home's first screen into the HTML
   acceptable, to bring first paint under 2.5 s?
6. Which is the brand mark inside the product: the raster logo in the
   masthead, or the "CRAL" mark in the footer?
7. What should the Sell tab call the merchant portal for someone selling
   one car?
8. **Decided 2026-12-10:** the menu is Buy and sell (together), then
   Hire (Cars, Trucks, Machinery inside it, icons kept), then Drivers
   (Fix 1). Still open: which tab is picked when the page opens; this
   review assumes Hire, with Cars.

## 7. What could not be checked, and why

- **A real signed-in session.** The local database has no demo customer
  and none was created. The signed-in view was produced by answering
  `GET /me` inside the test browser only; nothing was written anywhere.
  The masthead and menu layout are real; the account data is not.
- **Real photos.** Local listing photos return nothing, so every card
  showed the failure state. How the row looks with photos was judged
  from the preview only.
- **LCP and bundle size.** Not re-measured. Figures are from
  `docs/plans/redesign.md` "Baseline" (2026-12-07). No production build
  was run in this shared checkout.
- **A real Android phone.** Date and select fields were seen in desktop
  Chrome's phone emulation. Android Chrome and iOS Safari draw an empty
  date input differently; the truncation needs a look on a device.
- **The preview at exactly 360 px.** Its phone frame is fixed at 390 px.
- **Screen readers.** Roles and focus order were read from the page;
  nothing was listened to.
- **Production data.** Local data only; the local launch default was
  flipped by environment variable for one API run and nothing was saved.
