// Neutral mock data for the app shell. Country names and codes here are made
// up on purpose (Aland, Bland, ...) so no real result is implied. Used when the
// URL has ?mock=1 or the server cannot be reached in development.
import {
  COMPARE_WORLD_LABEL,
  DEFAULT_RIPPLE_URL,
  applySettingPatch,
  captionSentence,
  compareSentence,
  effectiveSettings,
  exportersSentence,
  formatShare,
  hitSentence,
  previewSettings as buildSettingsPreview,
  readableScenarioName,
  settingSchema,
  settingsContext,
  shockSentence,
  splitIndustryId,
  summarySentence,
  uniqueScenarioName,
  validateSettingPatch,
} from "@ripple/shared";
import type {
  Assumptions,
  CompareRow,
  Comparison,
  CountryInfo,
  CountryTotal,
  CreateScenarioBody,
  CypherResult,
  ExportersResult,
  Fix,
  FixBody,
  HitDetail,
  HitRow,
  IndicatorBlock,
  Indicators,
  Meta,
  OrderSplit,
  PathNode,
  PathResult,
  PresetInfo,
  ProductInfo,
  RingEdge,
  RingGraphData,
  RingNode,
  RingPath,
  ScenarioMeta,
  ScenarioResults,
  ScenarioSettings,
  SectorInfo,
  SettingPatch,
  SettingsPatchBody,
  SettingsPreview,
  SettingsSchema,
  Shock,
  StockRule,
  Totals,
} from "@ripple/shared";
import type { RippleClient } from "./client";
import { buildLargeRippleRounds } from "../lib/ripple";

/** Mock scenarios last 90 days. */
const MOCK_DURATION_DAYS = 90;

const COUNTRIES: CountryInfo[] = [
  { iso3: "A1", name: "Aland", outputUsd: 2_200e9, isEconomy: true },
  { iso3: "B2", name: "Bland", outputUsd: 3_100e9, isEconomy: true },
  { iso3: "C3", name: "Cland", outputUsd: 1_400e9, isEconomy: true },
  { iso3: "D4", name: "Dland", outputUsd: 1_100e9, isEconomy: true },
  { iso3: "E5", name: "Eland", outputUsd: 900e9, isEconomy: true },
  { iso3: "F6", name: "Fland", outputUsd: 1_300e9, isEconomy: true },
];

const SECTORS: SectorInfo[] = [
  { code: "X", name: "parts", shortName: "parts", exportNoun: "parts" },
  { code: "Y", name: "assemblies", shortName: "assemblies", exportNoun: "assemblies" },
  { code: "Z", name: "machinery", shortName: "machinery", exportNoun: "machinery" },
  { code: "W", name: "vehicles", shortName: "vehicles", exportNoun: "vehicles" },
  { code: "V", name: "electronics", shortName: "electronics", exportNoun: "electronics" },
];

const PRODUCTS: ProductInfo[] = [
  {
    hs6: "990001",
    name: "connector modules",
    noun: "connector modules",
    exporter: "B2",
    sourceSector: "X",
    userSectors: ["Y", "W"],
    exporterTotalUsd: 3.1e9,
    destinations: ["A1", "C3", "D4"],
  },
];

function countryInfo(iso3: string): CountryInfo | undefined {
  return COUNTRIES.find((c) => c.iso3 === iso3);
}

function countryName(iso3: string): string {
  return countryInfo(iso3)?.name ?? iso3;
}

function sectorInfo(code: string): SectorInfo | undefined {
  return SECTORS.find((s) => s.code === code);
}

function sectorShort(code: string): string {
  return sectorInfo(code)?.shortName ?? code;
}

function neutralStock(): StockRule[] {
  const days = (buyer: string, value: number): StockRule => ({
    supplier: "*",
    buyer,
    days: value,
    source: "Mock survey",
    year: 2019,
    placeholder: false,
    setBy: "default",
    basis: "measured",
    method: `${value} days in 2019 (mock).`,
  });
  return [
    {
      supplier: "X",
      buyer: "*",
      days: 40,
      source: "Mock survey",
      year: 2019,
      placeholder: false,
      setBy: "default",
      basis: "measured",
      method: "40 days in 2019 (mock).",
      active: "normal",
      options: [
        { name: "normal", label: "Normal", days: 40, year: 2019, basis: "measured", source: "Mock survey", method: "40 days in 2019 (mock)." },
        { name: "thin", label: "Thin", days: 5, year: 2021, basis: "measured", source: "Mock survey", method: "5 days in 2021 (mock)." },
      ],
    },
    days("Y", 30),
    days("Z", 3),
    days("W", 30),
    days("V", 30),
  ];
}

function neutralAssumptions(): Assumptions {
  return {
    critical: [
      { supplier: "X", buyer: "Y", on: true, setBy: "default" },
      { supplier: "X", buyer: "W", on: true, setBy: "default" },
    ],
    substitution: [],
    endUse: [{ product: "990001", shares: null }],
    stock: neutralStock(),
  };
}

/* ------------------------------------------------------------------ results */

