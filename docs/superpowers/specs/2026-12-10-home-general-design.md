# Customer home page: the general front door (design, 2026-12-10)

Status: **v3 approved by the owner, on screen, 2026-12-10.** It is in the
`packages/ui` preview (`#/home`). `apps/customer` follows it:
`docs/superpowers/plans/2026-12-10-home-v3-customer.md`. The v1 and v2 sections below are
history. The preview uses sample listings and contact details.

## Why

On 2026-12-10 the owner asked for something different. When the site
opens, Home should be its own page: it introduces CRAL and links to every
other page. It should not open straight into the hire search.

This replaces the C1 direction for `/` ("the hero stays a search", spec
2026-12-06 section 5.1, and the 2026-11-26 call). The hire search does not
go away: it moves to the pages it serves (see "Where the search goes").

The review [2026-12-09-home-page-design-review.md](./2026-12-09-home-page-design-review.md)
still applies, except for the parts listed in "What this changes in the
review".

**Mock:** `home-mock/index.html` in the session notes folder (outside the
repo), seen at 360 px and 1280 px. The mock is static HTML on the v2
token values, with the fonts self-hosted. Its photos are the customer
app's own `src/assets`. Its listing row is sample data and is labelled
as such. The mock is not product code.

## v3 (2026-12-10): the recommended direction

The owner asked for:

- everything a visitor needs to know;
- calls to action for merchants too;
- some short paragraphs;
- no payment method named, since more are coming. The page says "pay"
  or "pay through CRAL", never M-Pesa.

Mock: `home-mock/v3.html` (v2 and v1 are linked from its top bar).

Order, top to bottom:

1. **Hero.**
   - The headline "Everything a vehicle **needs.**"
   - A two-line paragraph: "Hire a car, a truck, a machine or a driver.
     Buy a car, or sell yours. Every owner is checked, and every price is
     agreed before you pay."
   - The sentence search: "I want to [hire] [a car] in [Nairobi]".
   - Three jump links in the menu order: Buy and sell, Hire, Drivers.
   - On desktop, a photo collage beside it.
2. **Buy and sell.** Each service section has a kicker, a headline, a
   short paragraph, its own links and a photo, alternating sides on
   desktop.
   - Headline: "Your next car, or a buyer for this one."
   - Two boxes, each with a link:
     - Buying, linking to "Browse cars for sale".
     - Selling, linking to "Sell your car".
3. **Hire.** "The right vehicle for the job." Three rows (Cars, Trucks,
   Machinery), each with its icon and one line.
4. **Drivers.** "Someone you can trust behind the wheel."
   - "Find a driver" button.
   - "Drive for a living? Get booked on CRAL" for the merchant side.
5. **New on CRAL.** All, For hire and For sale filters; ref plates.
6. **Why CRAL.**
   - Four points: Checked first, Price agreed up front, Pay through CRAL
     ("No cash in hand. You pay CRAL, and CRAL pays the owner."), People
     to talk to.
   - Then "How a booking goes" as the road: Pick, The owner says yes,
     Pay, Hand over with a code.
7. **For business: "Earn with CRAL."** A dark band with a paragraph and
   three points:
   - your own dashboard;
   - paid out on a schedule;
   - sign up, add what you offer, we check it, you go live.

   Two calls to action: "Start earning" and "Sign in to your business".
   Four doors:
   - Rent out your vehicles
   - Drive for hire
   - Sell cars
   - Garages and parts shops: "Opening soon", not a link
8. **Find a vehicle near you.** County chips.
9. **Good to know.** Five short questions:
   - how to pay
   - who the owners are
   - a car with a driver
   - how buying works
   - can I list

   No fee, deposit, cancellation or claims detail; "All questions" links
   to Help.
10. **Coming soon.** Garage, Parts, Towing with Notify me.
11. **Final band: "Ready when you are."** "Find a vehicle" and "Earn with
    CRAL".
12. **Help line,** then the footer.

**Owner, 2026-12-10, on v3:**

- The menu items carry their icons:
  - Buy and sell: tag, in Cruz blue.
  - Hire: car, in Cruz blue.
  - Drivers: driver, in Cruz blue.
  - The Hire dropdown's chevron stays grey.
