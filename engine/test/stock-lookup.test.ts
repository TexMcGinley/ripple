// Lookup order of days of stock, with the real data/model/stock_cover.json:
// exact pair, supplier into any buyer, the group rule (goods suppliers into
// service buyers), any supplier into the buyer, any into any.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseStockCover, type StockRule } from "@ripple/shared";
import { stockDays } from "../src/index.js";

const file = JSON.parse(readFileSync(new URL("../../data/model/stock_cover.json", import.meta.url), "utf8")) as unknown;
const rules = parseStockCover(file);

describe("stockDays with the real stock file", () => {
  it("chips into a service buyer use the chips value, Normal or Thin", () => {
    expect(stockDays(rules, "C26", "K")).toBe(40);
    const thin = rules.map((r) => (r.supplier === "C26" ? { ...r, days: 5 } : r));
    expect(stockDays(thin, "C26", "K")).toBe(5);
  });

  it("a goods supplier into a service buyer is the 39-day benchmark", () => {
    for (const supplier of ["A01", "B05", "C10T12", "C29", "C31T33", "F"]) {
      expect(stockDays(rules, supplier, "K")).toBe(39);
      expect(stockDays(rules, supplier, "B09")).toBe(39);
    }
    expect(stockDays(rules, "HS:850511", "K")).toBe(39);
  });

  it("a service, utility or transport supplier into a service buyer is 3 days", () => {
    for (const supplier of ["B09", "G", "J62_63", "K", "M", "D", "E", "H49", "H53"]) {
      expect(stockDays(rules, supplier, "K")).toBe(3);
    }
  });

  it("goods buyers are unchanged", () => {
    expect(stockDays(rules, "C10T12", "C29")).toBe(24);
    expect(stockDays(rules, "C26", "C29")).toBe(40);
    expect(stockDays(rules, "K", "C29")).toBe(24);
    expect(stockDays(rules, "D", "C29")).toBe(3);
    expect(stockDays(rules, "C29", "A01")).toBe(39);
    expect(stockDays(rules, "C10T12", "F")).toBe(39);
  });

  it("an exact pair beats the group rule, and the group rule beats the buyer's default", () => {
    const pair: StockRule = { supplier: "C29", buyer: "K", days: 7, source: "t", year: null, placeholder: false, setBy: "user" };
    expect(stockDays([...rules, pair], "C29", "K")).toBe(7);
    expect(stockDays(rules, "C29", "K")).toBe(39);
  });

  it("the group rule lists 23 buyers and the goods suppliers once", () => {
    const group = rules.filter((r) => r.supplierIn);
    expect(group).toHaveLength(1);
    expect(group[0]?.buyerIn).toHaveLength(23);
    expect(group[0]?.supplierIn).toContain("F");
    expect(group[0]?.supplierIn).not.toContain("B09");
    expect(group[0]).toMatchObject({ days: 39, basis: "benchmark" });
  });
});

describe("a floor rule (More stock fix, run C1)", () => {
  const floor = (supplier: string, days: number, atLeast: boolean): StockRule => ({
    supplier, buyer: "*", days, source: "Set by you", year: null, placeholder: false, setBy: "user", atLeast,
  });
  it("keeps a buyer's own days where they are higher", () => {
    const withFloor = [...rules, floor("C21", 60, true)];
    expect(stockDays(rules, "C21", "C21")).toBe(88);
    expect(stockDays(withFloor, "C21", "C21")).toBe(88);
    expect(stockDays(withFloor, "C21", "C29")).toBe(60);
    expect(stockDays(withFloor, "C21", "K")).toBe(60);
  });
  it("without the floor the rule replaces the days, as before", () => {
    expect(stockDays([...rules, floor("C21", 60, false)], "C21", "C21")).toBe(60);
  });
  it("chips at 60 days are the same with or without the floor (Taiwan fix)", () => {
    const chips = (atLeast: boolean) =>
      rules.map((r) => (r.supplier === "C26" ? { ...r, days: 60, ...(atLeast ? { atLeast, atLeastOverDays: r.days } : {}) } : r));
    for (const buyer of ["C21", "C26", "C29", "K", "F"]) {
      expect(stockDays(chips(true), "C26", buyer)).toBe(stockDays(chips(false), "C26", buyer));
    }
  });
});