interface HitDef {
  country: string;
  sector: string;
  low: number;
  high: number;
  output: number;
  weights: readonly [number, number, number, number];
  highReason: string | null;
}

// Sorted here to make the fixture easy to read; buildHits sorts again.
const HIT_DEFS: HitDef[] = [
  { country: "B2", sector: "Y", low: 48.2e9, high: 137e9, output: 2_835e9, weights: [0.58, 0.21, 0.12, 0.09], highReason: "its assemblies need parts that cannot be replaced" },
  { country: "C3", sector: "Y", low: 6.1e9, high: 19e9, output: 244e9, weights: [0.6, 0.18, 0.1, 0.12], highReason: "no replacement is found for its parts" },
  { country: "D4", sector: "Y", low: 5.4e9, high: 14.7e9, output: 245e9, weights: [0.55, 0.22, 0.13, 0.1], highReason: "no replacement is found for its parts" },
  { country: "E5", sector: "Y", low: 4.7e9, high: 12.9e9, output: 247e9, weights: [0.62, 0.16, 0.1, 0.12], highReason: "no replacement is found for its parts" },
  { country: "F6", sector: "Y", low: 4.1e9, high: 11.3e9, output: 342e9, weights: [0.57, 0.2, 0.1, 0.13], highReason: "no replacement is found for its parts" },
  { country: "A1", sector: "Y", low: 2.9e9, high: 8.5e9, output: 207e9, weights: [0.6, 0.19, 0.09, 0.12], highReason: "no replacement is found for its parts" },
  { country: "B2", sector: "Z", low: 18e9, high: 40e9, output: 900e9, weights: [0.28, 0.36, 0.2, 0.16], highReason: null },
  { country: "C3", sector: "X", low: 12e9, high: 30e9, output: 400e9, weights: [0.3, 0.34, 0.2, 0.16], highReason: null },
  { country: "D4", sector: "W", low: 9e9, high: 22e9, output: 300e9, weights: [0.26, 0.38, 0.2, 0.16], highReason: null },
  { country: "E5", sector: "V", low: 7e9, high: 16e9, output: 350e9, weights: [0.2, 0.28, 0.34, 0.18], highReason: null },
  { country: "F6", sector: "Z", low: 5e9, high: 12e9, output: 250e9, weights: [0.22, 0.3, 0.3, 0.18], highReason: null },
  { country: "A1", sector: "W", low: 3e9, high: 7e9, output: 150e9, weights: [0.24, 0.29, 0.29, 0.18], highReason: null },
  { country: "B2", sector: "W", low: 8e9, high: 18e9, output: 320e9, weights: [0.27, 0.35, 0.22, 0.16], highReason: null },
  { country: "C3", sector: "Z", low: 7e9, high: 15e9, output: 350e9, weights: [0.18, 0.3, 0.34, 0.18], highReason: null },
  { country: "D4", sector: "V", low: 6e9, high: 13e9, output: 300e9, weights: [0.2, 0.3, 0.32, 0.18], highReason: null },
  { country: "E5", sector: "X", low: 5e9, high: 11e9, output: 250e9, weights: [0.22, 0.28, 0.32, 0.18], highReason: null },
];

function buildHits(): HitRow[] {
  const hits = HIT_DEFS.map((def) => {
    const w = def.weights;
    const maxWeight = Math.max(w[0], w[1], w[2], w[3]);
    const found = w.findIndex((value) => value === maxWeight) + 1;
    const mainOrder = (found >= 1 && found <= 4 ? found : 4) as 1 | 2 | 3 | 4;
    const orderUsd: OrderSplit = [w[0] * def.low, w[1] * def.low, w[2] * def.low, w[3] * def.low];
    return {
      industryId: `${def.country}_${def.sector}`,
      name: sectorShort(def.sector),
      country: def.country,
      countryName: countryName(def.country),
      sector: def.sector,
      outputUsd: def.output,
      lossLowUsd: def.low,
      lossHighUsd: def.high,
      lossLowPct: def.low / def.output,
      lossHighPct: def.high / def.output,
      orderUsd,
      mainOrder,
      direct: mainOrder === 1,
      highReason: def.highReason,
      lossLowAnnualPct: (def.low / def.output) * (MOCK_DURATION_DAYS / 365),
      windowLowDays: MOCK_DURATION_DAYS - 20,
      windowHighDays: MOCK_DURATION_DAYS - 20,
      startDay: 20,
      firstShortDay: 5,
    } satisfies HitRow;
  });
  hits.sort((a, b) => b.lossLowUsd - a.lossLowUsd);
  return hits;
}

/** High-end multipliers implied by the mock's critical-input flags. */
function highScales(assumptions: Assumptions): Map<string, number> {
  const scales = new Map<string, number>();
  const multiply = (sector: string, factor: number): void => {
    scales.set(sector, (scales.get(sector) ?? 1) * factor);
  };
  for (const pair of assumptions.critical) {
    if (!pair.on || pair.setBy !== "user") continue;
    if (pair.supplier === "X" || pair.supplier === "HS:990001") multiply(pair.buyer, 1.25);
  }
  for (const pair of neutralAssumptions().critical) {
    const match = assumptions.critical.find(
      (entry) => entry.supplier === pair.supplier && entry.buyer === pair.buyer,
    );
    if (!match || !match.on) multiply(pair.buyer, 0.8);
  }
  return scales;
}

