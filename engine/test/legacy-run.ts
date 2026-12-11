// Frozen copy of engine/src/run.ts before the time model (commit 9d46549).
// Only used by the invariant test: D = 365 and no stock must give these numbers.
import type { Assumptions, Fix, Shock } from "@ripple/shared";
import { compileAssumptions, type CompiledAssumptions } from "../src/assumptions.js";
import type { Model } from "../src/model.js";

export const MAX_ROUNDS = 30;
export const TOLERANCE = 1e-6;
/** Runaway guard: share of industries at f >= 0.99 that triggers it. */
export const RUNAWAY_SHARE = 0.25;
export const RUNAWAY_F = 0.99;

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
  /** Amount actually moved after the caps. */
  appliedUsd: number;
  capUsd: number;
}

export interface EngineResult {
  source: number;
  /** "HS:<code>" for product shocks, else the source sector code. */
  supplierKey: string;
  directHitUsd: number;
  firstHops: FirstHop[];
  /** Effective (after substitution) first-hop shortfall per industry. */
  firstEff: Float64Array;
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

export function runScenario(model: Model, shock: Shock, assumptions: Assumptions, fix: Fix | null = null): EngineResult {
  const t0 = performance.now();
  const comp = compileAssumptions(model, assumptions);
  const first = firstHops(model, shock, assumptions);
  const fixApplied = fix ? applyFix(model, first.hops, fix) : null;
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

  const low = propagate(model, comp, first, firstEff, "low", MAX_ROUNDS);
  let high = propagate(model, comp, first, firstEff, "high", MAX_ROUNDS);
  let runawayGuard = false;
  if (countAtCeiling(model, high.f) > RUNAWAY_SHARE * countWithOutput(model)) {
    high = propagate(model, comp, first, firstEff, "high", 3);
    runawayGuard = true;
  }

  return {
    source: first.source,
    supplierKey: first.supplierKey,
    directHitUsd: first.directHitUsd,
    firstHops: first.hops,
    firstEff,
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

function applyFix(model: Model, hops: FirstHop[], fix: Fix): FixApplied {
  const from = model.indexOf.get(fix.from);
  const to = model.indexOf.get(fix.to);
  if (from === undefined || to === undefined) throw new Error("Unknown industry in fix");
  if (from === to) throw new Error("A fix needs two different industries");
  const cap = fixCap(hops, from, to);
  const applied = Math.max(0, Math.min(fix.amountUsd, cap));
  for (const h of hops) {
    if (h.buyer === to) h.lostUsd -= applied;
    if (h.buyer === from) h.lostUsd += applied;
  }
  return { fix, appliedUsd: applied, capUsd: cap };
}

interface BoundResult {
  loss: Float64Array;
  orders: Float64Array;
  linkLoss: Float64Array;
  f: Float64Array;
  reason: Int16Array;
  criticalKeys: string[];
  rounds: number;
}

function propagate(
  model: Model,
  comp: CompiledAssumptions,
  first: FirstHopSet,
  firstEff: Float64Array,
  bound: "low" | "high",
  critRounds: number,
): BoundResult {
  const { n, output: x, sectorOf } = model;
  const S = model.sectorCodes.length;
  const K = comp.critSupplierSectors.length;
  const src = first.source;
  const loss = new Float64Array(n);
  const orders = new Float64Array(n * 4);
  const linkLoss = new Float64Array(model.linkBuyer.length);
  const f = new Float64Array(n);
  const cumIn = new Float64Array(n);
  const critIn = new Float64Array(n * K);
  const critMax = new Float64Array(n);
  const critArg = new Int16Array(n).fill(-1);
  const productFrac = new Float64Array(n);
  const criticalKeys = comp.critSupplierSectors.map((s) => model.sectorCodes[s]);
  const productSlot = K; // reason index for the product itself
  criticalKeys.push(first.supplierKey);

  let inflow = new Float64Array(n);
  const srcSector = model.sectorIndex.get(first.supplierKey);
  const firstSlot = srcSector === undefined ? -1 : comp.critSlotOfSector[srcSector];
  const critProduct = first.supplierKey.startsWith("HS:") ? comp.critProduct.get(first.supplierKey.slice(3)) : undefined;
  for (let j = 0; j < n; j++) {
    const eff = firstEff[j];
    if (eff === 0) continue;
    inflow[j] = eff;
    if (bound === "high" && firstSlot >= 0) critIn[j * K + firstSlot] += eff;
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
      if (denByBuyer[j] > 0 && critProduct[sectorOf[j]] && lostByBuyer[j] > 0) {
        const sub = h0(firstEff[j], lostByBuyer[j]);
        productFrac[j] = Math.min(1, (lostByBuyer[j] * sub) / denByBuyer[j]);
      }
    }
  }

  let total = 0;
  let rounds = 0;
  const delta = new Float64Array(n);
  for (let r = 1; r <= MAX_ROUNDS; r++) {
    rounds = r;
    let roundTotal = 0;
    const orderSlot = Math.min(r, 4) - 1;
    for (let j = 0; j < n; j++) {
      delta[j] = 0;
      if (j === src || x[j] <= 0) continue;
      const inc = inflow[j];
      if (bound === "low") {
        if (inc <= 0) continue;
        const d = Math.min(inc, x[j] - loss[j]);
        if (d <= 0) continue;
        delta[j] = d;
      } else {
        if (inc <= 0 && !(r === 1 && productFrac[j] > 0)) continue;
        cumIn[j] += inc;
        let fr = cumIn[j] / x[j];
        if (r <= critRounds) {
          const sj = sectorOf[j];
          for (let k = 0; k < K; k++) {
            if (!comp.critBuyer[k * S + sj]) continue;
            const den = model.sectorInputs[j * S + comp.critSupplierSectors[k]];
            if (den <= 0) continue;
            const v = critIn[j * K + k] / den;
            if (v > critMax[j]) { critMax[j] = v; critArg[j] = k; }
          }
          if (productFrac[j] > critMax[j]) { critMax[j] = productFrac[j]; critArg[j] = productSlot; }
        }
        fr = Math.min(1, Math.max(fr, critMax[j]));
        if (fr <= f[j]) continue;
        delta[j] = (fr - f[j]) * x[j];
        f[j] = fr;
      }
      loss[j] += delta[j];
      orders[j * 4 + orderSlot] += delta[j];
      roundTotal += delta[j];
    }
    total += roundTotal;
    if (roundTotal < TOLERANCE * total || r === MAX_ROUNDS) break;

    inflow = new Float64Array(n);
    for (let j = 0; j < n; j++) {
      const d = delta[j];
      if (d <= 0) continue;
      const ratio = d / x[j];
      const sj = sectorOf[j];
      const slot = bound === "high" ? comp.critSlotOfSector[sj] : -1;
      for (let pos = model.linkStart[j]; pos < model.linkStart[j + 1]; pos++) {
        const k = model.linkBuyer[pos];
        if (k === src) continue;
        const amt = model.linkValue[pos] * ratio * (1 - comp.subSector[sj * S + sectorOf[k]]);
        if (amt <= 0) continue;
        inflow[k] += amt;
        linkLoss[pos] += amt;
        if (slot >= 0) critIn[k * K + slot] += amt;
      }
    }
  }

  // The high end's cause: a critical input when its share beats the proportional loss.
  const reason = new Int16Array(n).fill(-1);
  if (bound === "high") {
    for (let j = 0; j < n; j++) {
      if (x[j] > 0 && critArg[j] >= 0 && critMax[j] > cumIn[j] / x[j]) reason[j] = critArg[j];
    }
  }
  return { loss, orders, linkLoss, f, reason, criticalKeys, rounds };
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