- The listing ref (`H-…`, `S-…`) is not shown on Home cards.
- In its place, each card has one facts line from fields the API
  already returns:
  - **Hire, car or van:** seats · gearbox · Self-drive or With driver
    (`seats`, `transmission`, `chauffeured`).
  - **Hire, truck:** payload, from `payload_kg`.
  - **Hire, machinery:** machine type, from `machine_type`.
  - **For sale:** km · gearbox · fuel (`mileage_km`, `transmission`,
    `fuel`).
- Price stays below the facts: "/ day" for hire (or "Price by quote"),
  the asking price for sale.

**Claims check.** Every claim on the page is something the product
does:

- Ops reviews merchants, drivers, vehicles and sale listings.
- Prices are shown before payment.
- Payment goes through CRAL, and merchants get payout runs.
- Handover uses codes.
- The team is in Nairobi.

Owner calls for v3:

- The headlines' words.
- "No haggling at the gate."
- "CRAL brings the customers."
- Whether the FAQ answers are close enough to the terms.

## v2 (2026-12-10, after "we can do more and better")

The owner asked for more. v2 is the recommended direction; v1 below is
kept for comparison. Mock: `home-mock/v2.html` (v1: `index.html`).

What v2 adds, top to bottom:

1. **The sentence search.** Under the headline sits "I want to [hire] [a
   car] in [Nairobi]", followed by a button whose words follow the
   choice.
   - The choices, by verb:

     | I want to | Objects | Place | Button |
     |---|---|---|---|
     | hire | a car, a truck, a machine, a driver | yes | "Show cars", "Get truck quotes", "Show machinery", "Find drivers" |
     | buy | a car | yes | "See cars for sale" |
     | sell | my car | hidden | "List my car" |

   - It is a general front door and an instant search in one line: "I
     immediately want to hire" stays one tap away.
   - Each choice is a native `select` styled as underlined blue words, so
     it is light, works on every Android phone and is read properly by
     screen readers.
   - The place list is the counties with something live (the API
     already serves them).
   - The headline is static ("Everything a vehicle **needs.**"), so the
     first screen can still ship as HTML.
2. **Bento doors on desktop.** Buy and sell is a large photo tile and Hire
   and Drivers are stacked tiles, all with full-bleed photos, white
   titles on a dark gradient, and white chip links. Menu order is kept.
   On a phone they stay compact rows with a thumbnail, so no large photo
   competes for first paint.
3. **New on CRAL with filters and plates.**
   - The row filters by All, For hire or For sale, on the client.
   - Each card shows its real listing ref (`H-…`, `S-…`) as the v2 plate:
     a Kenyan-feeling touch that is a styled ref, not a trust mark.
   - A "For hire" or "For sale" pill sits on the photo.
4. **How CRAL works as the booking road.**
   - The stops are Pick, Agree the price, Pay by M-Pesa, Hand over with a
     code.
   - The road runs across the page on desktop and down it on a phone.
   - A small car drives along it as you scroll, using CSS scroll-driven
     animation. Phones without support show it parked. It is off for
     reduced motion.
5. **"Find a car near you."** County chips for the counties with live
   listings, busiest first. There are no counts. The links go to
   `/hire?county=…`. This is useful for people and for search engines.
6. **Earn with CRAL as two doors.** "Own a car, truck or machine?" and
   "Drive for a living?" sit on the blue band, both leading to the
   merchant sign-up.
7. **A help line** before the footer: "Questions? Talk to us.", with the
   real phone, email and Help.

Extra owner calls for v2:

- The sentence's words.
- The plates on cards.
- The scroll-driven car on the road. Android Chrome supports it; Safari
  shows it parked.

## The page, top to bottom (v1)

### 1. Masthead (every page)

- **Desktop:** logo, then the menu in the owner's order:
  - **Buy and sell**
  - **Hire**, which opens Cars, Trucks and Machinery, each with its icon
  - **Drivers**

  On the right, "Earn with CRAL" and "Sign in", both as text links. No
  solid button in the header.
- **Phone:** logo, "Earn with CRAL", "Sign in" in one 60 px row. On Home
  there is no menu row, because the three doors below are the menu.
  Other pages keep a menu row with the same three items, which fit 360 px
  without scrolling.

### 2. Hero