function applyAssumptions(hits: HitRow[], assumptions: Assumptions): HitRow[] {
  const scales = highScales(assumptions);
  return hits.map((hit) => {
    const factor = scales.get(hit.sector) ?? 1;
    if (Math.abs(factor - 1) < 1e-9) return hit;
    const high = hit.lossHighUsd * factor;
    return { ...hit, lossHighUsd: high, lossHighPct: high / hit.outputUsd };
  });
}

function scaleOrder(order: OrderSplit, factor: number): OrderSplit {
  return [order[0] * factor, order[1] * factor, order[2] * factor, order[3] * factor];
}

/**
 * Mock effect of a fix. Moving supply: the receiver loses less and the donor
 * more. More stock or other suppliers: every loss shrinks (illustrative).
 */
function applyFix(hits: HitRow[], fix: Fix): HitRow[] {
  if (fix.kind !== "move") {
    const factor = fix.kind === "substitution" ? 1 - fix.share : 0.8;
    return hits.map((hit) => ({
      ...hit,
      lossLowUsd: hit.lossLowUsd * factor,
      lossHighUsd: hit.lossHighUsd * factor,
      lossLowPct: hit.lossLowPct * factor,
      lossHighPct: hit.lossHighPct * factor,
      orderUsd: scaleOrder(hit.orderUsd, factor),
    }));
  }
  const adjusted = hits.map((hit) => {
    if (hit.industryId === fix.to) {
      const reduce = Math.min(hit.lossLowUsd, fix.amountUsd);
      const low = hit.lossLowUsd - reduce;
      const high = Math.max(low, hit.lossHighUsd - reduce);
      const factor = hit.lossLowUsd > 0 ? low / hit.lossLowUsd : 1;
      return {
        ...hit,
        lossLowUsd: low,
        lossHighUsd: high,
        lossLowPct: low / hit.outputUsd,
        lossHighPct: high / hit.outputUsd,
        orderUsd: scaleOrder(hit.orderUsd, factor),
      };
    }
    if (hit.industryId === fix.from) {
      const add = Math.min(fix.amountUsd, Math.max(0, hit.outputUsd - hit.lossLowUsd));
      const low = hit.lossLowUsd + add;
      const high = hit.lossHighUsd + add;
      const factor = hit.lossLowUsd > 0 ? low / hit.lossLowUsd : 1;
      return {
        ...hit,
        lossLowUsd: low,
        lossHighUsd: high,
        lossLowPct: low / hit.outputUsd,
        lossHighPct: high / hit.outputUsd,
        orderUsd: scaleOrder(hit.orderUsd, factor),
      };
    }
    return hit;
  });
  adjusted.sort((a, b) => b.lossLowUsd - a.lossLowUsd);
  return adjusted;
}

interface ShockSource {
  id: string;
  name: string;
  country: string;
  countryName: string;
  sector: string;
}

function shockSource(meta: ScenarioMeta): ShockSource {
  const shock = meta.shock;
  if (shock.kind === "industry") {
    const { country, sector } = splitIndustryId(shock.source);
    return {
      id: shock.source,
      name: sectorShort(sector),
      country,
      countryName: countryName(country),
      sector,
    };
  }
  const product = PRODUCTS.find((p) => p.hs6 === shock.product);
  const sector = product?.sourceSector ?? "X";
  return {
    id: `${shock.exporter}_${sector}`,
    name: product?.noun ?? "goods",
    country: shock.exporter,
    countryName: countryName(shock.exporter),
    sector,
  };
}

function buildCountries(hits: HitRow[]): CountryTotal[] {
  const byCountry = new Map<string, { low: number; high: number }>();
  for (const hit of hits) {
    const current = byCountry.get(hit.country) ?? { low: 0, high: 0 };
    current.low += hit.lossLowUsd;
    current.high += hit.lossHighUsd;
    byCountry.set(hit.country, current);
  }
  return COUNTRIES.map((country) => {
    const totals = byCountry.get(country.iso3);
    const low = totals?.low ?? 0;
    const high = totals?.high ?? 0;
    return {
      iso3: country.iso3,
      name: country.name,
      outputUsd: country.outputUsd,
      lossLowUsd: low,
      lossHighUsd: high,
      pctLow: low / country.outputUsd,
      pctHigh: high / country.outputUsd,
      isEconomy: country.isEconomy,
    };
  });
}

