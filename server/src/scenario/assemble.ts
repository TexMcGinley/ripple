// Builds the API results (hits, countries, ring, totals, sentences) from one
// run's per-industry outcomes. Both sources feed it: results read from a
// scenario store with Cypher (the normal path) and the TypeScript engine
// (scenarios made before the Cypher engine).
import type {
  CountryTotal,
  EngineInfo,
  FirstHopRow,
  HitRow,
  OrderSplit,
  RingEdge,
  RingGraphData,
  RingNode,
  ScenarioMeta,
  ScenarioResults,
  Shock,
  Totals,
} from "@ripple/shared";
import {
  captionSentence,
  hiddenExposureSentence,
  isNoRipple,
  noRippleText,
  runawayNote,
  splitIndustryId,
  summarySentence,
  untracedNote,
} from "@ripple/shared";
import { shockExposure } from "../data/exposure.js";
import type { BaseData } from "../data/types.js";

export const HIT_MIN_HIGH_USD = 1e6;
export const RING_PATHS = 18;
const RING_LABELS = 8;
const DAYS_PER_YEAR = 365;

export interface IndustryOutcome {
  id: string;
  country: string;
  outputUsd: number;
  lossLowUsd: number;
  lossHighUsd: number;
  orders: OrderSplit;
  mainOrder: 1 | 2 | 3 | 4;
  /** Critical supplier key behind the high end, or null. */
  reasonKey: string | null;
  windowLowDays: number;
  windowHighDays: number;
  /** Earliest day short over all its losses (low end); 0 when not short. */
  firstShortDay: number;
}

export interface OutcomePath {
  chain: string[];
  usd: number;
}

export interface RunOutcome {
  sourceId: string;
  durationDays: number;
  thresholdUsd: number;
  directHitUsd: number;
  untracedLowUsd: number;
  untracedHighUsd: number;
  runawayGuard: boolean;
  /** Every industry, the source included. */
  industries: IndustryOutcome[];
  /** Largest supply paths, for the ring graph. */
  paths: OutcomePath[];
  firstHop: FirstHopRow[];
  engine: EngineInfo;
}

/** Short sentence used for high-end reasons, built from BaseData names. */
export function criticalReason(key: string, base: BaseData): string {
  if (key.startsWith("HS:")) {
    const hs6 = key.slice(3);
    const product = base.products.find((p) => p.hs6 === hs6);
    return `${product?.name ?? key} are a critical input`;
  }
  const sector = base.sectors.find((s) => s.code === key);
  return `${sector?.shortName ?? key} are a critical input`;
}

export function shockSector(shock: Shock, base: BaseData): string {
  if (shock.kind === "industry") return splitIndustryId(shock.source).sector;
  return base.products.find((p) => p.hs6 === shock.product)?.sourceSector ?? "";
}

/** "Rest of Eastern Asia electronics" for an industry shock, the product noun for a product shock. */
export function shockLabel(shock: Shock, base: BaseData): string {
  if (shock.kind === "product") return base.products.find((p) => p.hs6 === shock.product)?.noun ?? shock.product;
  const row = base.industries.find((entry) => entry.id === shock.source);
  return row ? `${row.countryName} ${row.name}` : shock.source;
}

/** 1..4: the order carrying most of a loss (ties go to the earlier order). */
export function mainOrderOf(orders: OrderSplit): 1 | 2 | 3 | 4 {
  let best = 0;
  for (let k = 1; k < 4; k++) if ((orders[k] ?? 0) > (orders[best] ?? 0)) best = k;
  return (best + 1) as 1 | 2 | 3 | 4;
}

function percent(loss: number, output: number): number {
  return output > 0 ? loss / output : 0;
}

function startDay(window: number, durationDays: number): number {
  return window > 0 ? Math.max(0, durationDays - window) : 0;
}