```
Everything a vehicle needs.
Hire a car, a truck, machinery or a driver.
Buy or sell a car. One place, paid by M-Pesa.
                                   [photo collage, desktop only]
```

- **Headline:** Archivo 700, wdth 110, ink. 72 px on desktop;
  `clamp(38px, 11vw, 48px)` on a phone, which fits two lines at 360.
- **The one playful touch:** the blue word rolls every 2.6 s, through
  vehicle, car, truck, machine and back to vehicle. It uses the existing
  v2 `RollText`.
  - The first frame is always "vehicle", so the page can be static HTML.
  - The roll is off for reduced motion and while the tab is hidden.
  - Screen readers hear "vehicle" only.
- **Desktop collage:** three of the app's own photos (Land Cruiser, Isuzu
  truck, excavator). They show the range at a glance.
  - Hidden on a phone, so no image competes with the headline for first
    paint on a phone.

### 3. Three doors (the menu, in the menu's order)

| Door | One line | Links inside |
|---|---|---|
| **Buy and sell** | Find your next car, or sell the one you have. | Buy a car (tag icon) · Sell your car (key icon) |
| **Hire** | Cars, trucks and machinery from owners CRAL has checked. | Cars · Trucks · Machinery (their own icons) |
| **Drivers** | A checked driver for your car, by the day or the trip. | Find a driver (driver icon) |

- **Desktop:** three equal cards, each with a 16:9 photo on top, title,
  line and round chip links. The whole card links to the main page; the
  chips go deeper.
- **Phone:** stacked cards, each with an 88 px photo beside the title.
  Buy and sell is fully above a 640 px fold, and Hire's title shows below
  it.
- Hover lifts a card 2 px (180 ms). Chips tint blue-50. Every link is
  44 px tall.
- **Where the links go:**
  - Buy a car: `/buy`
  - Sell your car: `sellYourCarHref()`
  - Hire: `/hire`
  - Cars, Trucks, Machinery: `/hire?type=cars|trucks|machinery`
  - Drivers and Find a driver: `/drivers`

### 4. New on CRAL

- **Contents:** the four newest live listings of any kind, mixed. A small
  uppercase "For hire" or "For sale" label goes above each title. Prices
  use the existing rules: hire shows "/ day" and the unit, sale shows the
  price only.
- **Layout:** four columns on desktop. On a phone, a sideways row that
  snaps, with the next card peeking.
- **Boosted sale cars** keep their skew, the only angled thing on the
  page.
- **Empty or error:** the row hides. Nothing is invented.

### 5. How CRAL works

| | | |
|---|---|---|
| 1 | Pick | Every owner and driver is checked by CRAL first. |
| 2 | Agree the price | You see it before you book. |
| 3 | Pay by M-Pesa | Through CRAL, on your phone. |

Beside it, the app's handover photo (`keyhandoff.jpg`).

- Every line is a fact the product backs:
  - merchant and driver review by Ops
  - the price shown before booking
  - M-Pesa through CRAL
- No fee, deposit, cancellation or claims detail: that stays in the
  terms.

### 6. Coming soon

One quiet row: Garage, Parts, Towing, each followed by "Notify me". This
is the existing `ComingSoonRow` and `NotifySheet`, driven by the launch
switch. A launched service drops out of the row and joins the footer and
masthead as it does today.

### 7. Earn with CRAL band

A full-width Cruz blue band. The headline is "Earn with CRAL", the line
is "List your car, truck or machine, or drive for hire.", and a white
button reads "Start earning", linking to `merchantLandingUrl()`.

This band is now the page's one merchant door. It replaces the
masthead's solid button.

### 8. Footer

The site-wide footer stays as it is.

## Rules kept

- **Copy:** English only, short. No terms detail.
- **No fabricated trust:** no counts, ratings, "X happy customers" or
  ticks. The words "checked by CRAL" stay plain text, never a badge.
- **Colours and fonts:** only from `tokens.ts` and `v2.css`: ink, Cruz
  blue and its ramp, neutrals. Red appears nowhere, and no skew except a
  boosted sale card.
- **Fonts** are self-hosted. No Google Fonts CDN.
- **Launch switch:** Garage, Parts and Towing stay "Coming soon" while
  it has them off.

