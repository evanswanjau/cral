import { NoFleetStep } from "./NoFleetStep.js";

/**
 * Step 3 for a merchant who only offers driving. There's no vehicle to
 * add here: drivers (the merchant included) are added from the portal at
 * `/drivers/new`, which is where submitting lands them.
 *
 * On v2 since Phase 7 M10b ("It takes a few minutes per driver" dropped:
 * no time is measured). Hirers never see a driver's ID, KRA PIN, licence
 * number or phone (`modules/catalog/drivers.ts`); papers are checked
 * before a driver can be booked (M4). Not from a canvas: v2 tokens.
 */
export function Drivers({ onBack, onContinue }: { onBack: () => void; onContinue: () => void }): JSX.Element {
  return (
    <NoFleetStep
      title="Your drivers"
      lede="You add yourself, or the drivers who work for you, straight after you submit. You can add more at any time."
      needsTitle="Each driver needs"
      needs={["Driving licence, current", "National ID", "KRA PIN"]}
      note="Hirers see a driver's name, never the ID, KRA PIN, licence number or phone. We check every driver's papers before they can be booked."
      other="Have a vehicle to list as well?"
      onBack={onBack}
      onContinue={onContinue}
    />
  );
}
