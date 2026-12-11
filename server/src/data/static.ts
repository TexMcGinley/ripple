// Reads the small committed pipeline outputs and maps them onto the shared
// exporters and indicators types. Missing files yield empty results rather
// than invented numbers.
import { readFileSync } from "node:fs";
import type {
  Credit,
  ExporterRow,
  ExportersResult,
  IndicatorBlock,
  IndicatorTest,
  Indicators,
  Meta,
  PresetInfo,
  StockRule,
} from "@ripple/shared";
import { defaultAssumptions, exportersSentence, screeningGapSentence } from "@ripple/shared";
import type { BaseData } from "./types.js";
import type { Paths } from "../config.js";

export interface RawExporter {
  iso3: string;
  name: string;
  value_usd: number;
  world_share: number;
  shocked: boolean;
}

export interface RawExportersEntry {
  year: number;
  world_exports_usd: number;
  rows: RawExporter[];
}

export type RawExporters = Record<string, RawExportersEntry>;

export interface RawIndicatorTests {
  hhi_gt_0_4?: boolean;
  extra_eu_share_gt_50pct?: boolean;
  imports_gt_exports_extra?: boolean;
  imports_gt_exports_total?: boolean;
  oecd_hhi_gt_2x_world?: boolean;
}

export interface RawIndicatorMarket {
  hs6: string;
  year: number;
  hhi: number;
  china_share?: number;
  top_supplier?: string;
  top_share?: number;
  hhi_extra_eu?: number;
  tests: RawIndicatorTests;
  eu_tests_passed: number;
  flagged?: boolean;
  china_shares?: Record<string, { china_share: number; hhi: number; top_supplier: string }>;
}

export interface RawIndicators {
  source?: string;
  "850511"?: RawIndicatorMarket;
  chips_8541?: RawIndicatorMarket[];
  [key: string]: unknown;
}

export interface RawModelMeta {
  run_date?: string;
  link_threshold?: number;
  display_threshold?: number;
  data?: { name: string; licence: string; credit: string }[];
  rows?: { links?: { count?: number; display_count?: number } };
}

export interface StaticData {
  exporters: RawExporters;
  indicators: RawIndicators;
  modelMeta: RawModelMeta | null;
}

function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asExporters(value: unknown): RawExporters {
  if (!isRecord(value)) return {};
  const out: RawExporters = {};
  for (const [product, entry] of Object.entries(value)) {
    if (!isRecord(entry) || !Array.isArray(entry.rows)) continue;
    out[product] = entry as unknown as RawExportersEntry;
  }
  return out;
}

function asIndicators(value: unknown): RawIndicators {
  return isRecord(value) ? (value as RawIndicators) : {};
}

function asModelMeta(value: unknown): RawModelMeta | null {
  return isRecord(value) ? (value as RawModelMeta) : null;
}

export function loadStaticData(paths: Paths): StaticData {
  return {
    exporters: asExporters(readJson(paths.exporters)),
    indicators: asIndicators(readJson(paths.indicators)),
    modelMeta: asModelMeta(readJson(paths.modelMeta)),
  };
}

export const EMPTY_STATIC_DATA: StaticData = { exporters: {}, indicators: {}, modelMeta: null };

function productName(hs6: string, base: BaseData): string {
  return base.products.find((p) => p.hs6 === hs6)?.name ?? hs6;
}

export function exportersResult(product: string, base: BaseData, staticData: StaticData): ExportersResult {
  const entry = staticData.exporters[product];
  const name = productName(product, base);
  if (!entry) {
    return {
      product,
      productName: name,
      year: 0,
      worldExportsUsd: 0,
      rows: [],
      sentence: `No exporter data is available for ${name}.`,
      source: "not available",
    };
  }
  const rows: ExporterRow[] = entry.rows.map((row) => ({
    iso3: row.iso3,
    name: row.name,
    valueUsd: row.value_usd,
    worldShare: row.world_share,
    shocked: row.shocked,
  }));
  return {
    product,
    productName: name,
    year: entry.year,
    worldExportsUsd: entry.world_exports_usd,
    rows,
    sentence: exportersSentence(rows, name, entry.year),
    source: "CEPII BACI HS22 V202601",
  };
}

const TEST_LABELS: { id: keyof RawIndicatorTests; label: string }[] = [
  { id: "hhi_gt_0_4", label: "HHI above 0.4" },
  { id: "extra_eu_share_gt_50pct", label: "Over 50% from outside the EU" },
  { id: "imports_gt_exports_extra", label: "Imports above exports (extra-EU)" },
  { id: "imports_gt_exports_total", label: "Imports above exports (all)" },
  { id: "oecd_hhi_gt_2x_world", label: "OECD: HHI above twice the world's" },
];

