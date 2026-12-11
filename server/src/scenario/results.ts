// Maps one engine result onto the shared API types and onto the property rows
// a scenario store receives. All numbers stay in USD.
import type { EngineResult } from "@ripple/engine";
import { DAYS_PER_YEAR, mainOrder, topPaths, countryTotals, type Model } from "@ripple/engine";
import type { FirstHopRow, RoundInfo, ScenarioMeta, ScenarioResults, Shock } from "@ripple/shared";
import type { BaseData } from "../data/types.js";
import type {
  CountryResultRow,
  IndustryResultRow,
  PassShareRow,
  ScenarioNode,
  ScenarioWrite,
  ShockLinkRow,
  SupplyLossRow,
} from "../store/protocol.js";
import { assembleResults, RING_PATHS, shockSector, type IndustryOutcome, type RunOutcome } from "./assemble.js";

export function sourceIndustryId(model: Model, res: EngineResult): string {
  return model.ids[res.source] ?? "";
}

export { criticalReason, shockSector } from "./assemble.js";

function percent(loss: number, output: number): number {
  return output > 0 ? loss / output : 0;
}

/** Output during the shock: annual output times D / 365. */
function shockOutput(output: number, res: EngineResult): number {
  return output * (res.durationDays / DAYS_PER_YEAR);
}

/** The TypeScript engine's result as per-industry outcomes (scenarios made before the Cypher engine). */
export function outcomeFromEngine(res: EngineResult, model: Model): RunOutcome {
  const industries: IndustryOutcome[] = [];
  for (let j = 0; j < model.n; j++) {
    const reasonIndex = res.highReason[j] ?? -1;
    industries.push({
      id: model.ids[j] ?? "",
      country: model.countryCodes[model.countryOf[j] ?? 0] ?? "",
      outputUsd: model.output[j] ?? 0,
      lossLowUsd: res.lossLow[j] ?? 0,
      lossHighUsd: res.lossHigh[j] ?? 0,
      orders: [res.orders[j * 4] ?? 0, res.orders[j * 4 + 1] ?? 0, res.orders[j * 4 + 2] ?? 0, res.orders[j * 4 + 3] ?? 0],
      mainOrder: mainOrder(res, j),
      reasonKey: reasonIndex >= 0 ? (res.criticalKeys[reasonIndex] ?? null) : null,
      windowLowDays: res.windowLow[j] ?? 0,
      windowHighDays: res.windowHigh[j] ?? 0,
      firstShortDay: res.firstShortDay[j] ?? 0,
    });
  }
  return {
    sourceId: sourceIndustryId(model, res),
    durationDays: res.durationDays,
    thresholdUsd: res.thresholdUsd,
    directHitUsd: res.directHitUsd,
    untracedLowUsd: res.untracedLowUsd,
    untracedHighUsd: res.untracedHighUsd,
    runawayGuard: res.runawayGuard,
    industries,
    paths: topPaths(model, res, RING_PATHS).map((p) => ({ chain: p.chain.map((i) => model.ids[i] ?? ""), usd: p.usd })),
    firstHop: firstHopRows(res, model),
    engine: { kind: "typescript", ms: res.ms, roundsLow: res.roundsLow, roundsHigh: res.roundsHigh, rounds: roundInfo(res) },
  };
}

export function buildScenarioResults(meta: ScenarioMeta, res: EngineResult, model: Model, base: BaseData): ScenarioResults {
  return assembleResults(meta, outcomeFromEngine(res, model), base);
}

function roundInfo(res: EngineResult): RoundInfo[] {
  let soFar = 0;
  return res.rounds.map((r) => {
    soFar += r.addedLowUsd;
    return {
      n: r.n,
      addedLowUsd: r.addedLowUsd,
      addedHighUsd: r.addedHighUsd,
      frontier: r.frontierLow,
      untracedLowUsd: r.untracedLowUsd,
      untracedHighUsd: r.untracedHighUsd,
      industriesHit: 0,
      lowSoFarUsd: soFar,
      ms: 0,
    };
  });
}

/** First-hop flows in USD during the shock (the fix form works in that unit). */
function firstHopRows(res: EngineResult, model: Model): FirstHopRow[] {
  const rows = new Map<number, FirstHopRow>();
  const toShock = res.durationDays / DAYS_PER_YEAR;
  for (const hop of res.firstHops) {
    const id = model.ids[hop.buyer] ?? "";
    const row = rows.get(hop.buyer);
    if (row) {
      row.flowUsd += hop.flowUsd * toShock;
      row.lostUsd += hop.lostUsd * toShock;
    } else {
      rows.set(hop.buyer, { industryId: id, flowUsd: hop.flowUsd * toShock, lostUsd: hop.lostUsd * toShock });
    }
  }
  return [...rows.values()].sort((a, b) => b.lostUsd - a.lostUsd);
}

