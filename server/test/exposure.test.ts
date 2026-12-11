// Trade abroad of a shock's source (S1): the cross-border sum of SUPPLIES links,
// and the product exporter's exports. A cut to exports can only pass on these.
import { describe, expect, it } from "vitest";
import { fixtureBaseData } from "../src/data/fixture.js";
import { abroadSalesByIndustry, shockExposure } from "../src/data/exposure.js";

describe("abroadSalesByIndustry", () => {
  const industries = [
    { id: "AAA_X", country: "AAA" },
    { id: "AAA_Y", country: "AAA" },
    { id: "BBB_Y", country: "BBB" },
    { id: "S2_X_C26", country: "S2_X" },
  ];

  it("sums only links to buyers in another country or region", () => {
    const sums = abroadSalesByIndustry(industries, [
      { seller: "AAA_X", buyer: "BBB_Y", valueUsd: 5e8 },
      { seller: "AAA_X", buyer: "AAA_Y", valueUsd: 9e8 },
      { seller: "AAA_X", buyer: "AAA_X", valueUsd: 1e8 },
      { seller: "BBB_Y", buyer: "AAA_X", valueUsd: 2e7 },
    ]);
    expect(sums.get("AAA_X")).toBe(5e8);
    expect(sums.get("BBB_Y")).toBe(2e7);
    expect(sums.has("AAA_Y")).toBe(false);
  });

  it("gives nothing for an industry whose buyers all sit in its own region", () => {
    const sums = abroadSalesByIndustry(industries, [{ seller: "S2_X_C26", buyer: "S2_X_C26", valueUsd: 3e8 }]);
    expect(sums.get("S2_X_C26") ?? 0).toBe(0);
  });
});

describe("shockExposure", () => {
  const base = fixtureBaseData();

  it("reads output and cross-border sales for an industry shock", () => {
    expect(shockExposure({ kind: "industry", source: "AAA_X", cut: 0.4, destinations: "all" }, base)).toEqual({
      kind: "industry",
      outputUsd: 12e9,
      abroadUsd: 2.1e9,
    });
    // Aland services has no SUPPLIES link to another country.
    expect(shockExposure({ kind: "industry", source: "AAA_Z", cut: 0.4, destinations: "all" }, base)?.abroadUsd).toBe(0);
  });

  it("reads the exporter's exports for a product shock", () => {
    expect(shockExposure({ kind: "product", product: "111111", exporter: "AAA", cut: 0.5, destinations: "all" }, base)).toEqual({
      kind: "product",
      outputUsd: null,
      abroadUsd: 1e9,
    });
  });

  it("is null when the data cannot say", () => {
    expect(shockExposure({ kind: "industry", source: "CCC_X", cut: 0.4, destinations: "all" }, base)).toBeNull();
    expect(shockExposure({ kind: "product", product: "111111", exporter: "BBB", cut: 0.5, destinations: "all" }, base)).toBeNull();
  });
});
