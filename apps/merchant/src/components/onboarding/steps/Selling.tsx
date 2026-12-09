import { NoFleetStep } from "./NoFleetStep.js";

/**
 * Step 3 for a merchant who only sells cars (Phase 6 CS1). There's no
 * vehicle to add here: each car is a sale listing added in the portal at
 * `/sales/new`, which is where submitting lands them, the same way the
 * premises step works.
 *
 * On v2 since Phase 7 M10b. Dropped: "It takes a few minutes per car"
 * (not measured) and "Listing is free" (Ops can set a `listing_fee`; the
 * Fees page says it). The logbook check is the Ops sale review
 * (`20261125090000_sale_review`, a human compares the logbook); 4 photos
 * is `MIN_SALE_PHOTOS`. Not from a canvas: v2 tokens.
 */
export function Selling({ onBack, onContinue }: { onBack: () => void; onContinue: () => void }): JSX.Element {
  return (
    <NoFleetStep
      title="Cars for sale"
      lede="You list each car straight after you submit."
      needsTitle="For each car"
      needs={["Make, model and year", "Mileage", "Asking price", "Logbook", "4 or more photos"]}
      note="CRAL checks each listing against its logbook before buyers see it. You and the buyer agree the price and pay each other directly."
      other="Have a vehicle to hire out as well?"
      onBack={onBack}
      onContinue={onContinue}
    />
  );
}
