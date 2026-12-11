import { describe, expect, it } from "vitest";
import type { Meta } from "@ripple/shared";
import { productForShock } from "./ProductTabs";

const meta = {
  products: [
    { hs6: "111111", exporter: "AAA", sourceSector: "X" },
    { hs6: "222222", exporter: "BBB", sourceSector: "Y" },
  ],
} as unknown as Meta;

describe("productForShock", () => {
  it("returns the shocked product", () => {
    expect(productForShock({ kind: "product", product: "222222", exporter: "BBB", cut: 0.5, destinations: "all" }, meta)).toBe("222222");
  });
  it("finds the exporter's product for an industry shock", () => {
    expect(productForShock({ kind: "industry", source: "AAA_X", cut: 0.4, destinations: "all" }, meta)).toBe("111111");
    expect(productForShock({ kind: "industry", source: "AAA_Y", cut: 0.4, destinations: "all" }, meta)).toBeNull();
  });
});
