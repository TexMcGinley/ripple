import { describe, expect, it } from "vitest";
import type { CompareRow, Comparison } from "@ripple/shared";
import { groupedTable, multiCsv } from "./compare";

function row(id: string, country: string, name: string, baseLow: number, fixLow: number): CompareRow {
  return {
    id,
    name,
    country,
    countryName: country,
    baseLowUsd: baseLow,
    baseHighUsd: baseLow * 2,
    fixLowUsd: fixLow,
    fixHighUsd: fixLow * 2,
    deltaLowUsd: fixLow - baseLow,
    deltaHighUsd: 2 * (fixLow - baseLow),
    deltaLowPp: 0,
    deltaHighPp: 0,
    change: "same",
  };
}

const comparison = {
  industries: [
    row("CHN_C26", "CHN", "electronics", 10e9, 15e9),
    row("CHN_C29", "CHN", "motor vehicles", 1e9, 1.2e9),
    row("DEU_C29", "DEU", "motor vehicles", 2e9, 9e9),
    row("THA_C26", "THA", "electronics", 1e9, 0.5e9),
  ],
  countries: [row("CHN", "CHN", "China", 11e9, 16.2e9), row("DEU", "DEU", "Germany", 2e9, 9e9), row("JPN", "JPN", "Japan", 1e8, 1e8)],
  world: row("WLD", "WLD", "World", 20e9, 40e9),
} as unknown as Comparison;

describe("compare table (run B4, G4)", () => {
  it("puts the world first, then countries by change, each with its industries sorted the same way", () => {
    const table = groupedTable([comparison], "low");
    expect(table.world.map((r) => r.label)).toEqual(["World"]);
    expect(table.countries.map((group) => group.row.id)).toEqual(["DEU", "CHN", "JPN"]);
    const china = table.countries.find((group) => group.row.id === "CHN");
    expect(china?.industries.map((r) => r.label)).toEqual(["electronics", "motor vehicles"]);
    expect(table.countries.find((group) => group.row.id === "JPN")?.industries).toEqual([]);
  });

  it("keeps Export CSV a flat table of industries, countries and the world", () => {
    const lines = multiCsv([comparison], ["Thin"], "low").trim().split("\n");
    expect(lines).toHaveLength(1 + 4 + 3 + 1);
    expect(lines[1]?.startsWith("industry,DEU_C29,DEU · motor vehicles,")).toBe(true);
  });
});
