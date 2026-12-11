import { describe, expect, it } from "vitest";
import type { CountryTotal, HitRow, RingGraphData } from "@ripple/shared";
import { atlasLookup, binCounts, binOf, cleanCeil, cleanRound, equalCountBins, frameView, framedCountries, mapBins, mapValue, maxAbsPct, ringCountryArcs, routeChain, routeHops, shockedCountry, topHitByCountry, topHitsOf } from "./map";

function hit(overrides: Partial<HitRow> & Pick<HitRow, "industryId" | "country" | "lossLowUsd">): HitRow {
  return {
    name: "parts",
    countryName: "Aland",
    sector: "X",
    outputUsd: 1000,
    lossHighUsd: overrides.lossLowUsd * 2,
    lossLowPct: overrides.lossLowUsd / 1000,
    lossHighPct: (overrides.lossLowUsd * 2) / 1000,
    orderUsd: [1, 0, 0, 0],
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

function country(iso3: string, low: number, high: number): CountryTotal {
  return {
    iso3,
    name: iso3,
    outputUsd: 1000,
    lossLowUsd: low,
    lossHighUsd: high,
    pctLow: low / 1000,
    pctHigh: high / 1000,
    isEconomy: true,
  };
}

describe("ringCountryArcs", () => {
  const ring: RingGraphData = {
    nodes: [],
    edges: [],
    paths: [
      { chain: ["A1_X", "B2_X", "B2_Y"], usd: 10 },
      { chain: ["A1_X", "C3_Y"], usd: 6 },
      { chain: ["A1_X", "B2_X", "B2_Y"], usd: 4 },
      { chain: ["B2_Y", "B2_Z"], usd: 2 },
    ],
    shownShare: 0.5,
  };

  it("maps industry links to country arcs and drops links inside one country", () => {
    expect(ringCountryArcs(ring)).toEqual([
      { from: "A1", to: "B2", step: 0 },
      { from: "A1", to: "C3", step: 0 },
    ]);
  });

  it("returns an empty list for an empty ring", () => {
    expect(ringCountryArcs({ nodes: [], edges: [], paths: [], shownShare: 0 })).toEqual([]);
  });
});

describe("shockedCountry", () => {
  it("reads the country from an industry shock", () => {
    expect(shockedCountry({ kind: "industry", source: "A1_X", cut: 0.4, destinations: "all" })).toBe("A1");
  });

  it("reads the exporter from a product shock", () => {
    expect(
      shockedCountry({ kind: "product", product: "990001", exporter: "B2", cut: 0.4, destinations: "all" }),
    ).toBe("B2");
  });
});

describe("maxAbsPct", () => {
  it("picks the largest share for the bound", () => {
    const countries = [country("A1", 2, 5), country("B2", 4, 9)];
    expect(maxAbsPct(countries, "low")).toBe(0.004);
    expect(maxAbsPct(countries, "high")).toBe(0.009);
  });
});

describe("topHitByCountry", () => {
  it("keeps the largest low-end hit per country", () => {
    const hits = [
      hit({ industryId: "A1_X", country: "A1", lossLowUsd: 10 }),
      hit({ industryId: "A1_Y", country: "A1", lossLowUsd: 30 }),
      hit({ industryId: "B2_X", country: "B2", lossLowUsd: 20 }),
    ];
    expect([...topHitByCountry(hits).entries()]).toEqual([
      ["A1", "A1_Y"],
      ["B2", "B2_X"],
    ]);
  });
});

describe("atlasLookup", () => {
  const base = { "156": "CHN", "250": "FRA" };

  it("adds stand-in shapes for neutral mock codes in mock mode", () => {
    const lookup = atlasLookup(
      [country("A1", 1, 2), country("B2", 2, 3), country("C3", 3, 4)],
      base,
      true,
    );
    expect(lookup["156"]).toBe("A1");
    expect(lookup["250"]).toBe("B2");
    expect(lookup["276"]).toBe("C3");
  });

  it("never remaps codes outside mock mode", () => {
    const lookup = atlasLookup([country("HKG", 1, 2)], base);
    expect(lookup).toEqual(base);
  });

  it("leaves real-data lookups unchanged", () => {
    const lookup = atlasLookup([country("CHN", 1, 2), country("FRA", 2, 3)], base, true);
    expect(lookup).toEqual(base);
  });
});
describe("map bins, frame and routes (run B1.6)", () => {
  it("rounds bin edges to clean values (1, 2 or 5 times a power of ten)", () => {
    expect(cleanRound(0.00043)).toBeCloseTo(0.0005, 12);
    expect(cleanRound(13e6)).toBe(1e7);
    expect(cleanRound(160e6)).toBe(2e8);
    expect(cleanRound(3.3e7)).toBe(5e7);
    expect(cleanCeil(11.3e9)).toBe(2e10);
    expect(cleanCeil(5e6)).toBe(5e6);
  });

  it("puts about the same number of countries in each of five bins (run B1.7, M3)", () => {
    // 50 countries spread over five decades.
    const values = Array.from({ length: 50 }, (_, i) => 1e4 * Math.pow(10, i / 10));
    const edges = equalCountBins(values);
    expect(edges.length).toBe(6);
    expect(edges[0]).toBe(0);
    for (const edge of edges.slice(1)) expect([1, 2, 5]).toContain(Math.round(edge / Math.pow(10, Math.floor(Math.log10(edge)))));
    const counts = new Array(5).fill(0);
    for (const value of values) counts[binOf(value, edges)] += 1;
    for (const n of counts) expect(n).toBeGreaterThanOrEqual(6);
    for (const n of counts) expect(n).toBeLessThanOrEqual(14);
    expect(binOf(0, edges)).toBe(-1);
    expect(equalCountBins([])).toEqual([]);
    expect(equalCountBins([0, 0])).toEqual([]);
  });

  it("merges edges that round onto each other, so few countries give fewer bins", () => {
    expect(equalCountBins([3e6])).toEqual([0, 5e6]);
    const edges = equalCountBins([1e6, 1.1e6, 1.2e6, 9e8]);
    for (let k = 1; k < edges.length; k++) expect(edges[k]!).toBeGreaterThan(edges[k - 1]!);
    expect(edges[edges.length - 1]).toBe(1e9);
  });

  it("uses share or USD, low or high, over countries and not regions", () => {
    const c = country("AAA", 5e6, 9e6);
    expect(mapValue(c, "low", "share")).toBeCloseTo(5e3, 6);
    expect(mapValue(c, "high", "usd")).toBe(9e6);
    expect(mapBins([c, country("BBB", 0, 0)], "low", "usd")).toEqual([0, 5e6]);
    const region = { ...country("S2_X", 9e9, 9e9), isEconomy: false };
    expect(mapBins([c, region], "high", "usd")).toEqual([0, 1e7]);
    const list = [country("AAA", 1e6, 0), country("BBB", 2e7, 0), region];
    const edges = mapBins(list, "low", "usd");
    expect(binCounts(list, "low", "usd", edges).reduce((a, b) => a + b, 0)).toBe(2);
  });

  it("frames the shock country plus the countries holding 80% of the loss, at most 10", () => {
    const list = [country("AAA", 60, 0), country("BBB", 25, 0), country("CCC", 10, 0), country("DDD", 5, 0)];
    expect(framedCountries(list, "ZZZ")).toEqual(["ZZZ", "AAA", "BBB"]);
    expect(framedCountries(list, "AAA")).toEqual(["AAA", "BBB"]);
    const many = Array.from({ length: 30 }, (_, i) => country(`C${String(i).padStart(2, "0")}`, 1, 0));
    expect(framedCountries(many, null).length).toBe(10);
  });

  it("never zooms past one region, and shows the world for a wide box", () => {
    expect(frameView({ x0: 0, y0: 0, x1: 900, y1: 100 }, 1000, 600)).toEqual({ k: 1, tx: 0, ty: 0 });
    const small = frameView({ x0: 500, y0: 300, x1: 505, y1: 305 }, 1000, 600);
    expect(small.k).toBe(4);
    expect(small.tx).toBeCloseTo(500 - 4 * 502.5, 9);
    const mid = frameView({ x0: 400, y0: 200, x1: 600, y1: 300 }, 1000, 600);
    expect(mid.k).toBeCloseTo((1000 * 0.76) / 200, 9);
  });

  it("numbers hops from the shock and marks hops inside one country", () => {
    expect(routeHops(["TWN_C26", "CHN_C26", "CHN_C28", "DEU_C29"])).toEqual([
      { n: 1, from: "TWN", to: "CHN", inside: false },
      { n: 2, from: "CHN", to: "CHN", inside: true },
      { n: 3, from: "CHN", to: "DEU", inside: false },
    ]);
  });

  it("follows the graph's chain, else the server's until it meets the graph", () => {
    const tree = new Map([["CHN_C26", "TWN_C26"], ["CHN_C28", "CHN_C26"]]);
    expect(routeChain("CHN_C28", "TWN_C26", tree, null)).toEqual(["TWN_C26", "CHN_C26", "CHN_C28"]);
    const server = [
      { id: "DEU_C29", via: "DEU_C27" },
      { id: "DEU_C27", via: "CHN_C28" },
      { id: "CHN_C28", via: "KOR_C26" },
    ];
    // The server chain joins the graph at CHN_C28 and the graph's own supplier wins from there.
    expect(routeChain("DEU_C29", "TWN_C26", tree, server)).toEqual(["TWN_C26", "CHN_C26", "CHN_C28", "DEU_C27", "DEU_C29"]);
    expect(routeChain("DEU_C29", "TWN_C26", tree, [])).toBeNull();
    expect(routeChain("LOOP_A", "TWN_C26", new Map(), [{ id: "LOOP_A", via: "LOOP_B" }, { id: "LOOP_B", via: "LOOP_A" }])).toBeNull();
  });

  it("lists a country's three largest hits", () => {
    const hits = [hit({ industryId: "AAA_1", country: "AAA", lossLowUsd: 5 }), hit({ industryId: "AAA_2", country: "AAA", lossLowUsd: 9 }), hit({ industryId: "BBB_1", country: "BBB", lossLowUsd: 50 })];
    expect(topHitsOf(hits, "AAA").map((h) => h.industryId)).toEqual(["AAA_2", "AAA_1"]);
  });
});
