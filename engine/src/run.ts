// One scenario run: first-hop shortfalls, then both bounds round by round.
// Method: README "Method in short" and the app's Learn panel, with the time model of
// docs/engine-cypher-spec.md section 3: flows are daily rates, every loss
// carries a window (days the receiver is short), and each hop's stock shortens
// the window. Results are USD lost during the shock.
// This engine is the reference for the Cypher engine in
// server/src/store/child/cypher-engine.mjs; keep the two in step.
import type { Assumptions, MoveFix as Fix, Shock } from "@ripple/shared";
import { durationOf } from "@ripple/shared";
import { compileAssumptions, type CompiledAssumptions } from "./assumptions.js";
import type { Model } from "./model.js";
import { compileStock, type CompiledStock } from "./stock.js";

export const DAYS_PER_YEAR = 365;

export const MAX_ROUNDS = 30;
export const TOLERANCE = 1e-6;
/**
 * Windows at or below this many days count as 0 (about 0.1 s). With whole-day
 * stocks a window can land exactly on a stock; summation order then decides
 * whether w - S is 0 or 1e-14, and the two engines must agree.
 */
export const WINDOW_EPS = 1e-6;
/** Runaway guard: share of industries at f >= 0.99 that triggers it. */
export const RUNAWAY_SHARE = 0.25;
export const RUNAWAY_F = 0.99;
/** Industries kept per round for the ripple view: the largest low-end additions. */
export const REACHED_TOP = 250;

export interface FirstHop {
  buyer: number;
  /** Flow from the source before the cut, USD. */
  flowUsd: number;
  /** Lost flow before substitution, USD. */
  lostUsd: number;
  /** Product shocks: the buyer's imports of the product from all sources (USD); 0 otherwise. */
  productDenUsd: number;
}

export interface FixApplied {
  fix: Fix;
  /** Amount actually moved after the caps, USD during the shock. */
  appliedUsd: number;
  /** Largest amount the caps allow, USD during the shock. */
  capUsd: number;
}

export interface RunOptions {
  /** Pruning: a delta travels on only if its USD is above this. 0 = exact. */
  thresholdUsd?: number;
  /** Stop after this many rounds (spec A5 step cap); at most MAX_ROUNDS. */
  maxRounds?: number;
}

/** One round of one bound. */
export interface BoundRound {
  n: number;
  addedUsd: number;
  /** Industries whose delta travelled on (USD above the threshold). */
  frontier: number;
  /** Deltas at or below the threshold: counted, not passed on. */
  untracedUsd: number;
}

/**
 * One industry a round reached (stored as a REACHED relationship): what it
 * lost this round and the sender whose contribution to it was largest.
 */
export interface ReachedRow {
  industry: number;
  /** Low-end USD added to this industry this round. */
  usdLow: number;
  /** High-end USD added to this industry this round. */
  usdHigh: number;
  /** Main incoming link this round: the sender (the source in round 1). */
  via: number;
}

export interface RoundLog {
  n: number;
  addedLowUsd: number;
  addedHighUsd: number;
  frontierLow: number;
  frontierHigh: number;
  untracedLowUsd: number;
  untracedHighUsd: number;
  /** Industries with a low-end addition this round. */
  reachedCount: number;
  /** The REACHED_TOP largest of them, largest first (ties by id). */
  reached: ReachedRow[];
}