function buildRing(source: ShockSource, hits: HitRow[]): RingGraphData {
  const nodes: RingNode[] = [
    {
      id: source.id,
      name: source.name,
      country: source.country,
      countryName: source.countryName,
      ring: 0,
      lossLowUsd: 0,
      label: true,
    },
  ];
  const hitNodes = hits.filter((hit) => hit.industryId !== source.id);
  hitNodes.forEach((hit, index) => {
    const ring: 1 | 2 | 3 = hit.mainOrder === 4 ? 3 : hit.mainOrder;
    nodes.push({
      id: hit.industryId,
      name: hit.name,
      country: hit.country,
      countryName: hit.countryName,
      ring,
      lossLowUsd: hit.lossLowUsd,
      label: index < 6,
    });
  });

  const direct = hitNodes.filter((hit) => hit.direct);
  const indirect = hitNodes.filter((hit) => !hit.direct);
  const edges: RingEdge[] = [];
  for (const hit of direct) {
    edges.push({ from: source.id, to: hit.industryId, usd: hit.lossLowUsd * 0.55 });
  }
  if (direct.length > 0) {
    indirect.slice(0, 6).forEach((hit, index) => {
      const parent = direct[index % direct.length];
      if (parent) edges.push({ from: parent.industryId, to: hit.industryId, usd: hit.lossLowUsd * 0.35 });
    });
  }

  const paths: RingPath[] = [];
  const d0 = direct[0];
  const d1 = direct[1];
  const d2 = direct[2];
  const i0 = indirect[0];
  const i1 = indirect[1];
  if (d0) paths.push({ chain: [source.id, d0.industryId], usd: d0.lossLowUsd * 0.6 });
  if (d1) paths.push({ chain: [source.id, d1.industryId], usd: d1.lossLowUsd * 0.55 });
  if (d2) paths.push({ chain: [source.id, d2.industryId], usd: d2.lossLowUsd * 0.5 });
  if (d0 && i0) paths.push({ chain: [source.id, d0.industryId, i0.industryId], usd: i0.lossLowUsd * 0.45 });
  if (d1 && i1) paths.push({ chain: [source.id, d1.industryId, i1.industryId], usd: i1.lossLowUsd * 0.4 });
  if (d0) paths.push({ chain: [source.id, d0.industryId], usd: d0.lossLowUsd * 0.3 });

  return { nodes, edges, paths, shownShare: 0.45 };
}

const DETAIL_QUERY = `MATCH p = (s:Industry {id: $source})-[f:SHOCK_LINK]->(a:Industry)-[r:SUPPLIES*0..2]->(t:Industry {id: $target})
WHERE all(x IN r WHERE x.display)
WITH p, f.lost_low_usd * reduce(v = 1.0, x IN r | v * x.alloc_share) AS usd
RETURN [n IN nodes(p) | n.id] AS path, round(100 * usd / $total_effect) AS share_pct
ORDER BY usd DESC
LIMIT 5`;

function pathNode(id: string): PathNode {
  const { country, sector } = splitIndustryId(id);
  return {
    id,
    name: sectorShort(sector),
    country,
    countryName: countryName(country),
  };
}

function buildDetail(results: ScenarioResults, industryId: string): HitDetail {
  const index = results.hits.findIndex((hit) => hit.industryId === industryId);
  const row = results.hits[index];
  if (!row || index < 0) throw new Error(`Unknown industry: ${industryId}`);
  const rank = index + 1;
  const source = shockSource(results.scenario);
  const sourceNode = pathNode(source.id);
  const targetNode = pathNode(industryId);

  const used = new Set<string>([source.id, industryId]);
  const fallbacks = ["B2_X", "C3_Y", "D4_Z", "E5_W", "F6_V"];
  function nextVia(): PathNode {
    for (const id of fallbacks) {
      if (!used.has(id)) {
        used.add(id);
        return pathNode(id);
      }
    }
    return pathNode("A1_Y");
  }

  const shares = [0.34, 0.22, 0.09];
  const targets = [0.068, 0.022, 0.011];
  const paths: PathResult[] = [];
  for (let i = 0; i < 3; i += 1) {
    const via = nextVia();
    const chain = [sourceNode, via, targetNode];
    paths.push({
      chain,
      usd: row.lossLowUsd * (shares[i] ?? 0),
      share: shares[i] ?? 0,
      linkInputShares: [targets[i] ?? 0, (targets[i] ?? 0) / 3],
      startDay: 10 + i * 6,
    });
  }
  const otherShare = 1 - shares.reduce((sum, value) => sum + value, 0);
  const top = paths[0];
  const topLabel = top ? top.chain.map((node) => `${node.countryName} ${node.name}`).join(" \u2192 ") : null;

  return {
    row,
    rank,
    paths,
    otherShare,
    cypher: {
      query: DETAIL_QUERY,
      params: { source: source.id, target: industryId, total_effect: row.lossLowUsd },
      file: results.scenario.file,
      ms: 41,
      rows: paths.length,
    },
    sentence: hitSentence(row, rank, topLabel, top?.share ?? null),
  };
}

