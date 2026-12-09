import { COMMISSION_PERCENT, commissionOn } from "@cral/types";
import { describe, expect, it } from "vitest";
import * as OldRateField from "../../components/onboarding/RateField.js";
import * as NewRateField from "../../components/form/RateField.js";
import { grossFromNet, netFromGross, rateDigits, rateSplit } from "../rate-view.js";

/**
 * Phase 7 M10a2: the rate field's sums moved to `rateSplit`. Display
 * only (the API prices every booking), but a preview that disagrees with
 * the invoice is broken in its own way, so the new sums are pinned equal
 * to the ones each screen used before: RateField's list-mode fee
 * (`Math.round(gross * PCT / 100)`), its net mode, and the
 * `commissionOn` split onboarding's Earnings and the price sheet used.
 */

describe("rateSplit", () => {
  it("list mode: the fee is RateField's old Math.round(gross * PCT / 100), for every whole shilling to 200,000", () => {
    for (let gross = 0; gross <= 200_000; gross++) {
      const s = rateSplit(gross, "list");
      const oldFee = Math.round((gross * COMMISSION_PERCENT) / 100);
      if (s.fee !== oldFee || s.net !== netFromGross(gross) || s.gross !== gross) {
        throw new Error(`list ${gross}: ${JSON.stringify(s)} vs fee ${oldFee}`);
      }
    }
  });

  it("list mode: the same split as Earnings and the price sheet (rate - commissionOn(rate))", () => {
    for (let rate = 0; rate <= 200_000; rate += 3) {
      const s = rateSplit(rate, "list");
      expect(s.fee).toBe(commissionOn(rate));
      expect(s.net).toBe(rate - commissionOn(rate));
    }
  });

  it("net mode: RateField's old sums (hirer pays grossFromNet(net), fee the difference)", () => {
    for (let net = 0; net <= 100_000; net += 7) {
      const s = rateSplit(net, "net");
      expect(s).toEqual({ gross: grossFromNet(net), fee: grossFromNet(net) - net, net });
    }
  });

  it("pins on literal values", () => {
    expect(rateSplit(8500, "list")).toEqual({ gross: 8500, fee: 850, net: 7650 });
    expect(rateSplit(5, "list")).toEqual({ gross: 5, fee: 1, net: 4 });
    expect(rateSplit(0, "list")).toEqual({ gross: 0, fee: 0, net: 0 });
    expect(rateSplit(8000, "net")).toEqual({ gross: 8889, fee: 889, net: 8000 });
    expect(rateSplit(0, "net")).toEqual({ gross: 0, fee: 0, net: 0 });
  });

  it("rateDigits reads a typed amount as whole shillings, 0 when empty", () => {
    expect(rateDigits("KES 8,500")).toBe(8500);
    expect(rateDigits("")).toBe(0);
    expect(rateDigits("abc")).toBe(0);
  });

  it("the old onboarding path re-exports the moved RateField and the same conversions", () => {
    expect(OldRateField.RateField).toBe(NewRateField.RateField);
    expect(OldRateField.grossFromNet).toBe(grossFromNet);
    expect(OldRateField.netFromGross).toBe(netFromGross);
    // No percentage export reaches a view any more.
    expect(Object.keys(OldRateField)).not.toContain("COMMISSION_PCT");
  });
});
