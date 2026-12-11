import type { CountryTotal, HitRow, RingGraphData, Shock } from "@ripple/shared";
import { splitIndustryId } from "@ripple/shared";

export interface CountryArc {
  from: string;
  to: string;
  step: number;
}

/**
 * Turn the ring's industry paths into country arcs for the map. Links inside
 * one country are skipped, and repeated country pairs are drawn once, keeping
 * the earliest step.
 */
export function ringCountryArcs(ring: RingGraphData): CountryArc[] {
  const seen = new Map<string, CountryArc>();
  for (const path of ring.paths) {
    for (let index = 0; index < path.chain.length - 1; index += 1) {
      const fromId = path.chain[index];
      const toId = path.chain[index + 1];
      if (fromId === undefined || toId === undefined) continue;
      const from = splitIndustryId(fromId).country;
      const to = splitIndustryId(toId).country;
      if (!from || !to || from === to) continue;
      const key = `${from}->${to}`;
      if (!seen.has(key)) seen.set(key, { from, to, step: index });
    }
  }
  return [...seen.values()];
}

/** Country code of the shocked industry, or the exporter for a product shock. */
export function shockedCountry(shock: Shock): string | null {
  if (shock.kind === "industry") return splitIndustryId(shock.source).country || null;
  return shock.exporter || null;
}

/** Largest absolute loss share on the map for the chosen bound. */
export function maxAbsPct(countries: CountryTotal[], bound: "low" | "high"): number {
  let max = 0;
  for (const country of countries) {
    max = Math.max(max, Math.abs(bound === "low" ? country.pctLow : country.pctHigh));
  }
  return max;
}

/** Largest low-end hit in each country, keyed by country code. */
export function topHitByCountry(hits: HitRow[]): Map<string, string> {
  const top = new Map<string, string>();
  for (const hit of hits) {
    const current = top.get(hit.country);
    if (!current) {
      top.set(hit.country, hit.industryId);
      continue;
    }
    const currentHit = hits.find((entry) => entry.industryId === current);
    if (!currentHit || hit.lossLowUsd > currentHit.lossLowUsd) {
      top.set(hit.country, hit.industryId);
    }
  }
  return top;
}

// Atlas features used to stand in for neutral mock country codes, so the map
// can be exercised in mock mode. Real ISO3 results never use these.
const MOCK_ATLAS_IDS = [
  "156",
  "250",
  "276",
  "356",
  "392",
  "410",
  "124",
  "360",
  "643",
  "764",
  "704",
  "840",
];

/**
 * The atlas lookup, extended with stand-in shapes for country codes it does
 * not know (the neutral mock codes). Real-data codes pass through unchanged.
 */
export function atlasLookup(
  countries: CountryTotal[],
  base: Readonly<Record<string, string>>,
  mock = false,
): Record<string, string> {
  if (!mock) return { ...base };
  const known = new Set(Object.values(base));
  const unknown = countries.filter((country) => !known.has(country.iso3)).map((country) => country.iso3);
  if (unknown.length === 0) return { ...base };
  const merged: Record<string, string> = { ...base };
  unknown.forEach((code, index) => {
    const atlasId = MOCK_ATLAS_IDS[index];
    if (atlasId) merged[atlasId] = code;
  });
  return merged;
}
/** What the map colors countries by. */
export type MapMetric = "share" | "usd";

/** A country's value on the map: its loss share (positive) or its lost USD. */
export function mapValue(country: CountryTotal, bound: "low" | "high", metric: MapMetric): number {
  if (metric === "usd") return bound === "low" ? country.lossLowUsd : country.lossHighUsd;
  return Math.abs(bound === "low" ? country.pctLow : country.pctHigh);
}

/** Clean values for bin edges: 1, 2 and 5 times a power of ten. */
const CLEAN_STEPS = [1, 2, 5] as const;

