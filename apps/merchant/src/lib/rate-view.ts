import { commissionOn, grossFromNet, netFromGross } from "@cral/types";

/**
 * The rate field's arithmetic (Phase 7 M10a2), lifted from `RateField`:
 * what the hirer pays, CRAL's fee and what the merchant keeps, in whole
 * shillings, for display only. The API prices every booking itself; this
 * is the preview. The percentage stays arithmetic in `@cral/types` and
 * never reaches a view: only these shilling amounts do.
 */

export { grossFromNet, netFromGross };

export interface RateSplit {
  /** What a hirer pays (the stored list price). */
  gross: number;
  /** CRAL's fee in shillings. */
  fee: number;
  /** What the merchant keeps. */
  net: number;
}

/**
 * The three amounts from the number typed. "list": the merchant typed the
 * price a hirer pays. "net": the amount they want to keep, grossed up.
 * Same sums `RateField` used before M10a2 (its list-mode fee was
 * `Math.round(gross * 10 / 100)`, equal to `commissionOn(gross)`, pinned
 * in `rate-view.test.ts`).
 */
export function rateSplit(value: number, mode: "list" | "net"): RateSplit {
  if (mode === "net") {
    const gross = grossFromNet(value);
    return { gross, fee: gross - value, net: value };
  }
  return { gross: value, fee: commissionOn(value), net: netFromGross(value) };
}

/** A typed amount as whole shillings: digits only, 0 when empty (RateField's `digits`). */
export function rateDigits(s: string): number {
  return parseInt(s.replace(/\D/g, ""), 10) || 0;
}
