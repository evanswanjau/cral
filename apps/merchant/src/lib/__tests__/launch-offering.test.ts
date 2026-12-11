import { describe, expect, it } from "vitest";
import { premisesVisibility, type PremisesFacts } from "../launch-offering.js";

const NONE: PremisesFacts = { outletCount: 0, hasPartsShop: false, garageOnly: false, pickedGarage: false, pickedParts: false };
const ON = { garage: true, parts: true };
const OFF = { garage: false, parts: false };

describe("premisesVisibility (R2 launch switch)", () => {
  it("shows a sign-up pick while its service is on, and hides it while off", () => {
    expect(premisesVisibility({ ...NONE, pickedGarage: true }, ON).showPremises).toBe(true);
    expect(premisesVisibility({ ...NONE, pickedGarage: true }, OFF).showPremises).toBe(false);
    expect(premisesVisibility({ ...NONE, pickedParts: true }, ON)).toEqual({ showPremises: true, showProducts: true, garageOnly: false });
    expect(premisesVisibility({ ...NONE, pickedParts: true }, OFF)).toEqual({ showPremises: false, showProducts: false, garageOnly: false });
  });

  it("keeps real premises and a real parts shop whatever the switch says", () => {
    const facts = { ...NONE, outletCount: 2, hasPartsShop: true, garageOnly: true };
    expect(premisesVisibility(facts, OFF)).toEqual({ showPremises: true, showProducts: true, garageOnly: true });
  });

  it("lets a parts-only sign-up reach Premises while garage is off and parts is on", () => {
    const facts = { ...NONE, garageOnly: true, pickedParts: true };
    expect(premisesVisibility(facts, { garage: false, parts: true })).toEqual({ showPremises: true, showProducts: true, garageOnly: true });
  });

  it("hides a garage-only sign-up with nothing behind it while garage is off, and drops garage_only for the menu", () => {
    const facts = { ...NONE, garageOnly: true, pickedGarage: true };
    expect(premisesVisibility(facts, { garage: false, parts: true })).toEqual({ showPremises: false, showProducts: false, garageOnly: false });
  });

  it("treats garage_only with no pick on this device as either kind", () => {
    const facts = { ...NONE, garageOnly: true };
    expect(premisesVisibility(facts, { garage: false, parts: true }).showPremises).toBe(true);
    expect(premisesVisibility(facts, { garage: true, parts: false }).showPremises).toBe(true);
    expect(premisesVisibility(facts, OFF).showPremises).toBe(false);
  });
});