function cleanLadder(value: number): number[] {
  const decade = Math.floor(Math.log10(value));
  const out: number[] = [];
  for (let d = decade - 1; d <= decade + 1; d++) for (const step of CLEAN_STEPS) out.push(step * Math.pow(10, d));
  return out;
}

/** The clean value nearest to a positive value, measured on a log scale. */
export function cleanRound(value: number): number {
  let best = value;
  let bestGap = Number.POSITIVE_INFINITY;
  for (const clean of cleanLadder(value)) {
    const gap = Math.abs(Math.log(clean / value));
    if (gap < bestGap - 1e-12) {
      best = clean;
      bestGap = gap;
    }
  }
  return best;
}

/** The smallest clean value at or above a positive value. */
export function cleanCeil(value: number): number {
  return cleanLadder(value).find((clean) => clean >= value * (1 - 1e-9)) ?? value;
}

/**
 * Equal-count bins: up to `count` bins that each hold about the same number of
 * the given values (the countries with a loss), with edges at clean values (1,
 * 2 or 5 times a power of ten). Each inner edge is the clean value near the
 * k-th quantile that leaves closest to k/count of the values below it. Returns
 * the edges, lowest first: 0, the inner edges, and the clean value at or above
 * the largest value. Few countries give fewer bins. [] when no value is above
 * zero.
 */
export function equalCountBins(values: readonly number[], count = 5): number[] {
  const sorted = values.filter((value) => value > 0 && Number.isFinite(value)).sort((a, b) => a - b);
  if (sorted.length === 0) return [];
  const top = cleanCeil(sorted[sorted.length - 1] as number);
  const below = (edge: number): number => sorted.filter((value) => value < edge).length;
  const edges = [0];
  for (let k = 1; k < count; k++) {
    const target = (k * sorted.length) / count;
    const at = Math.min(sorted.length - 1, Math.max(0, Math.round(target)));
    const quantile = sorted[at] as number;
    const last = edges[edges.length - 1] as number;
    let best: number | null = null;
    let bestScore = Number.POSITIVE_INFINITY;
    for (const clean of cleanLadder(quantile)) {
      if (clean <= last || clean >= top) continue;
      const n = below(clean);
      // Each bin must hold at least one country.
      if (n <= below(last) || n >= sorted.length) continue;
      // Closest count first; between equal counts, the value nearest the quantile.
      const score = Math.abs(n - target) + Math.abs(Math.log(clean / quantile)) * 1e-3;
      if (score < bestScore) {
        best = clean;
        bestScore = score;
      }
    }
    if (best !== null) edges.push(best);
  }
  edges.push(top);
  return edges;
}

/** Bin 0..count-1 of a value, or -1 for no loss. */
export function binOf(value: number, edges: readonly number[]): number {
  if (!(value > 0) || edges.length < 2) return -1;
  for (let k = edges.length - 2; k >= 1; k--) if (value >= (edges[k] as number)) return k;
  return 0;
}

/** The bins of one map: equal-count over the countries (not regions) with a loss. */
export function mapBins(countries: CountryTotal[], bound: "low" | "high", metric: MapMetric, count = 5): number[] {
  const values = countries.filter((country) => country.isEconomy).map((country) => mapValue(country, bound, metric));
  return equalCountBins(values, count);
}

/** How many countries (not regions) with a loss fall in each bin. */
export function binCounts(countries: CountryTotal[], bound: "low" | "high", metric: MapMetric, edges: readonly number[]): number[] {
  const counts = new Array<number>(Math.max(0, edges.length - 1)).fill(0);
  for (const country of countries) {
    if (!country.isEconomy) continue;
    const bin = binOf(mapValue(country, bound, metric), edges);
    if (bin >= 0) counts[bin] = (counts[bin] ?? 0) + 1;
  }
  return counts;
}

/**
 * Countries the map frames first: the shocked country plus the countries
 * that together hold `share` of the low-end loss, largest first, at most `max`.
 */
