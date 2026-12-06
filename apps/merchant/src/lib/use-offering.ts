import { useQuery } from "@tanstack/react-query";
import { loadDraftFromServer } from "./onboarding-draft.js";
import { useVehicleList } from "./vehicles-api.js";
import { useDriverList } from "./drivers-api.js";
import { useOutletList } from "./outlets-api.js";
import { useSaleListingList } from "./sales-api.js";
import { offersSelling, pickedOffers } from "./onboarding-offer.js";
import { useLaunch } from "./launch.js";
import { premisesVisibility } from "./launch-offering.js";
import { useProductCounts } from "./parts-products-api.js";
import { FLEET_WORDS, fleetKind, isDriverOnly, type FleetWord, type OfferingInput } from "../components/portal/nav-sections.js";

export type Offering = OfferingInput & {
  /** No vehicles and drivers only: hide everything about vehicles. */
  driverOnly: boolean;
  /** How this merchant's fleet is named: vehicles, trucks or machines. */
  fleet: FleetWord;
  /** Drivers on the account (any status). */
  driverCount: number;
  /** Premises sent back or turned down. */
  premisesActionCount: number;
  /** Sale listings sent back or turned down. */
  saleActionCount: number;
  /** Products sent back, turned down or out of stock (PT4). */
  productActionCount: number;
  /** Has a garage (not only a parts shop), or picked garage while launched (R6 tabs). */
  showGarage: boolean;
  /** Every query the offering reads has landed: the tab order is safe to draw (R6). */
  ready: boolean;
};

/**
 * What the merchant offers, from queries the portal shell already runs
 * (the vehicle and driver lists and the ["onboarding"] draft), so it costs no new
 * request. See `components/portal/nav-sections.ts`.
 */
export function useOffering(): Offering {
  const draftQ = useQuery({ queryKey: ["onboarding"], queryFn: loadDraftFromServer });
  const vehiclesQ = useVehicleList("all");
  const driversQ = useDriverList();
  const outletsQ = useOutletList();
  const salesQ = useSaleListingList();
  const { data: draft } = draftQ;
  const { data: vehicles } = vehiclesQ;
  const { data: drivers } = driversQ;
  const { data: outlets } = outletsQ;
  const { data: sales } = salesQ;
  const launch = useLaunch();
  const hasPartsShop = (outlets?.data ?? []).some((o) => o.kind === "parts");
  const picked = pickedOffers();
  // Garage and parts picks count only while the launch switch has that
  // service on (R2); real premises and parts shops always count.
  const premises = premisesVisibility(
    {
      outletCount: outlets?.counts.all ?? 0,
      hasPartsShop,
      garageOnly: draft?.garageOnly ?? false,
      pickedGarage: picked.includes("garage"),
      pickedParts: picked.includes("parts"),
    },
    launch,
  );
  const showProducts = premises.showProducts;
  const { data: products } = useProductCounts(showProducts);
  const garageOnly = premises.garageOnly;
  const sellsOnly = draft?.sellsOnly ?? false;
  const input: OfferingInput = {
    vehicleCount: vehicles?.counts.all ?? 0,
    vehicleTypes: vehicles?.data.map((v) => v.type) ?? [],
    allTypesKnown: Boolean(vehicles) && !vehicles?.has_more,
    driversOnly: draft?.driversOnly ?? false,
    garageOnly,
    showPremises: premises.showPremises,
    sellsOnly,
    showSales: (sales?.counts.all ?? 0) > 0 || offersSelling(sellsOnly),
    showProducts,
  };
  return {
    ...input,
    driverOnly: isDriverOnly(input),
    fleet: FLEET_WORDS[fleetKind(input)],
    driverCount: drivers?.counts.all ?? 0,
    premisesActionCount: outlets?.counts.needs_action ?? 0,
    // Listings sent back, plus viewing requests waiting for an answer (CS3c).
    saleActionCount: (sales?.counts.needs_action ?? 0) + (sales?.counts.viewings_waiting ?? 0),
    productActionCount: (products?.counts.needs_action ?? 0) + (products?.counts.out_of_stock ?? 0),
    showGarage:
      (outlets?.data ?? []).some((o) => o.kind !== "parts") ||
      (picked.includes("garage") && launch.garage) ||
      (premises.showPremises && !showProducts),
    // Landed means answered or failed: a failed list must not hold the
    // tabs at Today and More for good.
    ready: [draftQ, vehiclesQ, driversQ, outletsQ, salesQ].every((q) => q.status !== "pending"),
  };
}
