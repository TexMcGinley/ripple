import { describe, expect, it } from "vitest";
import presetsFile from "../../../stores/presets/presets.json";
import stockCoverFile from "../../../data/model/stock_cover.json";
import { parseStockCover } from "@ripple/shared";
import type { HitRow, ScenarioResults } from "@ripple/shared";
import { TAIWAN_PRESET, presetMetas, taiwanHeadline } from "./presets.js";
import { indicatorsContent, chinaSharesSentence } from "./indicators.js";
import { GLOSSARY, LIMITATIONS, dataAndMethod, howCalculated } from "./learn.js";
import { iso3FromNumeric } from "./isoNumeric.js";

function hit(id: string, low: number, high: number): HitRow {
  const [country, sector] = id.split("_") as [string, string];
  return {
    industryId: id, name: "motor vehicles", country, countryName: country, sector, outputUsd: 1e12,
    lossLowUsd: low, lossHighUsd: high, lossLowPct: low / 1e12, lossHighPct: high / 1e12,
    orderUsd: [low, 0, 0, 0], mainOrder: 1, direct: true, highReason: null,
    lossLowAnnualPct: low / 1e12, windowLowDays: 60, windowHighDays: 60, startDay: 0, firstShortDay: 0,
  };
}

function results(notes: string[] = []): ScenarioResults {
  return {
    scenario: presetMetas()[0]!,
    totals: {
      durationDays: 60, thresholdUsd: 0, untracedLowUsd: 0, untracedHighUsd: 0,
      directHitUsd: 2.3e9, knockOnLowUsd: 3.7e9, knockOnHighUsd: 5.5e12, worldOutputUsd: 2e14,
      worldPctLow: 0, worldPctHigh: 0, orderSplit: [1, 0, 0, 0], hitIndustries: 3, hitCountries: 3,
    },
    hits: [hit("JPN_C29", 5e7, 2e10), hit("USA_C29", 1.7e8, 4.5e11), hit("DEU_C29", 1.6e8, 3e11)],
    countries: [],
    ring: { nodes: [], edges: [], paths: [], shownShare: 0.45 },
    summary: "", caption: "", notes,
    engine: { kind: "cypher", ms: 100, roundsLow: 22, roundsHigh: 21, rounds: [] },
    firstHop: [],
  } as unknown as ScenarioResults;
}

describe("presets", () => {
  it("explains the graph, hidden exposure, settings and file actions", () => {
    const titles = howCalculated(results()).sections.map((s) => s.title);
    for (const title of ["The ripple graph", "Hidden exposure and the sorts", "Scenario settings", "Delete and export"]) {
      expect(titles).toContain(title);
    }
    const graph = howCalculated(results()).sections.find((s) => s.title === "The ripple graph")!.text;
    expect(graph).toContain("main supplier");
  });

  it("builds the agreed sentences and code lines", () => {
    expect(TAIWAN_PRESET.sentence).toBe("Taiwan cuts chip exports by 40% to all countries");
    expect(TAIWAN_PRESET.codeLine).toBe("TWN C26 \u00B7 \u221240% \u00B7 all countries");
    expect(TAIWAN_PRESET.factLine).toBe("Hypothetical cut, sized from 2024 data");
  });
  it("fills headlines from results", () => {
    expect(taiwanHeadline(results())).toBe("Knock-on USD 3.7B to 5,500B");
  });
  it("matches stores/presets/presets.json", () => {
    // If this fails, rewrite the file with JSON.stringify(presetMetas(), null, 2).
    expect(presetsFile).toEqual(presetMetas(parseStockCover(stockCoverFile)));
  });
});


describe("indicators", () => {
  it("flags magnets and not chips", () => {
    const i = indicatorsContent();
    expect(i.primary.flagged).toBe(true);
    expect(i.primary.testsPassed).toBe(4);
    expect(i.primary.hhi).toBeCloseTo(0.78, 2);
    expect(i.primary.note).toContain("OECD test misses narrowly");
    expect(i.contrast?.flagged).toBe(false);
    expect(i.contrast?.note).toContain("HHI 0.16 to 0.18");
    expect(i.contrast?.note).toContain("28% to 32%");
  });
  it("states the China shares", () => {
    expect(chinaSharesSentence()).toBe(
      "China supplies 88% of extra-EU imports, 82% of Germany's, 74% of the US's and 28% of Japan's.",
    );
  });
});

describe("learn", () => {
  it("fills how it's calculated from results", () => {
    const h = howCalculated(results());
    const text = h.sections.map((s) => s.text).join(" ");
    expect(text).toContain("22 steps at the low end and 21 at the high end");
    expect(text).toContain("45%");
    expect(text).toContain("did not happen");
    const stock = h.sections.find((sec) => sec.title === "Days of stock")!.text;
    expect(stock).toContain("Measured");
    expect(stock).toContain("US values stand in for every country");
    expect(stock).toContain("finished goods is not counted");
    const g = howCalculated(results(["Runaway guard applied"]));
    expect(g.sections.map((s) => s.text).join(" ")).toContain("applied the critical rule only in steps 1 to 3");
    expect(g.notes).toEqual(["Runaway guard applied"]);
  });
  it("has limitations with a bias and the gas citation", () => {
    expect(LIMITATIONS.every((l) => l.biasText.length > 0)).toBe(true);
    expect(LIMITATIONS.some((l) => l.text.includes("Moll, Schularick and Zachmann 2023"))).toBe(true);
  });
  it("takes data counts from meta.json", () => {
    const d = dataAndMethod();
    const threshold = d.rows.find((r) => r.item === "Link threshold")!;
    expect(threshold.detail).toContain("338,516");
    expect(threshold.detail).toContain("38,243");
    expect(d.rows[0]!.licence).toBe("OECD Terms and Conditions");
  });
  it("gives each data source its edition and data year (run C3)", () => {
    const rows = dataAndMethod().rows;
    expect(rows[0]!.detail.startsWith("2026 edition. Year 2024. OECD.")).toBe(true);
    expect(rows[1]!.detail.startsWith("HS22 V202601 edition. Year 2024. Gaulier")).toBe(true);
  });
  it("says industry averages dilute a cheap but critical input (run C3)", () => {
    const dilution = LIMITATIONS.find((l) => l.id === "dilution");
    expect(dilution?.bias).toBe("understates");
    expect(dilution?.text).toContain("A chip worth a few dollars can stop a whole car");
  });
  it("defines every required term", () => {
    expect(GLOSSARY.map((g) => g.term)).toHaveLength(14);
    expect(GLOSSARY.map((g) => g.term)).toContain("Other regions");
    expect(GLOSSARY.map((g) => g.term)).not.toContain("Buys from the shock");
    expect(GLOSSARY.every((g) => g.example.length > 0)).toBe(true);
  });
  it("uses no banned words or em-dashes", () => {
    const all = JSON.stringify([LIMITATIONS, GLOSSARY, howCalculated(results()), dataAndMethod()]);
    expect(all).not.toMatch(/proportional bound|bottleneck bound|donor|receiver|\u2014|tonnes/i);
  });
});

describe("isoNumeric", () => {
  it("maps Taiwan and China", () => {
    expect(iso3FromNumeric("158")).toBe("TWN");
    expect(iso3FromNumeric(156)).toBe("CHN");
    expect(iso3FromNumeric("010")).toBeUndefined();
  });
});