export function framedCountries(countries: CountryTotal[], shocked: string | null, share = 0.8, max = 10): string[] {
  const losing = countries.filter((c) => c.lossLowUsd > 0).sort((a, b) => b.lossLowUsd - a.lossLowUsd || a.iso3.localeCompare(b.iso3));
  const total = losing.reduce((sum, c) => sum + c.lossLowUsd, 0);
  const out: string[] = [];
  let held = 0;
  for (const country of losing) {
    if (out.length >= max || (total > 0 && held >= share * total)) break;
    out.push(country.iso3);
    held += country.lossLowUsd;
  }
  if (shocked && !out.includes(shocked)) out.unshift(shocked);
  return out;
}

export interface MapView {
  k: number;
  tx: number;
  ty: number;
}

/**
 * The view that frames a box (in projected map units) with padding, never
 * zoomed in further than `maxK` (one region) and never out past the world.
 * A box that spans most of the world shows the world.
 */
export function frameView(
  box: { x0: number; y0: number; x1: number; y1: number } | null,
  width: number,
  height: number,
  options: { padding?: number; maxK?: number; worldShare?: number } = {},
): MapView {
  const world: MapView = { k: 1, tx: 0, ty: 0 };
  if (!box || width <= 0 || height <= 0) return world;
  const padding = options.padding ?? 0.12;
  const maxK = options.maxK ?? 4;
  const bw = Math.max(1, box.x1 - box.x0);
  const bh = Math.max(1, box.y1 - box.y0);
  if (bw > (options.worldShare ?? 0.6) * width) return world;
  const k = Math.max(1, Math.min(maxK, (width * (1 - 2 * padding)) / bw, (height * (1 - 2 * padding)) / bh));
  const cx = (box.x0 + box.x1) / 2;
  const cy = (box.y0 + box.y1) / 2;
  return { k, tx: width / 2 - k * cx, ty: height / 2 - k * cy };
}

/** One hop of a route on the map: 1 is the hop out of the shock. */
export interface RouteHop {
  n: number;
  from: string;
  to: string;
  /** Both ends in one country: drawn as a numbered dot. */
  inside: boolean;
}

/** Hops of a route given as industry ids from the shock to the industry. */
export function routeHops(chain: readonly string[]): RouteHop[] {
  const hops: RouteHop[] = [];
  for (let index = 0; index < chain.length - 1; index++) {
    const from = splitIndustryId(chain[index] as string).country;
    const to = splitIndustryId(chain[index + 1] as string).country;
    hops.push({ n: index + 1, from, to, inside: from === to });
  }
  return hops;
}

/**
 * The route of an industry, from the shock to it, as the graph draws it. Each
 * step up takes the graph's main supplier where the industry is drawn
 * (`treeVia`), else the server's (largest stored lost link, `serverChain`);
 * once it meets a drawn industry the rest is the graph's own chain. Null when
 * no chain reaches the shock.
 */
export function routeChain(
  id: string,
  sourceId: string,
  treeVia: ReadonlyMap<string, string>,
  serverChain: readonly { id: string; via: string }[] | null,
): string[] | null {
  const serverVia = new Map((serverChain ?? []).map((entry) => [entry.id, entry.via]));
  const up: string[] = [];
  const seen = new Set<string>();
  let at = id;
  while (at !== sourceId) {
    if (seen.has(at)) return null;
    seen.add(at);
    up.push(at);
    const next = treeVia.get(at) ?? serverVia.get(at);
    if (next === undefined) return null;
    at = next;
  }
  return up.length > 0 ? [sourceId, ...up.reverse()] : null;
}

/** The largest hits of a country by low-end loss. */
export function topHitsOf(hits: HitRow[], country: string, count = 3): HitRow[] {
  return hits
    .filter((hit) => hit.country === country && hit.lossLowUsd > 0)
    .sort((a, b) => b.lossLowUsd - a.lossLowUsd || a.industryId.localeCompare(b.industryId))
    .slice(0, count);
}