function indicatorTests(tests: RawIndicatorTests): IndicatorTest[] {
  return TEST_LABELS.map((test) => ({ id: test.id, label: test.label, passed: tests[test.id] === true }));
}

function countryName(code: string | undefined, base: BaseData): string {
  if (!code) return "";
  return base.countries.find((country) => country.iso3 === code)?.name ?? code;
}

function blockFromMagnets(raw: RawIndicatorMarket, base: BaseData): IndicatorBlock {
  const tests = indicatorTests(raw.tests ?? {});
  const shares = Object.entries(raw.china_shares ?? {}).map(([label, value]) => ({
    label,
    share: value.china_share,
    topSupplier: value.top_supplier,
  }));
  const testsPassed = raw.eu_tests_passed;
  const flagged = raw.flagged ?? testsPassed >= 4;
  return {
    product: raw.hs6,
    productName: productName("850511", base),
    year: raw.year,
    hhi: raw.hhi_extra_eu ?? raw.hhi,
    tests,
    testsPassed,
    flagged,
    shares,
    note: `${flagged ? "Flagged" : "Not flagged"}: ${testsPassed} of ${tests.length} EU tests passed.`,
  };
}

function blockFromChips(raw: RawIndicatorMarket, base: BaseData): IndicatorBlock {
  const tests = indicatorTests(raw.tests ?? {});
  const testsPassed = raw.eu_tests_passed;
  const flagged = raw.flagged ?? testsPassed >= 4;
  const top = countryName(raw.top_supplier, base);
  return {
    product: raw.hs6,
    productName: productName("8541_8542", base),
    year: raw.year,
    hhi: raw.hhi,
    tests,
    testsPassed,
    flagged,
    shares:
      raw.china_share === undefined
        ? []
        : [{ label: "China share", share: raw.china_share, topSupplier: top }],
    note: `${flagged ? "Flagged" : "Not flagged"}: ${testsPassed} of ${tests.length} EU tests passed.`,
  };
}

function magnetBlock(staticData: StaticData, base: BaseData): IndicatorBlock | null {
  const raw = staticData.indicators["850511"];
  return raw ? blockFromMagnets(raw, base) : null;
}

function chipsBlock(staticData: StaticData, base: BaseData): IndicatorBlock | null {
  const rows = staticData.indicators.chips_8541;
  if (!Array.isArray(rows)) return null;
  const raw = rows.find((row) => row.hs6 === "854129") ?? rows[0];
  return raw ? blockFromChips(raw, base) : null;
}

export function indicatorsResult(product: string, base: BaseData, staticData: StaticData): Indicators {
  const source = typeof staticData.indicators.source === "string" ? staticData.indicators.source : "not available";
  if (product === "8541_8542" || product === "854129") {
    // Chips stand alone (spec A6): no magnets card for contrast, one sentence on what the screen misses.
    const primary = chipsBlock(staticData, base);
    if (!primary) throw new Error(`No indicator data is available for ${product}`);
    return {
      primary,
      contrast: null,
      insight: screeningGapSentence("chips", primary.testsPassed, primary.tests.length),
      source,
    };
  }
  const primary = magnetBlock(staticData, base);
  if (!primary) throw new Error(`No indicator data is available for ${product}`);
  return { primary, contrast: chipsBlock(staticData, base), source };
}

export function metaFromData(
  base: BaseData,
  presets: PresetInfo[],
  staticData: StaticData,
  stock: StockRule[] = [],
): Meta {
  const raw = staticData.modelMeta;
  const credits: Credit[] = (raw?.data ?? []).map((row) => ({
    name: row.name,
    licence: row.licence,
    credit: row.credit,
  }));
  return {
    presets,
    sectors: base.sectors,
    countries: base.countries,
    products: base.products,
    defaults: {
      industry: { ...defaultAssumptions(), stock: stock.map((r) => ({ ...r })) },
      product: { ...defaultAssumptions(), stock: stock.map((r) => ({ ...r })) },
    },
    data: {
      linkThreshold: raw?.link_threshold ?? 0,
      displayThreshold: raw?.display_threshold ?? 0,
      links: raw?.rows?.links?.count ?? 0,
      displayLinks: raw?.rows?.links?.display_count ?? 0,
      runDate: raw?.run_date ?? "not available",
    },
    credits,
    baseFile: base.baseFile,
  };
}
