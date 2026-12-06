/**
 * Which premises items a merchant sees while garage or parts may be
 * switched off (R2, `lib/launch.ts`). Pure, so it is unit-tested.
 *
 * - Real premises or a real parts shop always show: a merchant with jobs
 *   or orders in flight keeps reaching them.
 * - A sign-up pick with nothing behind it yet shows only while that
 *   service is open. `garage_only` stands for "premises only" (garage or
 *   parts, `onboarding-offer.ts`); with no pick on this device to say
 *   which, it shows while either is open.
 */

export interface PremisesFacts {
  outletCount: number;
  hasPartsShop: boolean;
  /** The server's `garage_only`. */
  garageOnly: boolean;
  /** Picked on this device at sign-up. */
  pickedGarage: boolean;
  pickedParts: boolean;
}

export interface PremisesVisibility {
  showPremises: boolean;
  showProducts: boolean;
  /** `garage_only` as the menu should treat it: false when nothing premises-wise is visible. */
  garageOnly: boolean;
}

export function premisesVisibility(f: PremisesFacts, launch: { garage: boolean; parts: boolean }): PremisesVisibility {
  const kindUnknown = f.garageOnly && !f.pickedGarage && !f.pickedParts;
  const pickOpen =
    (f.pickedGarage && launch.garage) || (f.pickedParts && launch.parts) || (kindUnknown && (launch.garage || launch.parts));
  const showPremises = f.outletCount > 0 || pickOpen;
  return {
    showPremises,
    showProducts: f.hasPartsShop || (f.pickedParts && launch.parts),
    garageOnly: f.garageOnly && showPremises,
  };
}