function buildHits(outcome: RunOutcome, base: BaseData): HitRow[] {
  const info = new Map(base.industries.map((row) => [row.id, row]));
  const toShock = outcome.durationDays / DAYS_PER_YEAR;
  const hits: HitRow[] = [];
  for (const row of outcome.industries) {
    if (row.id === outcome.sourceId || row.lossHighUsd < HIT_MIN_HIGH_USD) continue;
    const industry = info.get(row.id);
    if (!industry) continue;
    const shockOutput = row.outputUsd * toShock;
    hits.push({
      industryId: industry.id,
      name: industry.name,
      country: industry.country,
      countryName: industry.countryName,
      sector: industry.sector,
      outputUsd: row.outputUsd,
      lossLowUsd: row.lossLowUsd,
      lossHighUsd: row.lossHighUsd,
      lossLowPct: percent(row.lossLowUsd, shockOutput),
      lossHighPct: percent(row.lossHighUsd, shockOutput),
      lossLowAnnualPct: percent(row.lossLowUsd, row.outputUsd),
      windowLowDays: row.windowLowDays,
      windowHighDays: row.windowHighDays,
      startDay: startDay(row.windowLowDays, outcome.durationDays),
      firstShortDay: row.firstShortDay,
      orderUsd: row.orders,
      mainOrder: row.mainOrder,
      direct: row.mainOrder === 1,
      highReason: row.reasonKey ? criticalReason(row.reasonKey, base) : null,
    });
  }
  hits.sort((a, b) => b.lossLowUsd - a.lossLowUsd || b.lossHighUsd - a.lossHighUsd);
  return hits;
}

function buildCountries(outcome: RunOutcome, base: BaseData): CountryTotal[] {
  const toShock = outcome.durationDays / DAYS_PER_YEAR;
  const sums = new Map<string, { output: number; low: number; high: number }>();
  for (const row of outcome.industries) {
    const entry = sums.get(row.country) ?? { output: 0, low: 0, high: 0 };
    entry.output += row.outputUsd;
    if (row.id !== outcome.sourceId) {
      entry.low += row.lossLowUsd;
      entry.high += row.lossHighUsd;
    }
    sums.set(row.country, entry);
  }
  const names = new Map(base.countries.map((c) => [c.iso3, c]));
  return [...sums.entries()]
    .map(([iso3, s]) => ({
      iso3,
      name: names.get(iso3)?.name ?? iso3,
      outputUsd: s.output,
      lossLowUsd: s.low,
      lossHighUsd: s.high,
      pctLow: percent(s.low, s.output * toShock),
      pctHigh: percent(s.high, s.output * toShock),
      isEconomy: names.get(iso3)?.isEconomy ?? false,
    }))
    .sort((a, b) => b.lossLowUsd - a.lossLowUsd);
}

function buildRing(outcome: RunOutcome, base: BaseData, knockOnLowUsd: number): RingGraphData {
  const info = new Map(base.industries.map((row) => [row.id, row]));
  const byId = new Map(outcome.industries.map((row) => [row.id, row]));
  const paths = [...outcome.paths].sort((a, b) => b.usd - a.usd).slice(0, RING_PATHS);
  const nodeFor = (id: string, ring: 0 | 1 | 2 | 3, lossLowUsd: number): RingNode => {
    const industry = info.get(id);
    return {
      id,
      name: industry?.name ?? splitIndustryId(id).sector,
      country: industry?.country ?? "",
      countryName: industry?.countryName ?? "",
      ring,
      lossLowUsd,
      label: false,
    };
  };
  const nodes = new Map<string, RingNode>();
  nodes.set(outcome.sourceId, nodeFor(outcome.sourceId, 0, outcome.directHitUsd));
  const labelIds = new Set<string>([outcome.sourceId]);
  for (const path of paths.slice(0, RING_LABELS)) {
    const end = path.chain[path.chain.length - 1];
    if (end) labelIds.add(end);
  }
  let drawn = 0;
  for (const path of paths) {
    drawn += path.usd;
    for (const id of path.chain) {
      if (id === outcome.sourceId || nodes.has(id)) continue;
      const row = byId.get(id);
      const order = row?.mainOrder ?? 1;
      nodes.set(id, nodeFor(id, (order >= 4 ? 3 : order) as 1 | 2 | 3, row?.lossLowUsd ?? 0));
    }
  }
  for (const node of nodes.values()) node.label = labelIds.has(node.id);

  const edges = new Map<string, RingEdge>();
  for (const path of paths) {
    for (let at = 0; at < path.chain.length - 1; at++) {
      const from = path.chain[at] ?? "";
      const to = path.chain[at + 1] ?? "";
      if (!from || !to) continue;
      const key = `${from}->${to}`;
      const edge = edges.get(key);
      if (edge) edge.usd += path.usd;
      else edges.set(key, { from, to, usd: path.usd });
    }
  }
  return {
    nodes: [...nodes.values()],
    edges: [...edges.values()],
    paths: paths.map((path) => ({ chain: path.chain, usd: path.usd })),
    shownShare: knockOnLowUsd > 0 ? Math.min(1, drawn / knockOnLowUsd) : 0,
  };
}

