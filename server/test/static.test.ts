import { describe, expect, it } from "vitest";
import { fixtureBaseData } from "../src/data/fixture.js";
import { exportersResult, indicatorsResult, metaFromData, type StaticData } from "../src/data/static.js";

const staticData: StaticData = {
  exporters: {
    "111111": {
      year: 2024,
      world_exports_usd: 5e9,
      rows: [
        { iso3: "AAA", name: "Aland", value_usd: 3e9, world_share: 0.6, shocked: true },
        { iso3: "BBB", name: "Borduria", value_usd: 1e9, world_share: 0.2, shocked: false },
      ],
    },
  },
  indicators: {
    source: "fixture source",
    "850511": {
      hs6: "850511",
      year: 2024,
      hhi: 0.78,
      hhi_extra_eu: 0.78,
      tests: {
        hhi_gt_0_4: true,
        extra_eu_share_gt_50pct: true,
        imports_gt_exports_extra: true,
        imports_gt_exports_total: true,
        oecd_hhi_gt_2x_world: false,
      },
      eu_tests_passed: 4,
      china_shares: { Aland: { china_share: 0.8, hhi: 0.78, top_supplier: "Aland" } },
    },
    chips_8541: [
      {
        hs6: "854129",
        year: 2024,
        hhi: 0.17,
        china_share: 0.29,
        top_supplier: "AAA",
        tests: {
          hhi_gt_0_4: false,
          extra_eu_share_gt_50pct: true,
          imports_gt_exports_extra: true,
          imports_gt_exports_total: false,
          oecd_hhi_gt_2x_world: false,
        },
        eu_tests_passed: 1,
        flagged: false,
      },
    ],
  },
  modelMeta: {
    run_date: "2026-12-06",
    link_threshold: 0.001,
    display_threshold: 0.02,
    rows: { links: { count: 10, display_count: 4 } },
    data: [{ name: "Fixture data", licence: "none", credit: "none" }],
  },
};

describe("static pipeline outputs", () => {
  it("maps exporters to the shared result and sentence", () => {
    const result = exportersResult("111111", fixtureBaseData(), staticData);
    expect(result.year).toBe(2024);
    expect(result.rows.map((row) => row.iso3)).toEqual(["AAA", "BBB"]);
    expect(result.rows[0]?.shocked).toBe(true);
    expect(result.sentence).toContain("Borduria");
  });

  it("maps indicator tests, labels and the contrast block", () => {
    const chips = indicatorsResult("8541_8542", fixtureBaseData(), staticData);
    expect(chips.primary.product).toBe("854129");
    expect(chips.primary.tests.map((test) => test.label)).toEqual([
      "HHI above 0.4",
      "Over 50% from outside the EU",
      "Imports above exports (extra-EU)",
      "Imports above exports (all)",
      "OECD: HHI above twice the world's",
    ]);
    expect(chips.primary.flagged).toBe(false);
    expect(chips.primary.shares[0]?.topSupplier).toBe("Aland");
    expect(chips.contrast).toBeNull();
    expect(chips.insight).toBe(
      `Chips pass only ${chips.primary.testsPassed} of 5 EU screening tests, yet the ripple shows large knock-on losses: screening alone misses this.`,
    );

    const magnets = indicatorsResult("850511", fixtureBaseData(), staticData);
    expect(magnets.primary.testsPassed).toBe(4);
    expect(magnets.primary.flagged).toBe(true);
    expect(magnets.contrast?.product).toBe("854129");
  });

  it("builds meta with defaults and data versions", () => {
    const meta = metaFromData(fixtureBaseData(), [], staticData);
    expect(meta.data.links).toBe(10);
    expect(meta.data.displayLinks).toBe(4);
    expect(meta.data.runDate).toBe("2026-12-06");
    expect(meta.credits).toHaveLength(1);
    expect(meta.defaults.industry.critical.length).toBeGreaterThan(0);
    expect(meta.baseFile).toBe("stores/fixture.rl");
  });
});