export interface EngineResult {
  durationDays: number;
  thresholdUsd: number;
  source: number;
  /** "HS:<code>" for product shocks, else the source sector code. */
  supplierKey: string;
  directHitUsd: number;
  firstHops: FirstHop[];
  /** Effective (after substitution) first-hop shortfall per industry, annual USD. */
  firstEff: Float64Array;
  /** Effective first-hop shortfall as a daily rate (firstEff / 365). */
  firstRate: Float64Array;
  /** Days the first-hop buyer is short: max(0, D - its stock of the shocked supply). */
  firstWindow: Float64Array;
  /** Rate-weighted days short per industry, low and high end (0 when no loss). */
  windowLow: Float64Array;
  windowHigh: Float64Array;
  /**
   * Day each industry first runs short, low end: the earliest start over all
   * its deltas (D minus the longest window). 0 when it has no loss.
   */
  firstShortDay: Float64Array;
  stock: CompiledStock;
  untracedLowUsd: number;
  untracedHighUsd: number;
  rounds: RoundLog[];
  lossLow: Float64Array;
  lossHigh: Float64Array;
  /** Low-end loss by order: orders[i * 4 + k], k = 0..3 (1st, 2nd, 3rd, further). */
  orders: Float64Array;
  /** Low-end lost value on each link (model link order), USD. */
  linkLossLow: Float64Array;
  linkLossHigh: Float64Array;
  /** alloc_share * (1 - substitution share) for each link: what a path multiplies. */
  linkPass: Float64Array;
  /**
   * Cause of the high end per industry: -1 none (proportional), else an index
   * into criticalKeys.
   */
  highReason: Int16Array;
  criticalKeys: string[];
  roundsLow: number;
  roundsHigh: number;
  runawayGuard: boolean;
  fix: FixApplied | null;
  ms: number;
}

export function runScenario(
  model: Model,
  shock: Shock,
  assumptions: Assumptions,
  fix: Fix | null = null,
  options: RunOptions = {},
): EngineResult {
  const t0 = performance.now();
  const days = durationOf(shock);
  const threshold = Math.max(0, options.thresholdUsd ?? 0);
  const maxRounds = Math.max(1, Math.min(MAX_ROUNDS, Math.floor(options.maxRounds ?? MAX_ROUNDS)));
  const comp = compileAssumptions(model, assumptions);
  const first = firstHops(model, shock, assumptions);
  const stock = compileStock(model, assumptions.stock, first.supplierKey);
  const fixApplied = fix ? applyFix(model, first.hops, fix, days) : null;
  const S = model.sectorCodes.length;
  const m = model.linkBuyer.length;

  const linkPass = new Float64Array(m);
  for (let pos = 0; pos < m; pos++) {
    const sub = comp.subSector[model.sectorOf[model.linkSeller[pos]] * S + model.sectorOf[model.linkBuyer[pos]]];
    linkPass[pos] = model.linkAlloc[pos] * (1 - sub);
  }

  const firstEff = new Float64Array(model.n);
  const subFirst = firstSubstitution(model, comp, first.supplierKey);
  for (const h of first.hops) firstEff[h.buyer] += h.lostUsd * (1 - subFirst[model.sectorOf[h.buyer]]);
  const firstRate = new Float64Array(model.n);
  const firstWindow = new Float64Array(model.n);
  for (let j = 0; j < model.n; j++) {
    if (firstEff[j] === 0) continue;
    firstRate[j] = firstEff[j] / DAYS_PER_YEAR;
    firstWindow[j] = Math.max(0, days - stock.first[model.sectorOf[j]]);
  }

  const run: RunInput = { model, comp, stock, first, firstEff, firstRate, firstWindow, threshold, maxRounds };
  const low = propagate(run, "low", maxRounds);
  // The high run fills usdHigh on the industries the low run picked per round.
  let high = propagate(run, "high", maxRounds, low.reached);
  let runawayGuard = false;
  if (countAtCeiling(model, high.f) > RUNAWAY_SHARE * countWithOutput(model)) {
    for (const round of low.reached) for (const row of round) row.usdHigh = 0;
    high = propagate(run, "high", 3, low.reached);
    runawayGuard = true;
  }

  return {
    durationDays: days,
    thresholdUsd: threshold,
    source: first.source,
    supplierKey: first.supplierKey,
    directHitUsd: first.directHitUsd * (days / DAYS_PER_YEAR),
    firstHops: first.hops,
    firstEff,
    firstRate,
    firstWindow,
    windowLow: low.window,
    windowHigh: high.window,
    firstShortDay: firstShortDays(low.maxWindow, days),
    stock,
    untracedLowUsd: sumUntraced(low.log),
    untracedHighUsd: sumUntraced(high.log),
    rounds: mergeRounds(low, high.log),
    lossLow: low.loss,
    lossHigh: high.loss,
    orders: low.orders,
    linkLossLow: low.linkLoss,
    linkLossHigh: high.linkLoss,
    linkPass,
    highReason: high.reason,
    criticalKeys: high.criticalKeys,
    roundsLow: low.rounds,
    roundsHigh: high.rounds,
    runawayGuard,
    fix: fixApplied,
    ms: performance.now() - t0,
  };
}