function buildTotals(outcome: RunOutcome, hits: HitRow[]): Totals {
  let low = 0;
  let high = 0;
  let world = 0;
  const split: OrderSplit = [0, 0, 0, 0];
  for (const row of outcome.industries) {
    world += row.outputUsd;
    if (row.id === outcome.sourceId) continue;
    low += row.lossLowUsd;
    high += row.lossHighUsd;
    for (let k = 0; k < 4; k++) split[k] = (split[k] ?? 0) + (row.orders[k] ?? 0);
  }
  const worldShock = world * (outcome.durationDays / DAYS_PER_YEAR);
  // Step 2 and later: the low end from the industries' order split (the step bar's numbers), the high end
  // from the rounds (Round nodes in a scenario file), where round n is step n.
  const later = outcome.engine.rounds.filter((round) => round.n >= 2);
  const furtherLowUsd = split[1] + split[2] + split[3];
  const furtherHighUsd = later.length > 0 ? later.reduce((sum, round) => sum + round.addedHighUsd, 0) : null;
  return {
    durationDays: outcome.durationDays,
    thresholdUsd: outcome.thresholdUsd,
    untracedLowUsd: outcome.untracedLowUsd,
    untracedHighUsd: outcome.untracedHighUsd,
    directHitUsd: outcome.directHitUsd,
    knockOnLowUsd: low,
    knockOnHighUsd: high,
    worldOutputUsd: world,
    worldPctLow: worldShock > 0 ? (outcome.directHitUsd + low) / worldShock : 0,
    worldPctHigh: worldShock > 0 ? (outcome.directHitUsd + high) / worldShock : 0,
    orderSplit: split,
    furtherLowUsd,
    furtherHighUsd,
    hitIndustries: hits.length,
    hitCountries: new Set(hits.map((hit) => hit.country)).size,
    industriesHitAny: outcome.industries.filter((row) => row.id !== outcome.sourceId && row.lossLowUsd > 0).length,
  };
}

export function assembleResults(meta: ScenarioMeta, outcome: RunOutcome, base: BaseData): ScenarioResults {
  const hits = buildHits(outcome, base);
  const totals = buildTotals(outcome, hits);
  const ring = buildRing(outcome, base, totals.knockOnLowUsd);
  const notes: string[] = [];
  if (outcome.runawayGuard) notes.push(runawayNote());
  const untraced = untracedNote(outcome.untracedLowUsd, outcome.thresholdUsd);
  if (untraced) notes.push(untraced);
  const exposure = shockExposure(meta.shock, base);
  const summary = isNoRipple(totals)
    ? noRippleText(shockLabel(meta.shock, base), exposure)
    : `${summarySentence(hits, shockSector(meta.shock, base))} ${hiddenExposureSentence(hits)}`;
  return {
    scenario: meta,
    exposure,
    totals,
    hits,
    countries: buildCountries(outcome, base),
    ring,
    summary,
    caption: captionSentence(ring.paths.length, ring.shownShare),
    notes,
    engine: outcome.engine,
    firstHop: outcome.firstHop,
  };
}