function assembleResults(meta: ScenarioMeta, inputHits: HitRow[]): ScenarioResults {
  const hits = [...inputHits].sort((a, b) => b.lossLowUsd - a.lossLowUsd);
  const source = shockSource(meta);

  let low = 0;
  let high = 0;
  let o1 = 0;
  let o2 = 0;
  let o3 = 0;
  let o4 = 0;
  for (const hit of hits) {
    low += hit.lossLowUsd;
    high += hit.lossHighUsd;
    o1 += hit.orderUsd[0];
    o2 += hit.orderUsd[1];
    o3 += hit.orderUsd[2];
    o4 += hit.orderUsd[3];
  }
  const directHitUsd = 85e9;
  const worldOutputUsd = 62_000e9;
  const totals: Totals = {
    durationDays: MOCK_DURATION_DAYS,
    thresholdUsd: 1e6,
    untracedLowUsd: low * 0.015,
    untracedHighUsd: high * 0.015,
    directHitUsd,
    knockOnLowUsd: low,
    knockOnHighUsd: high,
    worldOutputUsd,
    worldPctLow: (directHitUsd + low) / worldOutputUsd,
    worldPctHigh: (directHitUsd + high) / worldOutputUsd,
    orderSplit: [o1, o2, o3, o4],
    hitIndustries: hits.length,
    hitCountries: new Set(hits.map((hit) => hit.country)).size,
  };

  const ring = buildRing(source, hits);
  return {
    scenario: meta,
    totals,
    hits,
    countries: buildCountries(hits),
    ring,
    summary: summarySentence(hits, source.sector),
    caption: captionSentence(ring.paths.length, ring.shownShare),
    notes: [
      "Mock data: these numbers are illustrative and are not a real result.",
      "The high end uses Ripple's default critical inputs.",
      "The source industry takes no feedback losses.",
    ],
    engine: { kind: "cypher", ms: 412, roundsLow: 9, roundsHigh: 11, rounds: [] },
    firstHop: hits
      .filter((hit) => hit.direct)
      .map((hit) => ({ industryId: hit.industryId, flowUsd: hit.lossLowUsd * 1.4, lostUsd: hit.lossLowUsd })),
  };
}

function buildResults(meta: ScenarioMeta): ScenarioResults {
  return assembleResults(meta, applyAssumptions(buildHits(), meta.assumptions));
}

/* ------------------------------------------------------------- scenario meta */

function sentenceForShock(shock: Shock): string {
  if (shock.kind === "industry") {
    const { country, sector } = splitIndustryId(shock.source);
    const destinations =
      shock.destinations === "all" ? "all" : shock.destinations.map((code) => countryName(code));
    return shockSentence(
      countryName(country),
      sectorInfo(sector)?.exportNoun ?? sector,
      shock.cut,
      destinations,
    );
  }
  const product = PRODUCTS.find((p) => p.hs6 === shock.product);
  const destinations =
    shock.destinations === "all" ? "all" : shock.destinations.map((code) => countryName(code));
  return shockSentence(
    countryName(shock.exporter),
    product?.noun ?? "goods",
    shock.cut,
    destinations,
  );
}

function makeMeta(
  id: string,
  name: string,
  file: string,
  shock: Shock,
  sentence: string,
): ScenarioMeta {
  return {
    id,
    name,
    file,
    path: `scenarios/${file}`,
    parentId: null,
    created: "2026-12-06T12:00:00.000Z",
    shock,
    assumptions: neutralAssumptions(),
    fix: null,
    preset: true,
    sentence,
  };
}

const INDUSTRY_SHOCK: Shock = { kind: "industry", source: "A1_X", cut: 0.4, destinations: "all" };
const PRODUCT_SHOCK: Shock = { kind: "product", product: "990001", exporter: "B2", cut: 0.74, destinations: "all" };

const INDUSTRY_META = makeMeta(
  "aland-parts-40",
  "Aland parts",
  "aland-parts-40.rl",
  INDUSTRY_SHOCK,
  sentenceForShock(INDUSTRY_SHOCK),
);

const PRODUCT_META = makeMeta(
  "bland-modules-74",
  "Bland modules",
  "bland-modules-74.rl",
  PRODUCT_SHOCK,
  sentenceForShock(PRODUCT_SHOCK),
);

const CREDITS = [
  { name: "OECD ICIO 2024", licence: "OECD Terms and Conditions", credit: "OECD" },
  { name: "CEPII BACI HS22 2024", licence: "Etalab Open Licence 2.0", credit: "CEPII" },
  { name: "Natural Earth 1:110m", licence: "Public domain", credit: "Natural Earth" },
];

function presetFromMeta(
  meta: ScenarioMeta,
  codeLine: string,
  headline: string,
  factLine: string,
): PresetInfo {
  return {
    id: meta.id,
    title: meta.name,
    sentence: meta.sentence,
    file: meta.file,
    shock: meta.shock,
    codeLine,
    headline,
    factLine,
  };
}