interface FirstHopSet {
  source: number;
  supplierKey: string;
  directHitUsd: number;
  hops: FirstHop[];
}

function destinationSet(model: Model, destinations: Shock["destinations"], exclude: number): Set<number> {
  const set = new Set<number>();
  if (destinations === "all") {
    model.countryCodes.forEach((_, c) => c !== exclude && set.add(c));
  } else {
    for (const code of destinations) {
      const c = model.countryCodes.indexOf(code);
      if (c >= 0 && c !== exclude) set.add(c);
    }
  }
  return set;
}

export function firstHops(model: Model, shock: Shock, assumptions: Assumptions): FirstHopSet {
  const cut = Math.min(1, Math.max(0, shock.cut));
  if (shock.kind === "industry") {
    const src = model.indexOf.get(shock.source);
    if (src === undefined) throw new Error(`Unknown source industry ${shock.source}`);
    const home = model.countryOf[src];
    const outputMode = shock.mode === "output";
    const dest = destinationSet(model, shock.destinations, home);
    const hops: FirstHop[] = [];
    for (let pos = model.linkStart[src]; pos < model.linkStart[src + 1]; pos++) {
      const j = model.linkBuyer[pos];
      if (j === src) continue;
      if (!outputMode && !dest.has(model.countryOf[j])) continue;
      const v = model.linkValue[pos];
      hops.push({ buyer: j, flowUsd: v, lostUsd: cut * v, productDenUsd: 0 });
    }
    let direct = 0;
    if (outputMode) direct = cut * model.output[src];
    else {
      const C = model.countryCodes.length;
      for (const c of dest) direct += model.exports[src * C + c];
      direct *= cut;
    }
    return { source: src, supplierKey: model.sectorCodes[model.sectorOf[src]], directHitUsd: direct, hops };
  }

  const product = model.products.get(shock.product);
  if (!product) throw new Error(`Unknown product ${shock.product}`);
  const src = model.indexOf.get(`${shock.exporter}_${product.sourceSector}`);
  if (src === undefined) throw new Error(`Unknown exporter ${shock.exporter}`);
  const exporterCountry = model.countryCodes.indexOf(shock.exporter);
  const dest = destinationSet(model, shock.destinations, exporterCountry);
  const destCodes = new Set([...dest].map((c) => model.countryCodes[c]));
  const custom = assumptions.endUse.find((e) => e.product === product.hs6)?.shares ?? null;
  const sourceIdx = product.endUseSourceSectors
    .map((s) => model.indexOf.get(`${shock.exporter}_${s}`))
    .filter((i): i is number => i !== undefined);
  const hops: FirstHop[] = [];
  let direct = 0;
  for (const flow of product.flows) {
    if (flow.country === shock.exporter) continue;
    // Destinations outside the model (no ICIO country) still count in the direct hit.
    const inModel = model.countryCodes.includes(flow.country);
    if (inModel && !destCodes.has(flow.country)) continue;
    if (!inModel && shock.destinations !== "all") continue;
    const lost = cut * flow.valueUsd;
    direct += lost;
    if (!inModel) continue;
    const weights = endUseWeights(model, product, flow.country, sourceIdx, custom);
    for (const [j, w] of weights) {
      hops.push({ buyer: j, flowUsd: flow.valueUsd * w, lostUsd: lost * w, productDenUsd: flow.importerTotalUsd * w });
    }
  }
  return { source: src, supplierKey: `HS:${product.hs6}`, directHitUsd: direct, hops };
}