## Speed (LCP budget 2.5 s on slow 4G)

The general page makes the budget easier, not harder.

- **Nothing above the fold on a phone needs data.** That covers the
  headline, lead and three doors. So the whole first screen can be
  written into `index.html` at build time (the review's Fix 2), and it
  paints with the CSS and the preloaded Archivo, before any JS.
- **The LCP element stays the headline text** on a phone.
- **Door photos on a phone** are 88 px thumbnails. Ship them as about
  176 px WebP (a few KB each) with `fetchpriority="low"`, so they don't
  take bandwidth from the font.
- **The desktop collage and door photos** are larger. They need
  responsive `srcset` and `width`/`height` attributes so nothing shifts.
  The budget is measured on mobile; check desktop LCP too.
- **The listing row and the how-it-works photo** are below the fold, so
  they load lazily.
- **Home's JS shrinks:** the morphing search and its county queries leave
  Home.
- **Measure** before and after with the Baseline method in
  `docs/plans/redesign.md`.

## Where the search goes

- **`/hire`** gets the C1 morphing search at its top. The Cars, Trucks
  and Machinery choices are the type chips it already has, each keeping
  its icon. "Where", the dates and truck routes keep C1's rules
  (`lib/home-search.ts` moves with it).
- **`/buy` and `/drivers`** keep their own filters.

So "I immediately want to hire" is one tap away: the Hire door or a Cars
chip. Owner call 1 asks whether that is enough.

## What this changes in the 2026-12-09 review

| Review item | Now |
|---|---|
| Fix 1 (one service row on Home; menu order) | The menu order stands, and is used in the masthead and the doors. On Home the menu row is replaced by the doors, not by hero tabs. |
| Fix 2 (paint the hero from HTML) | Stands, and is simpler: the first screen has no data. |
| Fix 3 (date fields) | Moves with the search to `/hire`. Still wanted. |
| Fix 4 (row follows the tab) | Gone from Home: there are no tabs. "New on CRAL" is one mixed row. |
| Fix 5 (photo fallback) | Stands: cards everywhere. |
| Smaller notes | All stand, except the Sell-tab wording note: the Sell tab leaves Home. |

## Files a build would touch (for sizing, not a plan)

- **Customer pages:**
  - `apps/customer/src/pages/Home.tsx`
  - `home.css`
  - `pages/hire/*` (the search moves there)
  - `lib/home-search.ts` (moves)
- **Customer shell:**
  - `components/site/Masthead.tsx`
  - `header-tabs.ts`
  - `components/home/ComingSoonRow.tsx` (reused)
- **Shared and build:**
  - `packages/ui/preview/screens/Home.tsx`: the preview changes first,
    and the owner approves it there (approach B)
  - `apps/customer/vite.config.ts` and `index.html` (static first screen)
- **Decisions:**
  - `docs/decisions/customer-portal.md` (Home line)
  - `docs/decisions/design.md` (if the new Home becomes the preview's)
  - `docs/superpowers/specs/2026-12-06-cral-redesign-design.md` 5.1
    (marked superseded for `/`)
- **Data:** the "New on CRAL" mixed row needs the newest hire listings
  and the newest sale listings. Both endpoints exist with
  `sort: "newest"`, so it is two small requests merged on the client.
  One mixed endpoint would be an API change, and it is not needed.

## Owner calls

1. **The search leaves Home.** Is the Hire door plus `/hire` with the
   search at its top close enough to "I immediately want to hire"? The
   alternative is a single compact search under the doors, which costs
   JS and fold space.
2. **The headline:** "Everything a vehicle needs." with the rolling
   word. Or keep the footer's line, "One place for everything a vehicle
   needs in Kenya." (longer, and it doesn't roll).
3. **People photos:** the Drivers door and How CRAL works use stock
   photos of people already in the app's assets. They carry no name or
   rating, so they make no claim, but a visitor may read them as real
   CRAL drivers. Keep them, or use vehicle photos only?
4. **The Earn band in Cruz blue:** is a second strong blue block (after
   the doors) welcome at the bottom, or should it be neutral?
5. **New on CRAL mixes hire and sale.** Is one row right, or two rows
   ("New for hire", "New for sale")? Two rows is more scroll on a phone.
