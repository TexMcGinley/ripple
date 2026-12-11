// Reads one run's results from its scenario store with Cypher: the Scenario
// node, Round nodes, every industry's results, the first hop and the largest
// supply paths for the ring graph. The UI is drawn from these reads.
import type { RoundInfo, RoundReach } from "@ripple/shared";
import type { StoreQuery } from "../store/registry.js";
import { ringQueries } from "../store/child/engine-queries.mjs";
import type { StockOverride } from "../store/protocol.js";
import { mainOrderOf, RING_PATHS, type IndustryOutcome, type OutcomePath, type RunOutcome } from "./assemble.js";
import { completeRounds } from "./reach.js";
import { namedReached, type IndustryNames } from "./reach.js";

export type ReadQuery = (query: string, params?: Record<string, unknown>) => Promise<StoreQuery>;

export const ENGINE_VERSION = "cypher-v2";

export const SCENARIO_QUERY =
  "MATCH (s:Scenario) RETURN s.engine AS engine, s.duration_days AS days, s.threshold_usd AS threshold, " +
  "s.direct_hit_usd AS direct, s.rounds_low AS roundsLow, s.rounds_high AS roundsHigh, s.runaway_guard AS guard, " +
  "s.untraced_low_usd AS untracedLow, s.untraced_high_usd AS untracedHigh, s.ms AS ms, s.source_id AS source";

export const ROUNDS_QUERY =
  "MATCH (:Scenario)-[:HAS_ROUND]->(r:Round) RETURN r.n AS n, r.added_low_usd AS addedLow, " +
  "r.added_high_usd AS addedHigh, r.frontier AS frontier, r.untraced_low_usd AS untracedLow, " +
  "r.untraced_high_usd AS untracedHigh, r.industries_hit AS hit, r.low_so_far_usd AS soFar, r.ms AS ms ORDER BY n";

export const INDUSTRIES_QUERY =
  "MATCH (j:Industry) RETURN j.id AS id, j.country AS country, j.output_usd AS output, " +
  "j.loss_low_usd AS low, j.loss_high_usd AS high, j.order1_usd AS o1, j.order2_usd AS o2, " +
  "j.order3_usd AS o3, j.further_usd AS o4, j.high_reason AS reason, " +
  "j.window_low_days AS wl, j.window_high_days AS wh, j.first_short_day AS fsd";

/** Each round with the industries it reached and through whom (REACHED relationships). */
export const REACHED_QUERY =
  "MATCH (:Scenario)-[:HAS_ROUND]->(r:Round) OPTIONAL MATCH (r)-[x:REACHED]->(k:Industry) " +
  "WITH r, k, x ORDER BY r.n, x.usd_low DESC " +
  "RETURN r.n AS n, r.reached_count AS reachedCount, r.added_low_usd AS addedLow, r.industries_hit AS hit, " +
  "r.low_so_far_usd AS soFar, r.untraced_low_usd AS untracedLow, " +
  "collect(CASE WHEN k IS NULL THEN null ELSE {id: k.id, usdLow: x.usd_low, usdHigh: x.usd_high, via: x.via} END) AS reached " +
  "ORDER BY n";

export const FIRST_HOP_QUERY =
  "MATCH (:Industry {id: $source})-[f:SHOCK_LINK]->(b:Industry) RETURN b.id AS id, f.flow_usd AS flow, f.lost_usd AS lost";

function n(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "string" && value.trim() !== "") return Number(value);
  return 0;
}

function chainOf(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((x): x is string => typeof x === "string") : [];
}

/** True when the store was computed by the Cypher engine (it has Round nodes and windows). */
export async function storeEngine(read: ReadQuery): Promise<string | null> {
  const row = (await read(SCENARIO_QUERY)).rows[0];
  return typeof row?.engine === "string" ? row.engine : null;
}

/**
 * Top ring paths from the store. Each step prunes with a bound that is always
 * valid (a path is at most its first hop times the pass shares along it), and
 * the floor rises to the k-th best path found so far.
 */
