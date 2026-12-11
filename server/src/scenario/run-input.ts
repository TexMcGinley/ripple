// Turns a scenario (shock, assumptions, fix) into the input of the Cypher
// engine in the scenario child (server/src/store/child/cypher-engine.mjs).
// Assumptions are compiled with the TypeScript engine's own compilers, so
// both engines see the same critical slots, substitution and stock days.
import { compileAssumptions, compileStock, firstHops, stockDays, ANY, MAX_ROUNDS, RUNAWAY_F, RUNAWAY_SHARE, TOLERANCE, WINDOW_EPS, type Model } from "@ripple/engine";
import type { Assumptions, MoveFix, Shock, StockRule } from "@ripple/shared";
import { durationOf } from "@ripple/shared";
import type { EngineRunInput, StockOverride } from "../store/protocol.js";

/** Pruning cut-off for scenarios made in the app (spec 4.2). Presets use 0. */
export const APP_THRESHOLD_USD = 1e6;

/** A supplier key no rule names, to read the "any supplier" default for a buyer. */
const NO_SUPPLIER = "\u0000";

/**
 * Supplier-sector overrides in CASE order: exact pairs first, then the
 * supplier into any buyer, then group rules. Product keys only matter for the
 * first hop (its stock comes from `compileStock`). A floor rule (`atLeast`,
 * from a "More stock" fix) becomes one exact pair per buyer sector with the
 * days `stockDays` resolves, so the Cypher stays a plain lookup.
 */
export function stockOverrides(rules: readonly StockRule[] | undefined, sectorCodes: readonly string[]): StockOverride[] {
  const all = rules ?? [];
  const list = all.filter((r) => r.supplier !== ANY && !r.supplier.startsWith("HS:"));
  const floors = list.filter((r) => r.atLeast && !r.supplierIn);
  const floorPairs = floors.flatMap((r) =>
    sectorCodes
      .filter((buyer) => r.buyer === ANY || r.buyer === buyer)
      .map((buyer) => ({ supplier: r.supplier, buyer, days: clean(stockDays(all, r.supplier, buyer)) })),
  );
  const single = list.filter((r) => !r.supplierIn && !r.atLeast);
  const pairs = [
    ...floorPairs,
    ...single.filter((r) => r.buyer !== ANY).map((r) => ({ supplier: r.supplier, buyer: r.buyer, days: clean(r.days) })),
  ];
  const wide = single.filter((r) => r.buyer === ANY).map((r) => ({ supplier: r.supplier, buyer: ANY, days: clean(r.days) }));
  const groups = list
    .filter((r) => r.supplierIn && r.buyerIn)
    .map((r) => ({ supplier: r.supplier, buyer: r.buyer, days: clean(r.days), suppliersIn: [...(r.supplierIn ?? [])], buyersIn: [...(r.buyerIn ?? [])] }));
  return [...pairs, ...wide, ...groups];
}

function clean(days: number): number {
  return Number.isFinite(days) && days > 0 ? days : 0;
}

export function buildRunInput(
  model: Model,
  scenarioId: string,
  shock: Shock,
  assumptions: Assumptions,
  /** Only a move fix reaches the engine; stock and substitution fixes are already in the assumptions. */
  fix: MoveFix | null,
  thresholdUsd: number,
  /** Step cap from "Advanced" (spec A5); null or missing = the engine's limit. */
  maxSteps: number | null = null,
): EngineRunInput {
  const S = model.sectorCodes.length;
  const comp = compileAssumptions(model, assumptions);
  const first = firstHops(model, shock, assumptions);
  const stock = compileStock(model, assumptions.stock, first.supplierKey);
  const source = model.ids[first.source] ?? "";
  const sourceSector = model.sectorCodes[model.sectorOf[first.source] ?? 0] ?? "";
  const isProduct = shock.kind === "product";

  const critical = comp.critSupplierSectors.map((s, slot) => ({
    supplier: model.sectorCodes[s] ?? "",
    buyers: model.sectorCodes.filter((_, b) => comp.critBuyer[slot * S + b] === 1),
  }));
  const srcSectorIndex = model.sectorIndex.get(first.supplierKey);
  const firstSlot = srcSectorIndex === undefined ? -1 : (comp.critSlotOfSector[srcSectorIndex] ?? -1);
  const critProduct = isProduct ? comp.critProduct.get(first.supplierKey.slice(3)) : undefined;
  const productBuyers = critProduct ? model.sectorCodes.filter((_, b) => critProduct[b] === 1) : [];

  const substitution: EngineRunInput["substitution"] = [];
  for (let s = 0; s < S; s++) {
    for (let b = 0; b < S; b++) {
      const share = comp.subSector[s * S + b] ?? 0;
      if (share > 0) substitution.push({ supplier: model.sectorCodes[s] ?? "", buyer: model.sectorCodes[b] ?? "", share });
    }
  }
  const subFirst: Record<string, number> = {};
  const productSub = isProduct ? comp.subProduct.get(first.supplierKey.slice(3)) : undefined;
  model.sectorCodes.forEach((code, b) => {
    const share = isProduct ? (productSub?.[b] ?? 0) : srcSectorIndex === undefined ? 0 : (comp.subSector[srcSectorIndex * S + b] ?? 0);
    if (share > 0) subFirst[code] = share;
  });

  const stockBuyer: Record<string, number> = {};
  const firstStock: Record<string, number> = {};
  const minStockBySeller: Record<string, number> = {};
  const rules = assumptions.stock ?? [];
  model.sectorCodes.forEach((code, b) => {
    stockBuyer[code] = stockDays(rules, NO_SUPPLIER, code);
    firstStock[code] = stock.first[b] ?? 0;
    let min = Infinity;
    for (let k = 0; k < S; k++) min = Math.min(min, stock.sector[b * S + k] ?? 0);
    minStockBySeller[code] = Number.isFinite(min) ? min : 0;
  });

  const productHops = isProduct
    ? first.hops.map((h) => ({ buyer: model.ids[h.buyer] ?? "", flow_usd: h.flowUsd, lost_usd: h.lostUsd, den_usd: h.productDenUsd }))
    : [];

  return {
    scenarioId,
    source,
    supplierKey: first.supplierKey,
    sourceSector,
    kind: shock.kind,
    cut: Math.min(1, Math.max(0, shock.cut)),
    durationDays: durationOf(shock),
    thresholdUsd: Math.max(0, thresholdUsd),
    outputMode: shock.kind === "industry" && shock.mode === "output",
    destinations: shock.destinations,
    via: isProduct ? shock.product : "industry",
    productHops,
    productDirectAnnualUsd: isProduct ? first.directHitUsd : 0,
    fix: fix ? { from: fix.from, to: fix.to, amountUsd: fix.amountUsd } : null,
    substitution,
    subFirst,
    critical,
    firstSlot,
    productBuyers,
    stockBuyer,
    stockOverrides: stockOverrides(rules, model.sectorCodes),
    firstStock,
    minStockBySeller,
    maxRounds: maxSteps === null ? MAX_ROUNDS : Math.max(1, Math.min(MAX_ROUNDS, Math.floor(maxSteps))),
    tolerance: TOLERANCE,
    windowEps: WINDOW_EPS,
    runawayShare: RUNAWAY_SHARE,
    runawayF: RUNAWAY_F,
  };
}