/**
 * Weights of a product's user industries in one importing country, summing to 1.
 * Default: the exporter's source industries' sales to each user industry.
 * Fallback when those sales are all zero (pruned): output of the user industries.
 */
function endUseWeights(
  model: Model,
  product: { userSectors: string[] },
  country: string,
  sourceIdx: number[],
  custom: { sector: string; share: number }[] | null,
): [number, number][] {
  const users: [number, string][] = [];
  const sectors = custom ? custom.filter((s) => s.share > 0).map((s) => s.sector) : product.userSectors;
  for (const s of sectors) {
    const j = model.indexOf.get(`${country}_${s}`);
    if (j !== undefined) users.push([j, s]);
  }
  if (users.length === 0) return [];
  let raw: number[];
  if (custom) {
    raw = users.map(([, s]) => custom.find((c) => c.sector === s)?.share ?? 0);
  } else {
    raw = users.map(([j]) => {
      let v = 0;
      for (const src of sourceIdx) {
        for (let pos = model.linkStart[src]; pos < model.linkStart[src + 1]; pos++) {
          if (model.linkBuyer[pos] === j) v += model.linkValue[pos];
        }
      }
      return v;
    });
    if (raw.every((v) => v === 0)) raw = users.map(([j]) => model.output[j]);
  }
  const total = raw.reduce((a, b) => a + b, 0);
  if (total <= 0) return [];
  return users.map(([j], k) => [j, (raw[k] as number) / total]);
}

function firstSubstitution(model: Model, comp: CompiledAssumptions, supplierKey: string): Float64Array {
  const S = model.sectorCodes.length;
  if (supplierKey.startsWith("HS:")) return comp.subProduct.get(supplierKey.slice(3)) ?? new Float64Array(S);
  const s = model.sectorIndex.get(supplierKey);
  const out = new Float64Array(S);
  if (s !== undefined) for (let b = 0; b < S; b++) out[b] = comp.subSector[s * S + b];
  return out;
}

/** Caps from requirements section 6: lost amount to the receiving side, remaining flow to the other. */
export function fixCap(hops: FirstHop[], from: number, to: number): number {
  const hTo = hops.find((h) => h.buyer === to);
  const hFrom = hops.find((h) => h.buyer === from);
  if (!hTo || !hFrom) return 0;
  return Math.max(0, Math.min(hTo.lostUsd, hFrom.flowUsd - hFrom.lostUsd));
}

/**
 * Hops are annual flows; the fix amount is USD during the shock, so it is
 * turned into the same annual flow first. With D = 365 nothing changes.
 */
function applyFix(model: Model, hops: FirstHop[], fix: Fix, days: number): FixApplied {
  const from = model.indexOf.get(fix.from);
  const to = model.indexOf.get(fix.to);
  if (from === undefined || to === undefined) throw new Error("Unknown industry in fix");
  if (from === to) throw new Error("A fix needs two different industries");
  const toShock = days / DAYS_PER_YEAR;
  const cap = fixCap(hops, from, to);
  const applied = Math.max(0, Math.min(fix.amountUsd / toShock, cap));
  for (const h of hops) {
    if (h.buyer === to) h.lostUsd -= applied;
    if (h.buyer === from) h.lostUsd += applied;
  }
  return { fix, appliedUsd: applied * toShock, capUsd: cap * toShock };
}

interface BoundResult {
  loss: Float64Array;
  orders: Float64Array;
  linkLoss: Float64Array;
  f: Float64Array;
  window: Float64Array;
  /** Longest window over this bound's deltas, per industry. */
  maxWindow: Float64Array;
  /** Low bound only: per round, the industries reached (see ReachedRow). */
  reached: ReachedRow[][];
  reachedCount: number[];
  reason: Int16Array;
  criticalKeys: string[];
  rounds: number;
  log: BoundRound[];
}