const META: Meta = {
  presets: [
    presetFromMeta(
      INDUSTRY_META,
      `A1 X \u00b7 ${formatShare(0.4)} \u00b7 all countries`,
      "Knock-on USD 152B+",
      "Hypothetical cut, sized from 2024 data",
    ),
    presetFromMeta(
      PRODUCT_META,
      `B2 990001 \u00b7 ${formatShare(0.74)} \u00b7 all countries`,
      "Direct USD 2.3B \u00b7 screen: flagged",
      "Size of the mock drop",
    ),
  ],
  sectors: SECTORS,
  countries: COUNTRIES,
  products: PRODUCTS,
  defaults: { industry: neutralAssumptions(), product: neutralAssumptions() },
  data: {
    linkThreshold: 0.001,
    displayThreshold: 0.02,
    links: 338516,
    displayLinks: 38243,
    runDate: "2026-12-06",
  },
  credits: CREDITS,
  baseFile: "stores/base.rl",
};

/* ------------------------------------------------------------------- client */

function indicatorBlock(product: ProductInfo, hhi: number, flagged: boolean): IndicatorBlock {
  const tests = [
    { id: "share", label: "Top supplier share", passed: flagged },
    { id: "hhi", label: "Concentration (HHI)", passed: hhi >= 0.5 },
    { id: "substitutes", label: "Few substitutes", passed: flagged },
    { id: "spare", label: "No spare capacity", passed: flagged },
    { id: "trade", label: "Trade dependence", passed: false },
  ];
  return {
    product: product.hs6,
    productName: product.name,
    year: 2024,
    hhi,
    tests,
    testsPassed: tests.filter((test) => test.passed).length,
    flagged,
    shares: [{ label: "Top supplier", share: 0.62, topSupplier: "Aland" }],
    note: "Mock data: illustrative values, not a real result.",
  };
}

function compareChange(delta: number): CompareRow["change"] {
  if (Math.abs(delta) < 5e5) return "same";
  return delta < 0 ? "better" : "worse";
}

function compareRow(
  id: string,
  name: string,
  country: string,
  countryName: string,
  baseLowUsd: number,
  baseHighUsd: number,
  basePctLow: number,
  basePctHigh: number,
  fixLowUsd: number,
  fixHighUsd: number,
  fixPctLow: number,
  fixPctHigh: number,
): CompareRow {
  const deltaLowUsd = fixLowUsd - baseLowUsd;
  return {
    id,
    name,
    country,
    countryName,
    baseLowUsd,
    baseHighUsd,
    fixLowUsd,
    fixHighUsd,
    deltaLowUsd,
    deltaHighUsd: fixHighUsd - baseHighUsd,
    deltaLowPp: fixPctLow - basePctLow,
    deltaHighPp: fixPctHigh - basePctHigh,
    change: compareChange(deltaLowUsd),
  };
}

function slugify(name: string): string {
  return (
    name
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "scenario"
  );
}

