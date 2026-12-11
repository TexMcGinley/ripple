// A "More stock" fix is a floor (run C1): the Cypher engine gets it as one
// exact pair per buyer sector with the days the shared lookup resolves.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseStockCover, type StockRule } from "@ripple/shared";
import { stockOverrides } from "../src/scenario/run-input.js";

const rules = parseStockCover(JSON.parse(readFileSync(new URL("../../data/model/stock_cover.json", import.meta.url), "utf8")) as unknown);
const sectors = ["C21", "C29", "K"];
const floor: StockRule = { supplier: "C21", buyer: "*", days: 60, source: "Set by you", year: null, placeholder: false, setBy: "user", atLeast: true };

describe("stockOverrides with a floor rule", () => {
  it("expands it into exact pairs that keep higher days", () => {
    const out = stockOverrides([...rules, floor], sectors);
    const c21 = out.filter((o) => o.supplier === "C21");
    expect(c21).toEqual([
      { supplier: "C21", buyer: "C21", days: 88 },
      { supplier: "C21", buyer: "C29", days: 60 },
      { supplier: "C21", buyer: "K", days: 60 },
    ]);
  });
  it("leaves plain rules as they were", () => {
    const plain = { ...floor, atLeast: false };
    expect(stockOverrides([...rules, plain], sectors).filter((o) => o.supplier === "C21")).toEqual([{ supplier: "C21", buyer: "*", days: 60 }]);
  });
});
