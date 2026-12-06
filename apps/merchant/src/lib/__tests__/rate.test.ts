import { describe, expect, it } from "vitest";
import { grossFromNet, netFromGross } from "../../components/onboarding/RateField.js";

/**
 * The rate field's take-home <-> list price conversion (review finding
 * #16). The merchant types what they want to take home; the hirer is
 * charged the gross. A drift here quotes a take-home CRAL won't pay.
 */
describe("RateField conversions", () => {
  it("never pays out less than the take-home typed, for any whole-shilling rate", () => {
    for (let net = 100; net <= 50_000; net += 137) {
      const gross = grossFromNet(net);
      expect(netFromGross(gross)).toBeGreaterThanOrEqual(net);
      expect(netFromGross(gross) - net).toBeLessThanOrEqual(1);
    }
  });
  it("is zero for nothing typed", () => {
    expect(grossFromNet(0)).toBe(0);
    expect(netFromGross(0)).toBe(0);
  });
});
