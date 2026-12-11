// Compares the Cypher engine's results (read from a scenario store) with the
// TypeScript engine (the reference). Used by the equality tests and by
// `npm run check:engine`.
import { REACHED_TOP, totals, type EngineResult, type Model } from "@ripple/engine";
import type { EngineRunStats } from "../store/protocol.js";

export const INDUSTRY_RESULT_QUERY =
  "MATCH (j:Industry) RETURN j.id AS id, j.loss_low_usd AS low, j.loss_high_usd AS high, " +
  "j.order1_usd AS o1, j.order2_usd AS o2, j.order3_usd AS o3, j.further_usd AS o4, " +
  "j.window_low_days AS wl, j.window_high_days AS wh, j.high_reason AS reason, j.main_order AS mainOrder, " +
  "j.first_short_day AS fsd";

export interface StoreIndustryRow {
  id: string;
  low: number;
  high: number;
  orders: [number, number, number, number];
  windowLow: number;
  windowHigh: number;
  firstShortDay: number;
  reason: string | null;
}

function asNumber(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "string") return Number(value);
  return 0;
}

export function parseIndustryRows(rows: Record<string, unknown>[]): StoreIndustryRow[] {
  return rows.map((row) => ({
    id: String(row.id ?? ""),
    low: asNumber(row.low),
    high: asNumber(row.high),
    orders: [asNumber(row.o1), asNumber(row.o2), asNumber(row.o3), asNumber(row.o4)],
    windowLow: asNumber(row.wl),
    windowHigh: asNumber(row.wh),
    firstShortDay: asNumber(row.fsd),
    reason: typeof row.reason === "string" ? row.reason : null,
  }));
}

export interface EngineDiff {
  /** Largest relative difference over industry values above USD 1 (smaller ones count absolutely). */
  worstRel: number;
  worstId: string;
  worstField: string;
  knockOnLowRel: number;
  knockOnHighRel: number;
  directRel: number;
  reasonMismatches: number;
  roundsMatch: boolean;
  runawayMatch: boolean;
  tsKnockOnLowUsd: number;
  tsKnockOnHighUsd: number;
  cypherKnockOnLowUsd: number;
  cypherKnockOnHighUsd: number;
  reached: ReachedDiff;
}

/** REACHED lists per round, Cypher against TypeScript. */
export interface ReachedDiff {
  rounds: number;
  rows: number;
  /** Rounds whose reached count differs. */
  countMismatches: number;
  /** Industries listed by one engine only, beyond near-ties at the cut. */
  setMismatches: number;
  /** Industries whose main incoming link differs. */
  viaMismatches: number;
  worstRel: number;
}

function rel(a: number, b: number): number {
  return Math.abs(a - b) / Math.max(Math.abs(b), 1);
}

export function compareEngines(model: Model, res: EngineResult, rows: StoreIndustryRow[], stats: EngineRunStats): EngineDiff {
  let worstRel = 0;
  let worstId = "";
  let worstField = "";
  let reasonMismatches = 0;
  let cyLow = 0;
  let cyHigh = 0;
  const check = (id: string, field: string, a: number, b: number): void => {
    const r = rel(a, b);
    if (r > worstRel) {
      worstRel = r;
      worstId = id;
      worstField = field;
    }
  };
  for (const row of rows) {
    const j = model.indexOf.get(row.id);
    if (j === undefined) continue;
    if (j !== res.source) {
      cyLow += row.low;
      cyHigh += row.high;
    }
    check(row.id, "low", row.low, res.lossLow[j] ?? 0);
    check(row.id, "high", row.high, res.lossHigh[j] ?? 0);
    for (let k = 0; k < 4; k++) check(row.id, `order${k + 1}`, row.orders[k] ?? 0, res.orders[j * 4 + k] ?? 0);
    if ((res.lossLow[j] ?? 0) > 1) {
      check(row.id, "windowLow", row.windowLow, res.windowLow[j] ?? 0);
      check(row.id, "firstShortDay", row.firstShortDay, res.firstShortDay[j] ?? 0);
    }
    const reasonIndex = res.highReason[j] ?? -1;
    const tsReason = reasonIndex >= 0 ? (res.criticalKeys[reasonIndex] ?? null) : null;
    if (tsReason !== row.reason && (res.lossHigh[j] ?? 0) > 1) reasonMismatches++;
  }
  const t = totals(model, res);
  return {
    worstRel,
    worstId,
    worstField,
    knockOnLowRel: rel(cyLow, t.knockOnLowUsd),
    knockOnHighRel: rel(cyHigh, t.knockOnHighUsd),
    directRel: rel(stats.directHitUsd, res.directHitUsd),
    reasonMismatches,
    roundsMatch: stats.roundsLow === res.roundsLow && stats.roundsHigh === res.roundsHigh,
    runawayMatch: stats.runawayGuard === res.runawayGuard,
    tsKnockOnLowUsd: t.knockOnLowUsd,
    tsKnockOnHighUsd: t.knockOnHighUsd,
    cypherKnockOnLowUsd: cyLow,
    cypherKnockOnHighUsd: cyHigh,
    reached: compareReached(model, res, stats),
  };
}

/**
 * Both engines keep the same top industries per round with the same main
 * link. An industry listed by one engine only is accepted when it sits at the
 * cut with a value equal to the last kept one (a float near-tie).
 */
export function compareReached(model: Model, res: EngineResult, stats: EngineRunStats): ReachedDiff {
  const out: ReachedDiff = { rounds: 0, rows: 0, countMismatches: 0, setMismatches: 0, viaMismatches: 0, worstRel: 0 };
  const count = Math.max(res.rounds.length, stats.rounds.length);
  for (let k = 0; k < count; k++) {
    const ts = res.rounds[k];
    const cy = stats.rounds[k];
    out.rounds++;
    if ((ts?.reachedCount ?? 0) !== (cy?.reachedCount ?? 0)) out.countMismatches++;
    const tsRows = (ts?.reached ?? []).map((x) => ({
      id: model.ids[x.industry] ?? "",
      usdLow: x.usdLow,
      usdHigh: x.usdHigh,
      via: model.ids[x.via] ?? "",
    }));
    const cyRows = cy?.reached ?? [];
    const cyById = new Map(cyRows.map((x) => [x.id, x]));
    const tsById = new Map(tsRows.map((x) => [x.id, x]));
    // Near-ties only matter when the list was cut at REACHED_TOP.
    const cut = tsRows.length >= REACHED_TOP ? Math.min(...tsRows.map((x) => x.usdLow)) : Number.NaN;
    for (const t of tsRows) {
      out.rows++;
      const c = cyById.get(t.id);
      if (!c) {
        if (!(rel(t.usdLow, cut) <= 1e-9)) out.setMismatches++;
        continue;
      }
      out.worstRel = Math.max(out.worstRel, rel(c.usdLow, t.usdLow), rel(c.usdHigh, t.usdHigh));
      if (c.via !== t.via) out.viaMismatches++;
    }
    for (const c of cyRows) if (!tsById.has(c.id) && !(rel(c.usdLow, cut) <= 1e-9)) out.setMismatches++;
  }
  return out;
}
