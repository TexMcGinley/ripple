import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { activeStockOption, applyStockOption, parseStockCover } from "./stock.js";

const file = JSON.parse(readFileSync(new URL("../../data/model/stock_cover.json", import.meta.url), "utf8")) as unknown;

describe("stock_cover.json", () => {
  const rules = parseStockCover(file);

  it("has no placeholders and a basis on every value", () => {
    expect(rules.length).toBeGreaterThan(50);
    expect(rules.filter((r) => r.placeholder)).toEqual([]);
    for (const rule of rules) {
      expect(["measured", "benchmark", "assumption"]).toContain(rule.basis);
      expect(rule.method).toBeTruthy();
      expect(rule.source).toBeTruthy();
    }
  });

  it("covers every buyer sector once", () => {
    const buyers = rules.filter((r) => r.supplier === "*").map((r) => r.buyer);
    expect(new Set(buyers).size).toBe(buyers.length);
    expect(buyers).toHaveLength(50);
  });

  it("uses normal chip stocks by default, with thin as the alternative", () => {
    const chips = rules.find((r) => r.supplier === "C26" && r.buyer === "*");
    expect(chips?.days).toBe(40);
    expect(chips?.active).toBe("normal");
    expect(chips?.options?.map((o) => [o.name, o.days])).toEqual([
      ["normal", 40],
      ["thin", 5],
    ]);
    const thin = applyStockOption(chips!, "thin");
    expect(thin.days).toBe(5);
    expect(thin.year).toBe(2021);
    expect(thin.active).toBe("thin");
    expect(activeStockOption(thin)?.name).toBe("thin");
    expect(activeStockOption({ ...thin, days: 12 })).toBeNull();
  });

  it("gives manufacturing measured values and services the 3-day assumption", () => {
    const of = (buyer: string) => rules.find((r) => r.supplier === "*" && r.buyer === buyer);
    expect(of("C29")?.basis).toBe("measured");
    expect(of("C29")?.method).toContain("US Census 2024");
    expect(of("A01")).toMatchObject({ days: 39, basis: "benchmark" });
    expect(of("K")).toMatchObject({ days: 3, basis: "assumption" });
    const power = rules.find((r) => r.supplier === "D" && r.buyer === "*");
    expect(power).toMatchObject({ days: 3, basis: "assumption" });
  });
});

describe("citation, group rule and C27", () => {
  const rules = parseStockCover(file);
  const text = JSON.stringify(file);

  it("cites Hallegatte 2012 and not Risk Analysis 2014", () => {
    expect(text).toContain("Working Paper 6047");
    expect(text).toContain("sections 3.1.1 and 3.2");
    expect(text).not.toContain("Risk Analysis");
    expect(text).not.toContain("Hallegatte 2014");
  });

  it("has one group rule for goods inputs into service buyers, benchmark basis", () => {
    const group = rules.filter((r) => r.supplierIn);
    expect(group).toHaveLength(1);
    expect(group[0]).toMatchObject({ days: 39, basis: "benchmark", supplier: "@goods", buyer: "@services" });
    expect(group[0]?.source).toContain("Guasch and Kogan");
    expect(group[0]?.buyerIn).toContain("K");
    expect(group[0]?.supplierIn).toContain("C26");
  });

  it("estimates C27's end-2023 stock and says so", () => {
    const c27 = rules.find((r) => r.supplier === "*" && r.buyer === "C27");
    expect(c27?.days).toBe(70);
    expect(c27?.method).toContain("midpoint of end 2022 and end 2024");
  });

  it("drops a group rule that lacks a member list", () => {
    const parsed = parseStockCover({ overrides: [{ supplier: "@goods", buyer: "@services", days: 39, supplierIn: ["A01"] }] });
    expect(parsed[0]?.supplierIn).toBeUndefined();
  });
});

describe("parseStockCover", () => {
  it("reads old files without a basis as placeholders unless marked otherwise", () => {
    const rules = parseStockCover({ defaults: [{ buyer: "A01", days: 30 }], overrides: [{ supplier: "C26", buyer: "*", days: 5, placeholder: false }] });
    expect(rules.map((r) => r.placeholder)).toEqual([false, true]);
    expect(rules[0]?.basis).toBeUndefined();
  });
});