interface RunInput {
  model: Model;
  comp: CompiledAssumptions;
  stock: CompiledStock;
  first: FirstHopSet;
  firstEff: Float64Array;
  firstRate: Float64Array;
  firstWindow: Float64Array;
  threshold: number;
  maxRounds: number;
}

/**
 * One bound, round by round. Inflow per industry is a pair: a daily rate and
 * the sum of rate times window (USD over the shock), so the window of a
 * round's delta is the rate-weighted window of what arrived. A flow whose
 * window is 0 never happens and is dropped.
 */
function propagate(run: RunInput, bound: "low" | "high", critRounds: number, reachedLow: ReachedRow[][] = []): BoundResult {
  const { model, comp, stock, first, firstEff, firstRate, firstWindow, threshold, maxRounds } = run;
  const { n, output: x, sectorOf } = model;
  const S = model.sectorCodes.length;
  const K = comp.critSupplierSectors.length;
  const src = first.source;
  const loss = new Float64Array(n);
  const orders = new Float64Array(n * 4);
  const linkLoss = new Float64Array(model.linkBuyer.length);
  const f = new Float64Array(n);
  /** Low end: cumulative loss rate (capped at the output rate). */
  const lossRate = new Float64Array(n);
  /** Rate of the deltas that carried a window, for the rate-weighted window. */
  const windowRate = new Float64Array(n);
  const maxWindow = new Float64Array(n);
  const cumIn = new Float64Array(n);
  const critIn = new Float64Array(n * K);
  const critMax = new Float64Array(n);
  const critArg = new Int16Array(n).fill(-1);
  const productFrac = new Float64Array(n);
  const criticalKeys = comp.critSupplierSectors.map((s) => model.sectorCodes[s]);
  const productSlot = K; // reason index for the product itself
  criticalKeys.push(first.supplierKey);

  let inRate = new Float64Array(n);
  let inWusd = new Float64Array(n);
  const srcSector = model.sectorIndex.get(first.supplierKey);
  const firstSlot = srcSector === undefined ? -1 : comp.critSlotOfSector[srcSector];
  const critProduct = first.supplierKey.startsWith("HS:") ? comp.critProduct.get(first.supplierKey.slice(3)) : undefined;
  for (let j = 0; j < n; j++) {
    const rate = firstRate[j];
    const w = firstWindow[j];
    if (rate === 0 || w <= 0) continue;
    inRate[j] = rate;
    inWusd[j] = rate * w;
    if (bound === "high" && firstSlot >= 0) critIn[j * K + firstSlot] += rate;
  }
  if (bound === "high" && critProduct) {
    // The product is its own critical input: the share of the buyer's imports of it that is lost.
    const lostByBuyer = new Float64Array(n);
    const denByBuyer = new Float64Array(n);
    for (const h of first.hops) {
      lostByBuyer[h.buyer] += firstEff[h.buyer] > 0 ? h.lostUsd : 0;
      denByBuyer[h.buyer] += h.productDenUsd;
    }
    for (let j = 0; j < n; j++) {
      if (firstWindow[j] <= 0) continue;
      if (denByBuyer[j] > 0 && critProduct[sectorOf[j]] && lostByBuyer[j] > 0) {
        const sub = h0(firstEff[j], lostByBuyer[j]);
        productFrac[j] = Math.min(1, (lostByBuyer[j] * sub) / denByBuyer[j]);
      }
    }
  }

  let total = 0;
  let rounds = 0;
  const log: BoundRound[] = [];
  const dRate = new Float64Array(n);
  const dWin = new Float64Array(n);
  const dUsd = new Float64Array(n);
  // Main incoming link per receiver for the next round: the other sender with
  // the largest contribution (USD), ties to the smaller id; the receiver
  // itself only when it was its only sender. Round 1: the source.
  let bestFrom = new Int32Array(n).fill(src);
  let bestUsd = new Float64Array(n);
  let selfSent = new Uint8Array(n);
  const reached: ReachedRow[][] = [];
  const reachedCount: number[] = [];
  const viaOf = (j: number): number => {
    const b = bestFrom[j] ?? -1;
    if (b >= 0) return b;
    return selfSent[j] ? j : src;
  };
  for (let r = 1; r <= maxRounds; r++) {
    rounds = r;
    let roundTotal = 0;
    let frontier = 0;
    let untraced = 0;
    const orderSlot = Math.min(r, 4) - 1;
    for (let j = 0; j < n; j++) {
      dRate[j] = 0;
      dWin[j] = 0;
      dUsd[j] = 0;
      if (j === src || x[j] <= 0) continue;
      const inc = inRate[j];
      const w = inc > 0 ? inWusd[j] / inc : 0;
      const xr = x[j] / DAYS_PER_YEAR;
      if (bound === "low") {
        if (inc <= 0) continue;
        const d = Math.min(inc, xr - lossRate[j]);
        if (d <= 0) continue;
        lossRate[j] += d;
        dRate[j] = d;
      } else {
        if (inc <= 0 && !(r === 1 && productFrac[j] > 0)) continue;
        cumIn[j] += inc;
        let fr = cumIn[j] / xr;
        if (r <= critRounds) {
          const sj = sectorOf[j];
          for (let k = 0; k < K; k++) {
            if (!comp.critBuyer[k * S + sj]) continue;
            const den = model.sectorInputs[j * S + comp.critSupplierSectors[k]] / DAYS_PER_YEAR;
            if (den <= 0) continue;
            const v = critIn[j * K + k] / den;
            if (v > critMax[j]) { critMax[j] = v; critArg[j] = k; }
          }
          if (productFrac[j] > critMax[j]) { critMax[j] = productFrac[j]; critArg[j] = productSlot; }
        }
        fr = Math.min(1, Math.max(fr, critMax[j]));
        if (fr <= f[j]) continue;
        dRate[j] = (fr - f[j]) * xr;
        f[j] = fr;
      }
      dWin[j] = w;
      dUsd[j] = dRate[j] * w;
      if (w > 0) windowRate[j] += dRate[j];
      if (w > maxWindow[j]) maxWindow[j] = w;
      loss[j] += dUsd[j];
      orders[j * 4 + orderSlot] += dUsd[j];
      roundTotal += dUsd[j];
      if (dUsd[j] > threshold) frontier++;
      else if (dUsd[j] > 0) untraced += dUsd[j];
    }
    total += roundTotal;
    log.push({ n: r, addedUsd: roundTotal, frontier, untracedUsd: untraced });
    if (bound === "low") {
      const picked = pickReached(model.ids, dUsd);
      reachedCount.push(picked.count);
      reached.push(picked.top.map((j) => ({ industry: j, usdLow: dUsd[j] ?? 0, usdHigh: 0, via: viaOf(j) })));
    } else {
      for (const row of reachedLow[r - 1] ?? []) row.usdHigh = dUsd[row.industry] ?? 0;
    }
    // A round that adds nothing ends the run, also when nothing was lost at all (total 0).
    if (roundTotal === 0 || roundTotal < TOLERANCE * total || r === maxRounds) break;

    inRate = new Float64Array(n);
    inWusd = new Float64Array(n);
    bestFrom = new Int32Array(n).fill(-1);
    bestUsd = new Float64Array(n);
    selfSent = new Uint8Array(n);
    for (let j = 0; j < n; j++) {
      if (!(dUsd[j] > threshold)) continue;
      const ratio = dRate[j] / x[j];
      const sj = sectorOf[j];
      const slot = bound === "high" ? comp.critSlotOfSector[sj] : -1;
      for (let pos = model.linkStart[j]; pos < model.linkStart[j + 1]; pos++) {
        const k = model.linkBuyer[pos];
        if (k === src) continue;
        const sk = sectorOf[k];
        const amt = model.linkValue[pos] * ratio * (1 - comp.subSector[sj * S + sk]);
        if (amt <= 0) continue;
        const wk = dWin[j] - stock.sector[sj * S + sk];
        if (wk <= WINDOW_EPS) continue;
        inRate[k] += amt;
        inWusd[k] += amt * wk;
        linkLoss[pos] += amt * wk;
        const c = amt * wk;
        const b = bestFrom[k] ?? -1;
        if (k === j) selfSent[k] = 1;
        else if (c > (bestUsd[k] ?? 0) || (c === bestUsd[k] && b >= 0 && (model.ids[j] ?? "") < (model.ids[b] ?? ""))) {
          bestUsd[k] = c;
          bestFrom[k] = j;
        }
        if (slot >= 0) critIn[k * K + slot] += amt;
      }
    }
  }

  // The high end's cause: a critical input when its share beats the proportional loss.
  const reason = new Int16Array(n).fill(-1);
  if (bound === "high") {
    for (let j = 0; j < n; j++) {
      if (x[j] > 0 && critArg[j] >= 0 && critMax[j] > cumIn[j] / (x[j] / DAYS_PER_YEAR)) reason[j] = critArg[j];
    }
  }
  const window = new Float64Array(n);
  for (let j = 0; j < n; j++) if (windowRate[j] > 0) window[j] = loss[j] / windowRate[j];
  return { loss, orders, linkLoss, f, window, maxWindow, reason, criticalKeys, rounds, log, reached, reachedCount };
}

