import { describe, expect, it } from "vitest";
import { formatUsdMillions, parseUsdMillions } from "./money";

describe("formatUsdMillions", () => {
  it("shows one decimal and hides float noise", () => {
    expect(formatUsdMillions(2_439_999_999.9999996)).toBe("2440.0");
    expect(formatUsdMillions(48.2e9)).toBe("48200.0");
    expect(formatUsdMillions(0)).toBe("0.0");
    expect(formatUsdMillions(1_250_000)).toBe("1.3");
  });
});

describe("parseUsdMillions", () => {
  it("converts millions to full USD", () => {
    expect(parseUsdMillions("12.3")).toBe(12_300_000);
    expect(parseUsdMillions("0")).toBe(0);
  });

  it("clamps negatives and rejects non-numbers", () => {
    expect(parseUsdMillions("-1")).toBe(0);
    expect(parseUsdMillions("abc")).toBeNull();
    expect(parseUsdMillions("")).toBe(0);
  });
});