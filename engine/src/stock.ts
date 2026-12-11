// Days of stock as dense lookup tables. A buyer runs short only after its
// stock of an input is used up, so every hop of a loss starts later and lasts
// shorter (docs/engine-cypher-spec.md section 3).
import { stockDaysFor, type StockRule } from "@ripple/shared";
import type { Model } from "./model.js";

export const ANY = "*";

export interface CompiledStock {
  /** Days of stock buyer sector b holds of supplier sector s: days[s * S + b]. */
  sector: Float64Array;
  /** Days of stock of the shocked supply (sector code or "HS:<code>") per buyer sector. */
  first: Float64Array;
}

/**
 * Days for one supplier key into one buyer sector. Order: exact pair, the
 * supplier into any buyer, a group rule (goods suppliers into service buyers),
 * any supplier into the buyer, any into any; a rule marked `atLeast` keeps the
 * buyer's own days where they are higher. The lookup lives in @ripple/shared
 * so the settings panel, the fix form and both engines read the same days.
 */
export function stockDays(rules: readonly StockRule[], supplier: string, buyer: string): number {
  return stockDaysFor(rules, supplier, buyer);
}

export function compileStock(model: Model, rules: readonly StockRule[] | undefined, supplierKey: string): CompiledStock {
  const S = model.sectorCodes.length;
  const sector = new Float64Array(S * S);
  const first = new Float64Array(S);
  const list = rules ?? [];
  if (list.length === 0) return { sector, first };
  for (let s = 0; s < S; s++) {
    for (let b = 0; b < S; b++) sector[s * S + b] = stockDays(list, model.sectorCodes[s], model.sectorCodes[b]);
  }
  for (let b = 0; b < S; b++) first[b] = stockDays(list, supplierKey, model.sectorCodes[b]);
  return { sector, first };
}
