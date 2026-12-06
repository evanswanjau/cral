import { describe, expect, it } from "vitest";
import { compactKes } from "../format.js";

describe("compactKes (the dashboard chart label)", () => {
  it("shows shillings under 1,000 instead of 0k", () => {
    expect(compactKes(0)).toBe("0");
    expect(compactKes(450_00)).toBe("450");
    expect(compactKes(999_00)).toBe("999");
  });
  it("shows one decimal under 10k and whole thousands above", () => {
    expect(compactKes(1_000_00)).toBe("1k");
    expect(compactKes(1_250_00)).toBe("1.3k");
    expect(compactKes(45_400_00)).toBe("45k");
  });
});
