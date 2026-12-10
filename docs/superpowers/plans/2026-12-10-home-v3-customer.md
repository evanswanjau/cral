# Home v3 in the customer app: build brief

Design: `docs/superpowers/specs/2026-12-10-home-general-design.md` (v3),
approved by the owner on screen 2026-12-10. Source: the preview's
`packages/ui/preview/screens/Home.tsx`. Client only: no API change.

## Scope

- `/` becomes the general front door. It replaces C1's search-first Home.
- Masthead, every page: Buy and sell, Hire (Cars, Trucks, Machinery),
  Drivers, each with an icon, then any launched service. "Earn with CRAL"
  is a text link. On a phone Home drops the menu row; other pages keep it.
- Review fixes taken (`2026-12-09-home-page-design-review.md`): fix 1
  (one row, one blue button, account menu on screen at 360 px), fix 5
  (photo fallback, in the v2 `PhotoStrip`). Fix 4 (layout shift) goes with
  the tabs. The "Can't load places" state goes too: "any county" always
  works.
- Not taken: fix 2 (first screen in the HTML; owner call 5 is open) and
  fix 3 (date fields; Home has none now).

## Where each piece gets its data

| Piece | Source |
|---|---|
| Sentence, county list | `/catalog/counties?group=`, driver counties, sale facets. Default "any county". |
| Sentence, destination | `/hire?type=&county=`, `/drivers?county=`, `/buy?county=`, the merchant sign-up |
| New on CRAL | newest four from the catalog and from sale listings, merged by date |
| Near you | `/catalog/counties`, six busiest; hidden when there are none |
| Coming soon | the launch switch. A launched service becomes a plain link there. |

## Where v3's words or layout change, and why

- "Pay through CRAL" starts "When you hire,": a car buyer pays the seller
  directly (`car-sales.md`). "How do I pay?" says "For a hire" for the
  same reason.
- A sample listing keeps its Sample tag beside "For hire" or "For sale".
- The filters show only when there is something of both kinds.
- "Garages and parts shops" is a link once the launch switch opens either.
- Desktop: the sentence is 28 px (the preview's 32 px wraps "any county"),
  the headline eases from 72 px on a narrower screen, and the hero's two
  halves line up at the top, so a sentence that wraps doesn't move the
  photos.

## Defaults for the owner to confirm

1. The sentence opens on "hire a car in any county".
2. Once launched, towing, garage and parts are reached on Home's phone
   view from the row near the bottom and the footer.
3. Home's search description no longer says "Pay by M-Pesa".
