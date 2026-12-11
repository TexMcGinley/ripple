// Turns the editable assumptions into dense lookup tables for one run.
import type { Assumptions } from "@ripple/shared";
import type { Model } from "./model.js";

export const PRODUCT_PREFIX = "HS:";

export interface CompiledAssumptions {
  /** Substitution share for supplier sector s into buyer sector b: sub[s * S + b]. */
  subSector: Float64Array;
  /** Substitution share for a product into each buyer sector. */
  subProduct: Map<string, Float64Array>;
  /** Supplier sectors with at least one critical buyer sector, in a fixed order. */
  critSupplierSectors: number[];
  /** critSlotOfSector[s] = position in critSupplierSectors, or -1. */
  critSlotOfSector: Int32Array;
  /** critBuyer[slot * S + b] = 1 when supplier critSupplierSectors[slot] is critical for buyer sector b. */
  critBuyer: Uint8Array;
  /** Buyer sectors for which a product is a critical input. */
  critProduct: Map<string, Uint8Array>;
}

export function compileAssumptions(model: Model, a: Assumptions): CompiledAssumptions {
  const S = model.sectorCodes.length;
  const subSector = new Float64Array(S * S);
  const subProduct = new Map<string, Float64Array>();
  for (const sub of a.substitution) {
    const b = model.sectorIndex.get(sub.buyer);
    if (b === undefined) continue;
    const share = clamp01(sub.share);
    if (sub.supplier.startsWith(PRODUCT_PREFIX)) {
      const key = sub.supplier.slice(PRODUCT_PREFIX.length);
      const arr = subProduct.get(key) ?? new Float64Array(S);
      arr[b] = share;
      subProduct.set(key, arr);
    } else {
      const s = model.sectorIndex.get(sub.supplier);
      if (s !== undefined) subSector[s * S + b] = share;
    }
  }

  const critSlotOfSector = new Int32Array(S).fill(-1);
  const critSupplierSectors: number[] = [];
  const sectorPairs: [number, number][] = [];
  const critProduct = new Map<string, Uint8Array>();
  for (const pair of a.critical) {
    // A sector is never a critical input of itself: such loops explode.
    if (!pair.on || pair.supplier === pair.buyer) continue;
    const b = model.sectorIndex.get(pair.buyer);
    if (b === undefined) continue;
    if (pair.supplier.startsWith(PRODUCT_PREFIX)) {
      const key = pair.supplier.slice(PRODUCT_PREFIX.length);
      const arr = critProduct.get(key) ?? new Uint8Array(S);
      arr[b] = 1;
      critProduct.set(key, arr);
      continue;
    }
    const s = model.sectorIndex.get(pair.supplier);
    if (s === undefined) continue;
    if (critSlotOfSector[s] === -1) {
      critSlotOfSector[s] = critSupplierSectors.length;
      critSupplierSectors.push(s);
    }
    sectorPairs.push([s, b]);
  }
  const critBuyer = new Uint8Array(critSupplierSectors.length * S);
  for (const [s, b] of sectorPairs) critBuyer[(critSlotOfSector[s] as number) * S + b] = 1;
  return { subSector, subProduct, critSupplierSectors, critSlotOfSector, critBuyer, critProduct };
}

function clamp01(v: number): number {
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
}
