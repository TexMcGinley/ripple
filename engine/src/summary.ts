// Totals derived from one engine result: country sums, world totals, orders.
import type { Model } from "./model.js";
import type { EngineResult } from "./run.js";

export interface EngineTotals {
  directHitUsd: number;
  knockOnLowUsd: number;
  knockOnHighUsd: number;
  worldOutputUsd: number;
  /** Low-end knock-on by order: 1st, 2nd, 3rd, further. */
  orderSplit: [number, number, number, number];
}

export function totals(model: Model, res: EngineResult): EngineTotals {
  let low = 0;
  let high = 0;
  let world = 0;
  const split: [number, number, number, number] = [0, 0, 0, 0];
  for (let j = 0; j < model.n; j++) {
    world += model.output[j];
    if (j === res.source) continue;
    low += res.lossLow[j];
    high += res.lossHigh[j];
    for (let k = 0; k < 4; k++) split[k] += res.orders[j * 4 + k];
  }
  return { directHitUsd: res.directHitUsd, knockOnLowUsd: low, knockOnHighUsd: high, worldOutputUsd: world, orderSplit: split };
}

export interface EngineCountryTotal {
  country: number;
  outputUsd: number;
  lossLowUsd: number;
  lossHighUsd: number;
}

/** Knock-on losses summed per country (the shocked industry itself is excluded). */
export function countryTotals(model: Model, res: EngineResult): EngineCountryTotal[] {
  const C = model.countryCodes.length;
  const out = model.countryCodes.map((_, c) => ({ country: c, outputUsd: 0, lossLowUsd: 0, lossHighUsd: 0 }));
  for (let j = 0; j < model.n; j++) {
    const row = out[model.countryOf[j]];
    if (!row) continue;
    row.outputUsd += model.output[j];
    if (j === res.source) continue;
    row.lossLowUsd += res.lossLow[j];
    row.lossHighUsd += res.lossHigh[j];
  }
  return out.slice(0, C);
}

/** 1..4: the order carrying most of an industry's low-end loss. */
export function mainOrder(res: EngineResult, j: number): 1 | 2 | 3 | 4 {
  let best = 0;
  for (let k = 1; k < 4; k++) if (res.orders[j * 4 + k] > res.orders[j * 4 + best]) best = k;
  return (best + 1) as 1 | 2 | 3 | 4;
}
