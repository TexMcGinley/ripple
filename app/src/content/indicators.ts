// Text for the Indicators tab, built from data/model/indicators.json.
import indicatorData from "../../../data/model/indicators.json";
import { formatShare } from "@ripple/shared";
import type { IndicatorBlock, IndicatorTest, Indicators } from "@ripple/shared";

interface MagnetFile {
  hs6: string;
  year: number;
  hhi_extra_eu: number;
  world_export_hhi: number;
  tests: Record<string, boolean>;
  eu_tests_passed: number;
  china_world_share: number;
  china_shares: Record<string, { china_share: number; hhi: number; top_supplier: string }>;
}

interface ChipFile {
  hs6: string;
  year: number;
  hhi: number;
  china_share: number;
  top_supplier: string;
  tests: Record<string, boolean>;
  eu_tests_passed: number;
  flagged: boolean;
}

interface IndicatorFile {
  "850511": MagnetFile;
  chips_8541: ChipFile[];
  chips_854129_range: {
    hs6: string;
    years: number[];
    hhi_min: number;
    hhi_max: number;
    china_share_min: number;
    china_share_max: number;
  };
  source: string;
}

const data = indicatorData as unknown as IndicatorFile;

/** Wording follows the column names of the pipeline's EU screen. */
const TEST_LABELS: Record<string, string> = {
  hhi_gt_0_4: "Supplier concentration (HHI) above 0.4",
  extra_eu_share_gt_50pct: "More than 50% of supply comes from outside the EU",
  imports_gt_exports_extra: "EU imports from outside the EU exceed its exports to outside the EU",
  imports_gt_exports_total: "EU imports exceed its exports to all partners",
  oecd_hhi_gt_2x_world: "OECD test: HHI above twice the world export HHI",
};

const TEST_ORDER = Object.keys(TEST_LABELS);

function tests(raw: Record<string, boolean>): IndicatorTest[] {
  return TEST_ORDER.map((id) => ({ id, label: TEST_LABELS[id] ?? id, passed: raw[id] === true }));
}

const SHARE_LABELS: Record<string, string> = {
  "EU27 (extra-EU imports)": "Extra-EU imports",
  Germany: "Germany",
  "United States": "United States",
  Japan: "Japan",
};

export function magnetsBlock(file: IndicatorFile = data): IndicatorBlock {
  const m = file["850511"];
  const t = tests(m.tests);
  const passed = t.filter((x) => x.passed).length;
  const euPassed = m.eu_tests_passed;
  return {
    product: m.hs6,
    productName: "rare earth magnets",
    year: m.year,
    hhi: m.hhi_extra_eu,
    tests: t,
    testsPassed: passed,
    flagged: euPassed >= 3,
    shares: Object.entries(m.china_shares).map(([key, v]) => ({
      label: SHARE_LABELS[key] ?? key,
      share: v.china_share,
      topSupplier: v.top_supplier,
    })),
    note: magnetsNote(file),
  };
}

/** "China supplies 88% of extra-EU imports, 82% of Germany's, ..." */
export function chinaSharesSentence(file: IndicatorFile = data): string {
  const s = file["850511"].china_shares;
  const get = (k: string): number => s[k]?.china_share ?? 0;
  return `China supplies ${formatShare(get("EU27 (extra-EU imports)"))} of extra-EU imports, ${formatShare(get("Germany"))} of Germany's, ${formatShare(get("United States"))} of the US's and ${formatShare(get("Japan"))} of Japan's.`;
}

export function magnetsNote(file: IndicatorFile = data): string {
  const m = file["850511"];
  const world2x = 2 * m.world_export_hhi;
  const miss = m.tests["oecd_hhi_gt_2x_world"] === true ? "" : ` The OECD test misses narrowly: HHI ${m.hhi_extra_eu.toFixed(2)} against ${world2x.toFixed(2)}, twice the world export HHI.`;
  const passed = Object.values(m.tests).filter(Boolean).length;
  return `Magnets pass ${passed} of 5 tests (HHI ${m.hhi_extra_eu.toFixed(2)}), so the EU screen flags them.${miss} ${chinaSharesSentence(file)}`;
}

/** Contrast block for chips (HS 854129). */
export function chipsBlock(file: IndicatorFile = data): IndicatorBlock {
  const c = file.chips_8541.find((x) => x.hs6 === "854129");
  if (!c) throw new Error("indicators.json has no 854129");
  const t = tests(c.tests);
  return {
    product: c.hs6,
    productName: "discrete semiconductors (HS 854129)",
    year: c.year,
    hhi: c.hhi,
    tests: t,
    testsPassed: t.filter((x) => x.passed).length,
    flagged: c.flagged,
    shares: [{ label: "China's share of extra-EU imports", share: c.china_share, topSupplier: c.top_supplier }],
    note: chipsNote(file),
  };
}

export function chipsNote(file: IndicatorFile = data): string {
  const r = file.chips_854129_range;
  const c = file.chips_8541.find((x) => x.hs6 === "854129");
  const flagged = c?.flagged ?? false;
  return `Chips (HS ${r.hs6}) are ${flagged ? "flagged" : "not flagged"}: HHI ${r.hhi_min.toFixed(2)} to ${r.hhi_max.toFixed(2)} and China ${formatShare(r.china_share_min)} to ${formatShare(r.china_share_max)} of extra-EU imports (${r.years[0]} to ${r.years[1]}). Magnets are the opposite case.`;
}

export function indicatorsContent(file: IndicatorFile = data): Indicators {
  return { primary: magnetsBlock(file), contrast: chipsBlock(file), source: file.source };
}

export type { IndicatorFile };