/** The Scenario node every scenario store carries. */
export function scenarioNodeFor(meta: ScenarioMeta, base: BaseData, dataVersion = "v1"): ScenarioNode {
  return {
    id: meta.id,
    name: meta.name,
    created: meta.created,
    dataVersion,
    baseFile: base.baseFile,
    shockJson: JSON.stringify(meta.shock),
    assumptionsJson: JSON.stringify(meta.assumptions),
    fixJson: JSON.stringify(meta.fix),
    parentId: meta.parentId,
  };
}

/** Rows written into the scenario store by the child process (TypeScript engine path). */
export function buildWritePayload(
  meta: ScenarioMeta,
  res: EngineResult,
  model: Model,
  base: BaseData,
  dataVersion = "v1",
): ScenarioWrite {
  const industries: IndustryResultRow[] = [];
  for (let j = 0; j < model.n; j++) {
    const output = model.output[j] ?? 0;
    const low = res.lossLow[j] ?? 0;
    const high = res.lossHigh[j] ?? 0;
    industries.push({
      id: model.ids[j] ?? "",
      loss_low_usd: low,
      loss_high_usd: high,
      loss_low_pct: percent(low, shockOutput(output, res)),
      loss_high_pct: percent(high, shockOutput(output, res)),
      order1_usd: res.orders[j * 4] ?? 0,
      order2_usd: res.orders[j * 4 + 1] ?? 0,
      order3_usd: res.orders[j * 4 + 2] ?? 0,
      further_usd: res.orders[j * 4 + 3] ?? 0,
      main_order: mainOrder(res, j),
    });
  }

  const countryRows: CountryResultRow[] = countryTotals(model, res)
    .filter((row) => model.countryCodes[row.country] !== undefined)
    .map((row) => ({
      iso3: model.countryCodes[row.country] ?? "",
      loss_low_usd: row.lossLowUsd,
      loss_high_usd: row.lossHighUsd,
      loss_low_pct: percent(row.lossLowUsd, shockOutput(row.outputUsd, res)),
      loss_high_pct: percent(row.lossHighUsd, shockOutput(row.outputUsd, res)),
    }));

  const shockLinks = buildShockLinks(meta.shock, res, model, base);
  const supplies: SupplyLossRow[] = [];
  const passShares: PassShareRow[] = [];
  for (let pos = 0; pos < model.linkBuyer.length; pos++) {
    const seller = model.ids[model.linkSeller[pos] ?? 0] ?? "";
    const buyer = model.ids[model.linkBuyer[pos] ?? 0] ?? "";
    if (model.linkDisplay[pos]) {
      supplies.push({
        seller,
        buyer,
        lost_low_usd: res.linkLossLow[pos] ?? 0,
        lost_high_usd: res.linkLossHigh[pos] ?? 0,
      });
    }
    const alloc = model.linkAlloc[pos] ?? 0;
    const pass = res.linkPass[pos] ?? 0;
    if (Math.abs(pass - alloc) > 1e-12) {
      passShares.push({ seller, buyer, pass_share: pass });
    }
  }

  return {
    source: sourceIndustryId(model, res),
    scenario: scenarioNodeFor(meta, base, dataVersion),
    industries,
    countries: countryRows,
    shockLinks,
    supplies,
    passShares,
  };
}

function buildShockLinks(
  shock: Shock,
  res: EngineResult,
  model: Model,
  base: BaseData,
): ShockLinkRow[] {
  const sourceSector = shockSector(shock, base);
  const sectorIndex = model.sectorIndex.get(sourceSector);
  const sectorCount = model.sectorCodes.length;
  const via = shock.kind === "product" ? shock.product : "industry";
  const rows = new Map<number, { buyer: string; lost: number; denom: number }>();
  for (const hop of res.firstHops) {
    const id = model.ids[hop.buyer] ?? "";
    const row = rows.get(hop.buyer);
    const denom =
      shock.kind === "product"
        ? hop.productDenUsd
        : sectorIndex !== undefined
          ? model.sectorInputs[hop.buyer * sectorCount + sectorIndex] ?? 0
          : 0;
    if (row) {
      row.lost += hop.lostUsd;
      row.denom += denom;
    } else {
      rows.set(hop.buyer, { buyer: id, lost: hop.lostUsd, denom });
    }
  }
  const out: ShockLinkRow[] = [];
  for (const [buyer, row] of rows) {
    const effective = res.firstEff[buyer] ?? 0;
    out.push({
      buyer: row.buyer,
      lost_low_usd: effective,
      lost_high_frac: row.denom > 0 ? Math.min(1, effective / row.denom) : 0,
      via,
    });
  }
  return out;
}