/** Industries with an addition this round, and the REACHED_TOP largest (ties by id). */
export function pickReached(ids: readonly string[], usd: Float64Array): { count: number; top: number[] } {
  const hit: number[] = [];
  for (let j = 0; j < usd.length; j++) if ((usd[j] ?? 0) > 0) hit.push(j);
  hit.sort((a, b) => (usd[b] ?? 0) - (usd[a] ?? 0) || ((ids[a] ?? "") < (ids[b] ?? "") ? -1 : 1));
  return { count: hit.length, top: hit.slice(0, REACHED_TOP) };
}

function firstShortDays(maxWindow: Float64Array, days: number): Float64Array {
  const out = new Float64Array(maxWindow.length);
  for (let j = 0; j < maxWindow.length; j++) {
    const w = maxWindow[j] ?? 0;
    if (w > 0) out[j] = Math.max(0, days - w);
  }
  return out;
}

function sumUntraced(log: BoundRound[]): number {
  return log.reduce((a, r) => a + r.untracedUsd, 0);
}

function mergeRounds(lowBound: BoundResult, high: BoundRound[]): RoundLog[] {
  const low = lowBound.log;
  const count = Math.max(low.length, high.length);
  const out: RoundLog[] = [];
  for (let k = 0; k < count; k++) {
    const l = low[k];
    const h = high[k];
    out.push({
      n: k + 1,
      addedLowUsd: l?.addedUsd ?? 0,
      addedHighUsd: h?.addedUsd ?? 0,
      frontierLow: l?.frontier ?? 0,
      frontierHigh: h?.frontier ?? 0,
      untracedLowUsd: l?.untracedUsd ?? 0,
      untracedHighUsd: h?.untracedUsd ?? 0,
      reachedCount: lowBound.reachedCount[k] ?? 0,
      reached: lowBound.reached[k] ?? [],
    });
  }
  return out;
}

/** Substitution factor (1 - sub) recovered from effective vs raw first-hop loss. */
function h0(eff: number, raw: number): number {
  return raw > 0 ? eff / raw : 0;
}

function countAtCeiling(model: Model, f: Float64Array): number {
  let c = 0;
  for (let j = 0; j < model.n; j++) if (model.output[j] > 0 && f[j] >= RUNAWAY_F) c++;
  return c;
}

function countWithOutput(model: Model): number {
  let c = 0;
  for (let j = 0; j < model.n; j++) if (model.output[j] > 0) c++;
  return c;
}