export async function readRingPaths(read: ReadQuery, source: string, overrides: StockOverride[], k = RING_PATHS): Promise<OutcomePath[]> {
  const queries = ringQueries(overrides);
  const found: OutcomePath[] = [];
  const add = (rows: Record<string, unknown>[]): void => {
    for (const row of rows) found.push({ chain: chainOf(row.chain), usd: n(row.usd) });
    found.sort((a, b) => b.usd - a.usd);
  };
  const floor = (): number => (found.length >= k ? (found[k - 1]?.usd ?? 0) : 0);
  add((await read(queries.first, { source, k })).rows);
  add((await read(queries.one, { source, k, floor: floor() })).rows);
  add((await read(queries.two, { source, k, floor: floor() })).rows);
  return found.slice(0, k);
}

/**
 * Rounds with their REACHED lists, read from the scenario file. A file made
 * before REACHED existed has none, and gives an empty list.
 */
export async function readStoreRounds(read: ReadQuery, names: IndustryNames): Promise<RoundReach[]> {
  const rows = (await read(REACHED_QUERY)).rows;
  const rounds: RoundReach[] = rows.map((row) => {
    const list = Array.isArray(row.reached) ? (row.reached as Record<string, unknown>[]) : [];
    const reached = list
      .filter((x) => x !== null && typeof x === "object" && typeof x.id === "string")
      .map((x) => ({ id: String(x.id), usdLow: n(x.usdLow), usdHigh: n(x.usdHigh), via: String(x.via ?? "") }))
      .sort((a, b) => b.usdLow - a.usdLow || (a.id < b.id ? -1 : 1));
    return {
      n: n(row.n),
      reachedCount: n(row.reachedCount),
      addedLowUsd: n(row.addedLow),
      industriesHit: n(row.hit),
      lowSoFarUsd: n(row.soFar),
      untracedLowUsd: n(row.untracedLow),
      reached: namedReached(reached, names),
    };
  });
  if (!rounds.some((r) => r.reached.length > 0)) return [];
  const source = String((await read(SCENARIO_QUERY)).rows[0]?.source ?? rounds[0]?.reached[0]?.via ?? "");
  return completeRounds(rounds, source, read, names);
}

export async function readStoreOutcome(read: ReadQuery, overrides: StockOverride[]): Promise<RunOutcome | null> {
  const scenario = (await read(SCENARIO_QUERY)).rows[0];
  if (!scenario || scenario.engine !== ENGINE_VERSION) return null;
  const source = String(scenario.source ?? "");
  const durationDays = n(scenario.days);

  const industries: IndustryOutcome[] = (await read(INDUSTRIES_QUERY)).rows.map((row) => {
    const orders: [number, number, number, number] = [n(row.o1), n(row.o2), n(row.o3), n(row.o4)];
    return {
      id: String(row.id ?? ""),
      country: String(row.country ?? ""),
      outputUsd: n(row.output),
      lossLowUsd: n(row.low),
      lossHighUsd: n(row.high),
      orders,
      mainOrder: mainOrderOf(orders),
      reasonKey: typeof row.reason === "string" ? row.reason : null,
      windowLowDays: n(row.wl),
      windowHighDays: n(row.wh),
      firstShortDay: n(row.fsd),
    };
  });

  const rounds: RoundInfo[] = (await read(ROUNDS_QUERY)).rows.map((row) => ({
    n: n(row.n),
    addedLowUsd: n(row.addedLow),
    addedHighUsd: n(row.addedHigh),
    frontier: n(row.frontier),
    untracedLowUsd: n(row.untracedLow),
    untracedHighUsd: n(row.untracedHigh),
    industriesHit: n(row.hit),
    lowSoFarUsd: n(row.soFar),
    ms: n(row.ms),
  }));

  const toShock = durationDays / 365;
  const firstHop = (await read(FIRST_HOP_QUERY, { source })).rows
    .map((row) => ({ industryId: String(row.id ?? ""), flowUsd: n(row.flow) * toShock, lostUsd: n(row.lost) * toShock }))
    .sort((a, b) => b.lostUsd - a.lostUsd);

  return {
    sourceId: source,
    durationDays,
    thresholdUsd: n(scenario.threshold),
    directHitUsd: n(scenario.direct),
    untracedLowUsd: n(scenario.untracedLow),
    untracedHighUsd: n(scenario.untracedHigh),
    runawayGuard: scenario.guard === true,
    industries,
    paths: await readRingPaths(read, source, overrides),
    firstHop,
    engine: { kind: "cypher", ms: n(scenario.ms), roundsLow: n(scenario.roundsLow), roundsHigh: n(scenario.roundsHigh), rounds },
  };
}
