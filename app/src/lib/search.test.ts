import { describe, expect, it } from "vitest";
import type { HitRow } from "@ripple/shared";
import { searchIndustries } from "./search";

function hit(overrides: Partial<HitRow> & Pick<HitRow, "industryId">): HitRow {
  return {
    name: "parts",
    country: "A1",
    countryName: "Aland",
    sector: "X",
    outputUsd: 1000,
    lossLowUsd: 10,
    lossHighUsd: 20,
    lossLowPct: 0.01,
    lossHighPct: 0.02,
    orderUsd: [5, 3, 1, 1],
    mainOrder: 1,
    direct: true,
    highReason: null,
    lossLowAnnualPct: 0.01,
    windowLowDays: 365,
    windowHighDays: 365,
    startDay: 0,
    firstShortDay: 0,
    ...overrides,
  };
}

const ROWS = [
  hit({ industryId: "A1_X", name: "parts", countryName: "Aland", sector: "X", lossLowUsd: 10 }),
  hit({ industryId: "B2_Y", name: "assemblies", countryName: "Bland", sector: "Y", lossLowUsd: 30 }),
  hit({ industryId: "C3_Z", name: "machinery", countryName: "Cland", sector: "Z", lossLowUsd: 20 }),
  hit({ industryId: "D4_X", name: "spare parts", countryName: "Dland", sector: "X", lossLowUsd: 40 }),
];

describe("searchIndustries", () => {
  it("matches nothing for an empty query", () => {
    expect(searchIndustries(ROWS, "")).toEqual([]);
    expect(searchIndustries(ROWS, "   ")).toEqual([]);
  });

  it("matches names and countries without case", () => {
    expect(searchIndustries(ROWS, "ASSEMBL").map((row) => row.industryId)).toEqual(["B2_Y"]);
    expect(searchIndustries(ROWS, "cland").map((row) => row.industryId)).toEqual(["C3_Z"]);
  });

  it("matches codes and sector codes", () => {
    expect(searchIndustries(ROWS, "b2_y").map((row) => row.industryId)).toEqual(["B2_Y"]);
    expect(searchIndustries(ROWS, "z").map((row) => row.industryId)).toContain("C3_Z");
  });

  it("puts the exact name ahead of a longer name that contains it", () => {
    expect(searchIndustries(ROWS, "parts").map((row) => row.industryId)).toEqual(["A1_X", "D4_X"]);
  });

  it("matches several words across country and name", () => {
    expect(searchIndustries(ROWS, "dland spare").map((r) => r.industryId)).toEqual(["D4_X"]);
    expect(searchIndustries(ROWS, "bland machinery")).toEqual([]);
  });

  it("returns nothing when no row matches", () => {
    expect(searchIndustries(ROWS, "zzzz")).toEqual([]);
  });

  it("respects the limit", () => {
    expect(searchIndustries(ROWS, "land", 2)).toHaveLength(2);
  });
});