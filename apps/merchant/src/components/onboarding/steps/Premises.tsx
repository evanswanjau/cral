import { NoFleetStep } from "./NoFleetStep.js";

/**
 * Step 3 for a merchant who only offers garage services or spare parts
 * (Phase 4 GS1, Phase 5 PT1). There's no vehicle to add here: premises
 * are added from the portal at `/premises/new`, which is where submitting
 * lands them, the same way the driving-only step works.
 *
 * On v2 since Phase 7 M10b ("It takes a few minutes" dropped: no time is
 * measured). Two photos and a visit before taking requests are the M6a
 * premises rules. Not from a canvas: v2 tokens.
 */
export function Premises({ onBack, onContinue }: { onBack: () => void; onContinue: () => void }): JSX.Element {
  return (
    <NoFleetStep
      title="Your premises"
      lede="You add your garage or parts shop straight after you submit. You can add each branch on its own."
      needsTitle="For each garage or parts shop"
      needs={["Name on site", "Address and county", "Opening hours", "Services you do", "2 or more photos"]}
      note="Someone from CRAL visits each one before it can take requests. A garage or parts dealer with no premises does not get listed."
      other="Have a vehicle to list as well?"
      onBack={onBack}
      onContinue={onContinue}
    />
  );
}
