import { describe, expect, it } from "vitest";
import { slipLines, slipTotalLabel, type HireQuote } from "../hire-quote.js";

/** Phase 7 C3: the slip shows the API's figures and adds nothing of its own. */

const kes = (amount: number) => ({ amount, currency: "KES" as const });

const carAndDriver: HireQuote = {
  quoted: false,
  lines: [
    { id: "hire", unit: "day", quantity: 3, rate: kes(650_000), amount: kes(1_950_000), separate: false },
    { id: "driver", unit: "day", quantity: 3, rate: kes(250_000), amount: kes(750_000), separate: false },
  ],
  total: kes(2_700_000),
};

describe("slipLines", () => {
  it("slip total equals the API total", () => {
    const sum = slipLines(carAndDriver).reduce((s, l) => s + l.cents, 0);
    expect(sum).toBe(carAndDriver.total!.amount);
  });
  it("labels the hire by its own unit and shows the rate x quantity", () => {
    const [hire] = slipLines(carAndDriver);
    expect(hire).toMatchObject({ id: "hire", label: "3 days", detail: "KES 6,500 x 3", cents: 1_950_000 });
  });
  it("labels a separate driver", () => {
    const q: HireQuote = { ...carAndDriver, lines: [carAndDriver.lines[0]!, { ...carAndDriver.lines[1]!, separate: true }] };
    expect(slipLines(q)[1]!.label).toBe("Driver (separate payment)");
    expect(slipTotalLabel(q)).toBe("Total, 2 payments");
    expect(slipTotalLabel(carAndDriver)).toBe("Total");
  });
  it("a quoted quote has no hire line", () => {
    expect(slipLines({ quoted: true, lines: [], total: null })).toEqual([]);
  });
  it("a trip line has no detail", () => {
    const q: HireQuote = { quoted: false, lines: [{ id: "hire", unit: "trip", quantity: 1, rate: kes(1_000_000), amount: kes(1_000_000), separate: false }], total: kes(1_000_000) };
    expect(slipLines(q)[0]).toEqual({ id: "hire", label: "Trip", cents: 1_000_000 });
  });
});
