import { describe, expect, it } from "vitest";
import type { HitRow } from "@ripple/shared";
import {
  changedByEdit,
  countryOptions,
  filterHits,
  furtherShare,
  rangeMax,
  sortHits,
} from "./results";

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
    startDay: 0, firstShortDay: 0,
    ...overrides,
  };
}

describe("sortHits", () => {
  const rows = [
    hit({ industryId: "A1_X", lossLowUsd: 10, lossLowPct: 0.01 }),
    hit({ industryId: "B2_Y", lossLowUsd: 30, lossLowPct: 0.03 }),
    hit({ industryId: "C3_Z", lossLowUsd: 20, lossLowPct: 0.05 }),
  ];

  it("sorts by loss in USD descending", () => {
    expect(sortHits(rows, "loss").map((r) => r.industryId)).toEqual([
      "B2_Y",
      "C3_Z",
      "A1_X",
    ]);
  });

  it("sorts by share of output descending", () => {
    expect(sortHits(rows, "share").map((r) => r.industryId)).toEqual([
      "C3_Z",
      "B2_Y",
      "A1_X",
    ]);
  });

  it("does not mutate the input", () => {
    const before = rows.map((r) => r.industryId);
    sortHits(rows, "loss");
    expect(rows.map((r) => r.industryId)).toEqual(before);
  });
});

describe("filterHits", () => {
  const rows = [
    hit({ industryId: "A1_X", country: "A1", countryName: "Aland", name: "parts" }),
    hit({ industryId: "B2_Y", country: "B2", countryName: "Bland", name: "assemblies", sector: "Y" }),
    hit({ industryId: "B2_Z", country: "B2", countryName: "Bland", name: "machinery", sector: "Z" }),
  ];

  it("filters by country code", () => {
    expect(filterHits(rows, { country: "B2", query: "" })).toHaveLength(2);
  });

  it("keeps everything for the all country", () => {
    expect(filterHits(rows, { country: "all", query: "" })).toHaveLength(3);
  });

  it("matches the search across name, country and code", () => {
    expect(filterHits(rows, { country: "all", query: "machin" }).map((r) => r.industryId)).toEqual(["B2_Z"]);
    expect(filterHits(rows, { country: "all", query: "aland" }).map((r) => r.industryId)).toEqual(["A1_X"]);
    expect(filterHits(rows, { country: "all", query: "b2_y" }).map((r) => r.industryId)).toEqual(["B2_Y"]);
  });

  it("ignores case and surrounding whitespace", () => {
    expect(filterHits(rows, { country: "all", query: "  PARTS  " })).toHaveLength(1);
  });

  it("combines country and query", () => {
    expect(filterHits(rows, { country: "B2", query: "machinery" })).toHaveLength(1);
    expect(filterHits(rows, { country: "A1", query: "machinery" })).toHaveLength(0);
  });

  it("keeps only changed ids when a changed set is given", () => {
    const changed = new Set(["B2_Y", "B2_Z"]);
    expect(filterHits(rows, { country: "all", query: "", changed }).map((r) => r.industryId)).toEqual([
      "B2_Y",
      "B2_Z",
    ]);
  });
});

describe("rangeMax", () => {
  it("returns the largest high-end share", () => {
    expect(rangeMax([hit({ industryId: "A1_X", lossHighPct: 0.02 }), hit({ industryId: "B2_Y", lossHighPct: 0.07 })])).toBe(0.07);
  });

  it("falls back to 1 for an empty list", () => {
    expect(rangeMax([])).toBe(1);
  });
});

describe("countryOptions", () => {
  it("dedupes and sorts by name", () => {
    expect(
      countryOptions([
        hit({ industryId: "B2_Y", country: "B2", countryName: "Bland" }),
        hit({ industryId: "A1_X", country: "A1", countryName: "Aland" }),
        hit({ industryId: "B2_Z", country: "B2", countryName: "Bland" }),
      ]),
    ).toEqual([
      { code: "A1", name: "Aland", isEconomy: true },
      { code: "B2", name: "Bland", isEconomy: true },
    ]);
  });

  it("marks regions that group smaller countries", () => {
    const options = countryOptions([hit({ industryId: "R1_X", country: "R1", countryName: "Rest of Aland" })], new Set(["R1"]));
    expect(options).toEqual([{ code: "R1", name: "Rest of Aland", isEconomy: false }]);
  });
});

describe("furtherShare", () => {
  it("computes the further-rounds share", () => {
    expect(furtherShare([5, 3, 1, 11])).toBeCloseTo(0.55, 5);
  });

  it("returns 0 for an empty split", () => {
    expect(furtherShare([0, 0, 0, 0])).toBe(0);
  });
});

describe("changedByEdit", () => {
  const parent = [
    hit({ industryId: "A1_X", lossHighUsd: 20e6, lossHighPct: 0.02 }),
    hit({ industryId: "B2_Y", lossHighUsd: 40e6, lossHighPct: 0.04 }),
    hit({ industryId: "C3_Z", lossHighUsd: 60e6, lossHighPct: 0.06 }),
  ];

  it("returns rows whose high end moved by at least the threshold", () => {
    const current = [
      hit({ industryId: "A1_X", lossHighUsd: 20e6, lossHighPct: 0.02 }),
      hit({ industryId: "B2_Y", lossHighUsd: 55e6, lossHighPct: 0.055 }),
      hit({ industryId: "C3_Z", lossHighUsd: 60.2e6, lossHighPct: 0.0602 }),
    ];
    const changed = changedByEdit(current, parent, 0.5e6);
    expect([...changed.keys()]).toEqual(["B2_Y"]);
    expect(changed.get("B2_Y")).toEqual({ oldHighUsd: 40e6, oldHighPct: 0.04 });
  });

  it("ignores rows missing from the parent", () => {
    const current = [hit({ industryId: "D4_W", lossHighUsd: 100 })];
    expect(changedByEdit(current, parent).size).toBe(0);
  });
});
describe("sortHits high end", () => {
  it("sorts by high-end USD descending", () => {
    const rows = [
      hit({ industryId: "a", lossLowUsd: 30, lossHighUsd: 40 }),
      hit({ industryId: "b", lossLowUsd: 5, lossHighUsd: 90 }),
    ];
    expect(sortHits(rows, "high").map((r) => r.industryId)).toEqual(["b", "a"]);
  });
});

describe("sortHits hidden exposure", () => {
  it("sorts by USD at step 2 or later, descending, without changing the input", () => {
    const rows = [
      hit({ industryId: "A1_X", lossLowUsd: 100, orderUsd: [90, 5, 5, 0] }),
      hit({ industryId: "B2_Y", lossLowUsd: 20, orderUsd: [2, 10, 4, 4] }),
      hit({ industryId: "C3_Z", lossLowUsd: 50, orderUsd: [10, 20, 10, 10] }),
    ];
    expect(sortHits(rows, "hidden").map((r) => r.industryId)).toEqual(["C3_Z", "B2_Y", "A1_X"]);
    expect(rows[0]?.industryId).toBe("A1_X");
  });
});