export function createMockClient(): RippleClient {
  const scenarios: ScenarioMeta[] = [INDUSTRY_META, PRODUCT_META];
  const resultsById = new Map<string, ScenarioResults>();
  for (const scenario of scenarios) resultsById.set(scenario.id, buildResults(scenario));
  const fallback = buildResults(INDUSTRY_META);
  const usedIds = new Set(scenarios.map((scenario) => scenario.id));

  function nextId(name: string): string {
    const base = slugify(name);
    let id = base;
    let suffix = 2;
    while (usedIds.has(id)) {
      id = `${base}-${suffix}`;
      suffix += 1;
    }
    usedIds.add(id);
    return id;
  }

  function resultsFor(id: string): ScenarioResults {
    return resultsById.get(id) ?? fallback;
  }

  function metaById(id: string): ScenarioMeta {
    return scenarios.find((scenario) => scenario.id === id) ?? INDUSTRY_META;
  }

  function contextFor(meta: ScenarioMeta) {
    const defaults = meta.shock.kind === "product" ? META.defaults.product : META.defaults.industry;
    return settingsContext(meta, { assumptions: defaults, caps: meta.caps }, SECTORS, PRODUCTS, COUNTRIES);
  }

  function usedNames(): string[] {
    return scenarios.map((scenario) => scenario.name);
  }

  return {
    getMeta: async () => META,
    listScenarios: async () => scenarios,
    createScenario: async (body: CreateScenarioBody) => {
      const name = body.name.trim() || "scenario";
      const id = nextId(name);
      const file = `${id}.rl`;
      const meta: ScenarioMeta = {
        id,
        name,
        file,
        path: `scenarios/${file}`,
        parentId: body.parentId ?? null,
        created: new Date().toISOString(),
        shock: body.shock,
        assumptions: body.assumptions,
        fix: null,
        preset: false,
        sentence: sentenceForShock(body.shock),
      };
      const results = buildResults(meta);
      resultsById.set(id, results);
      scenarios.push(meta);
      return results;
    },
    getResults: async (id) => resultsFor(id),
    deleteScenario: async (id: string) => {
      const meta = scenarios.find((entry) => entry.id === id);
      if (!meta) throw new Error(`Unknown scenario: ${id}`);
      if (meta.preset) throw new Error("Presets cannot be deleted.");
      scenarios.splice(scenarios.findIndex((entry) => entry.id === id), 1);
      resultsById.delete(id);
      usedIds.delete(id);
    },
    exportScenario: async (id: string) => {
      const meta = scenarios.find((entry) => entry.id === id);
      if (!meta) throw new Error(`Unknown scenario: ${id}`);
      const blob = new Blob([`Mock scenario file: ${meta.file}\n`], { type: "application/octet-stream" });
      return { blob, filename: meta.file, path: meta.path };
    },
    getHit: async (id, industryId) => buildDetail(resultsFor(id), industryId),
    runCypher: async (id, query): Promise<CypherResult> => {
      const results = resultsFor(id);
      if (/\b(CREATE|MERGE|SET|DELETE|REMOVE|LOAD|CALL)\b/i.test(query)) {
        return {
          columns: [],
          rows: [],
          ms: 0,
          file: results.scenario.file,
          error: "Read-only: that statement is not allowed.",
        };
      }
      const rows = results.ring.paths.map((path) => ({
        path: path.chain,
        share_pct: Math.round((path.usd / Math.max(results.totals.knockOnLowUsd, 1)) * 1000) / 10,
      }));
      return { columns: ["path", "share_pct"], rows, ms: 41, file: results.scenario.file };
    },
    runFix: async (id: string, body: FixBody) => {
      const base = resultsFor(id);
      const name = body.name.trim() || `${base.scenario.name} fix 1`;
      const nextScenarioId = nextId(name);
      const file = `${nextScenarioId}.rl`;
      const meta: ScenarioMeta = {
        ...base.scenario,
        id: nextScenarioId,
        name,
        file,
        path: `scenarios/${file}`,
        parentId: base.scenario.id,
        fix: body.fix,
        preset: false,
        created: new Date().toISOString(),
      };
      const results = assembleResults(meta, applyFix(base.hits, body.fix));
      resultsById.set(nextScenarioId, results);
      scenarios.push(meta);
      return results;
    },
    compare: async (a: string, b: string): Promise<Comparison> => {
      const base = resultsFor(a);
      const fixed = resultsFor(b);

      const industryIds = new Set([
        ...base.hits.map((hit) => hit.industryId),
        ...fixed.hits.map((hit) => hit.industryId),
      ]);
      const industries = [...industryIds]
        .map((id) => {
          const before = base.hits.find((hit) => hit.industryId === id);
          const after = fixed.hits.find((hit) => hit.industryId === id);
          return compareRow(
            id,
            before?.name ?? after?.name ?? id,
            before?.country ?? after?.country ?? "",
            before?.countryName ?? after?.countryName ?? "",
            before?.lossLowUsd ?? 0,
            before?.lossHighUsd ?? 0,
            before?.lossLowPct ?? 0,
            before?.lossHighPct ?? 0,
            after?.lossLowUsd ?? 0,
            after?.lossHighUsd ?? 0,
            after?.lossLowPct ?? 0,
            after?.lossHighPct ?? 0,
          );
        })
        .sort((x, y) => y.baseLowUsd - x.baseLowUsd);

      const countryCodes = new Set([
        ...base.countries.map((country) => country.iso3),
        ...fixed.countries.map((country) => country.iso3),
      ]);
      const countries = [...countryCodes]
        .map((code) => {
          const before = base.countries.find((country) => country.iso3 === code);
          const after = fixed.countries.find((country) => country.iso3 === code);
          return compareRow(
            code,
            before?.name ?? after?.name ?? code,
            code,
            before?.name ?? after?.name ?? code,
            before?.lossLowUsd ?? 0,
            before?.lossHighUsd ?? 0,
            before?.pctLow ?? 0,
            before?.pctHigh ?? 0,
            after?.lossLowUsd ?? 0,
            after?.lossHighUsd ?? 0,
            after?.pctLow ?? 0,
            after?.pctHigh ?? 0,
          );
        })
        .filter((row) => row.baseLowUsd > 0 || row.fixLowUsd > 0)
        .sort((x, y) => y.baseLowUsd - x.baseLowUsd);

      const world = compareRow(
        "world",
        COMPARE_WORLD_LABEL,
        "",
        "",
        base.totals.knockOnLowUsd,
        base.totals.knockOnHighUsd,
        base.totals.worldPctLow,
        base.totals.worldPctHigh,
        fixed.totals.knockOnLowUsd,
        fixed.totals.knockOnHighUsd,
        fixed.totals.worldPctLow,
        fixed.totals.worldPctHigh,
      );
      const best = [...industries].sort((x, y) => x.deltaLowUsd - y.deltaLowUsd)[0];
      const worst = [...industries].sort((x, y) => y.deltaLowUsd - x.deltaLowUsd)[0];
      return {
        a: base.scenario,
        b: fixed.scenario,
        industries,
        countries,
        world,
        sentence: compareSentence(
          world.deltaLowUsd,
          best ? `${best.countryName} ${best.name}` : null,
          best?.deltaLowUsd ?? 0,
          worst ? `${worst.countryName} ${worst.name}` : null,
          worst?.deltaLowUsd ?? 0,
        ),
      };
    },
    getExporters: async (productCode: string): Promise<ExportersResult> => {
      const product = PRODUCTS.find((p) => p.hs6 === productCode) ?? PRODUCTS[0];
      if (!product) throw new Error(`Unknown product: ${productCode}`);
      const rows = [
        { iso3: "B2", name: "Bland", valueUsd: 3.1e9, worldShare: 0.62, shocked: true },
        { iso3: "A1", name: "Aland", valueUsd: 0.8e9, worldShare: 0.16, shocked: false },
        { iso3: "C3", name: "Cland", valueUsd: 0.5e9, worldShare: 0.1, shocked: false },
      ];
      return {
        product: product.hs6,
        productName: product.name,
        year: 2024,
        worldExportsUsd: 5e9,
        rows,
        sentence: exportersSentence(rows, product.name, 2024),
        source: "Mock data",
      };
    },
    getFlows: async (): Promise<{ country: string; valueUsd: number }[]> => [],
    getExposure: async () => [],
    getProgress: async () => null,
    getFocus: async (id, country) => {
      const hits = resultsFor(id).hits.filter((hit) => hit.country === country);
      return { country, countryName: hits[0]?.countryName ?? country, hitCount: hits.length, chains: [] };
    },
    getRoute: async (_id, industryId) => ({ id: industryId, source: "", chain: [] }),
    getRounds: async (id) => {
      const meta = scenarios.find((scenario) => scenario.id === id) ?? INDUSTRY_META;
      const source = shockSource(meta);
      const rounds = buildLargeRippleRounds(source.id);
      // Seed a few real mock hits so a node opens the detail panel, as the app does.
      const seed = resultsFor(id).hits.slice(0, 4).map((hit) => ({
        id: hit.industryId,
        name: hit.name,
        countryName: hit.countryName,
        usdLow: hit.lossLowUsd,
        usdHigh: hit.lossHighUsd,
        via: source.id,
        outputUsd: hit.outputUsd,
        firstShortDay: hit.firstShortDay,
      }));
      const first = rounds[0];
      if (first && seed.length > 0) {
        first.reached = [...seed, ...first.reached];
        first.reachedCount = Math.max(first.reachedCount, first.reached.length);
      }
      return rounds;
    },
    getUpstream: async (_id: string, industryId: string) => ({
      industryId,
      suppliers: [],
      cypher: { query: "", params: {}, file: "mock", ms: 0, rows: 0 },
    }),
    getSettingsSchema: async (): Promise<SettingsSchema> => ({ schema: settingSchema(contextFor(INDUSTRY_META)) }),
    // The mock has no agents: an empty log, and a placeholder path for the commands.
    getAgentActivity: async () => ({ entries: [], created: [] }),
    getAgentConnect: async () => ({
      repoPath: "/path/to/ripple",
      platform: "linux",
      url: DEFAULT_RIPPLE_URL,
      nodePath: "/usr/bin/node",
      mcpEntry: "/path/to/ripple/mcp/dist/index.js",
      mcpBuilt: true,
    }),
    getSettings: async (id): Promise<ScenarioSettings> => {
      const meta = metaById(id);
      const ctx = contextFor(meta);
      return {
        scenarioId: meta.id,
        name: uniqueScenarioName(readableScenarioName(meta.shock, meta.assumptions, ctx), usedNames()),
        schema: settingSchema(ctx),
        effective: effectiveSettings(ctx),
      };
    },
    previewSettings: async (id, patch: SettingPatch): Promise<SettingsPreview> => {
      const ctx = contextFor(metaById(id));
      const check = validateSettingPatch(ctx, patch);
      if (!check.ok) throw new Error(check.errors.join(" "));
      const preview = buildSettingsPreview(ctx, patch);
      preview.name = uniqueScenarioName(preview.name, usedNames());
      return preview;
    },
    runSettings: async (id: string, body: SettingsPatchBody): Promise<ScenarioResults> => {
      const parent = metaById(id);
      const ctx = contextFor(parent);
      const check = validateSettingPatch(ctx, body.patch);
      if (!check.ok) throw new Error(check.errors.join(" "));
      const applied = applySettingPatch(ctx, body.patch);
      const name =
        body.name?.trim() || uniqueScenarioName(readableScenarioName(applied.shock, applied.assumptions, ctx), usedNames());
      const scenarioId = nextId(name);
      const file = `${scenarioId}.rl`;
      const meta: ScenarioMeta = {
        id: scenarioId,
        name,
        file,
        path: `scenarios/${file}`,
        parentId: parent.id,
        created: new Date().toISOString(),
        shock: applied.shock,
        assumptions: applied.assumptions,
        fix: null,
        preset: false,
        sentence: sentenceForShock(applied.shock),
        caps: applied.caps,
      };
      const results = buildResults(meta);
      resultsById.set(scenarioId, results);
      scenarios.push(meta);
      return results;
    },
    getIndicators: async (productCode: string): Promise<Indicators> => {
      const product = PRODUCTS.find((p) => p.hs6 === productCode) ?? PRODUCTS[0];
      if (!product) throw new Error(`Unknown product: ${productCode}`);
      return {
        primary: indicatorBlock(product, 0.78, true),
        contrast: null,
        source: "Mock data",
      };
    },
  };
}