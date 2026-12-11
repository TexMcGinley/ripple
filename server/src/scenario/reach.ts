// Turns REACHED rows (from the engine's progress or from the scenario file)
// into the RoundReach records the app animates. Names come from the base data.
// `completeRounds` fills gaps: a round can name a supplier (via) that was not
// itself in the top of its round, so the app would draw an orphan. The server
// adds such a node from the largest stored lost link upstream, repeating until
// every chain reaches the shocked industry.
import type { ReachedIndustry, RoundReach } from "@ripple/shared";
import type { EngineProgress, EngineReached } from "../store/protocol.js";

export type IndustryNames = Map<string, { name: string; countryName: string }>;

/** What the hover card needs about one industry, read from the scenario file. */
export interface RoundIndustryInfo {
  lossLowUsd: number;
  lossHighUsd: number;
  lossLowPct: number;
  lossHighPct: number;
  firstShortDay: number | null;
  /** First step with a loss: 1 to 3, or 4 for "step 4 or later". */
  firstStep: number;
}

export type RoundInfoMap = Map<string, RoundIndustryInfo>;

/** The small slice of a store query `completeRounds` needs; easy to stub in tests. */
export type RoundReadResult = { rows: Record<string, unknown>[] };
export type RoundRead = (query: string, params?: Record<string, unknown>) => Promise<RoundReadResult>;

/** The largest lost link into each missing industry, so its own chain can continue. */
export const ROUND_UPSTREAM_QUERY =
  "MATCH (s:Industry)-[r:SUPPLIES|SHOCK_LINK]->(k:Industry) WHERE k.id IN $ids AND s <> k " +
  "WITH k, s, r, coalesce(r.lost_low_usd, 0.0) AS usd, type(r) = 'SHOCK_LINK' AS shock " +
  "WHERE usd >= 10000.0 " +
  "WITH k, s, usd, shock ORDER BY usd DESC " +
  "WITH k, collect({id: s.id, usd: usd, shock: shock})[0] AS up " +
  "RETURN k.id AS id, up.id AS via, up.usd AS usd, up.shock AS shock";

/**
 * Total loss (low and high, USD and share of output during the shock), first
 * short day, and the low-end USD of steps 1 to 3 (to find the first step hit).
 */
export const ROUND_INFO_QUERY =
  "MATCH (j:Industry) WHERE j.id IN $ids " +
  "RETURN j.id AS id, coalesce(j.loss_low_usd, 0.0) AS lowUsd, coalesce(j.loss_high_usd, 0.0) AS highUsd, " +
  "coalesce(j.loss_low_pct, 0.0) AS lowPct, coalesce(j.loss_high_pct, 0.0) AS highPct, " +
  "j.first_short_day AS fsd, coalesce(j.order1_usd, 0.0) AS o1, coalesce(j.order2_usd, 0.0) AS o2, " +
  "coalesce(j.order3_usd, 0.0) AS o3";

function n(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "string" && value.trim() !== "") return Number(value);
  return 0;
}

/**
 * The first step with a low-end loss, from the per-step USD the engine stores
 * (steps 1, 2 and 3 have their own; later steps share one, so 4 means
 * "step 4 or later").
 */
export function firstStepOf(o1: number, o2: number, o3: number): number {
  if (o1 > 0) return 1;
  if (o2 > 0) return 2;
  if (o3 > 0) return 3;
  return 4;
}

function firstDay(value: unknown): number | null {
  if (typeof value === "number") return value;
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "string" && value.trim() !== "") return Number(value);
  return null;
}

export function namedReached(rows: EngineReached[], names: IndustryNames): ReachedIndustry[] {
  return rows.map((row) => {
    const info = names.get(row.id);
    return {
      id: row.id,
      name: info?.name ?? row.id,
      countryName: info?.countryName ?? "",
      usdLow: row.usdLow,
      usdHigh: row.usdHigh,
      via: row.via,
    };
  });
}

/** One progress message (a round) as a RoundReach. */
export function reachRound(progress: EngineProgress, names: IndustryNames): RoundReach {
  return {
    n: progress.round,
    reachedCount: progress.reachedCount ?? 0,
    addedLowUsd: progress.addedLowUsd ?? 0,
    industriesHit: progress.industriesHit,
    lowSoFarUsd: progress.lowSoFarUsd,
    untracedLowUsd: progress.untracedLowUsd,
    reached: namedReached(progress.reached ?? [], names),
  };
}

/** The capitals a missing industry can hang from: its largest stored lost link. */
interface UpstreamLink {
  via: string;
  usd: number;
  shock: boolean;
}

/** A missing supplier id and the earliest round of a node that names it. */
interface PendingNode {
  id: string;
  childRound: number;
}

function byLossThenId(a: ReachedIndustry, b: ReachedIndustry): number {
  return b.usdLow - a.usdLow || a.id.localeCompare(b.id);
}

/**
 * Add the missing suppliers in every chain, then attach output and first-short
 * day to every reached industry. Only links at or above USD 10k are stored, so
 * a gap with no stored link stays a gap and the app drops that branch rather
 * than drawing a line with a missing end.
 */
export async function completeRounds(
  rounds: RoundReach[],
  sourceId: string,
  read: RoundRead,
  names: IndustryNames,
): Promise<RoundReach[]> {
  if (rounds.length === 0) return rounds;

  // Where each id currently sits: the first round it appears in.
  const present = new Map<string, number>();
  present.set(sourceId, 0);
  // Missing supplier id -> the earliest round of a node that names it as via.
  const missing = new Map<string, PendingNode>();
  for (const round of rounds) {
    for (const x of round.reached) {
      if (!present.has(x.id)) present.set(x.id, round.n);
      if (x.via && x.via !== sourceId && !present.has(x.via)) {
        const known = missing.get(x.via);
        if (!known || round.n < known.childRound) missing.set(x.via, { id: x.via, childRound: round.n });
      }
    }
  }

  const added: { node: ReachedIndustry; round: number }[] = [];
  for (let pass = 0; pass < 40 && missing.size > 0; pass++) {
    const ids = [...missing.keys()].filter((id) => !present.has(id) && id !== sourceId);
    if (ids.length === 0) break;
    const rows = (await read(ROUND_UPSTREAM_QUERY, { ids })).rows;
    const upstream = new Map<string, UpstreamLink>();
    for (const row of rows) {
      const id = typeof row.id === "string" ? row.id : "";
      const via = typeof row.via === "string" ? row.via : "";
      if (id && via) upstream.set(id, { via, usd: n(row.usd), shock: row.shock === true });
    }
    let progressed = false;
    for (const id of ids) {
      const link = upstream.get(id);
      const pending = missing.get(id);
      if (!link || !pending) continue;
      missing.delete(id);
      const info = names.get(id);
      const round = link.shock ? 1 : Math.max(1, pending.childRound - 1);
      const node: ReachedIndustry = {
        id,
        name: info?.name ?? id,
        countryName: info?.countryName ?? "",
        usdLow: link.usd,
        usdHigh: 0,
        via: link.shock ? sourceId : link.via,
        added: true,
      };
      added.push({ node, round });
      present.set(id, round);
      progressed = true;
      // The newly added node's own supplier may be missing too.
      if (node.via !== sourceId && !present.has(node.via)) {
        const known = missing.get(node.via);
        if (!known || round < known.childRound) missing.set(node.via, { id: node.via, childRound: round });
      }
    }
    if (!progressed) break;
  }

  for (const entry of added) {
    const round = rounds.find((candidate) => candidate.n === entry.round);
    if (round) round.reached.push(entry.node);
  }
  for (const round of rounds) round.reached.sort(byLossThenId);

  // Output, first short day and first step for the hover card, one read for every id.
  await attachInfo(rounds.flatMap((round) => round.reached), read);
  return rounds;
}

/** Reads what the hover card needs for these industries and writes it on them. */
export async function attachInfo(list: ReachedIndustry[], read: RoundRead): Promise<void> {
  const ids = [...new Set(list.map((x) => x.id))];
  if (ids.length === 0) return;
  const info: RoundInfoMap = new Map();
  const rows = (await read(ROUND_INFO_QUERY, { ids })).rows;
  for (const row of rows) {
    const id = typeof row.id === "string" ? row.id : "";
    if (id) {
      info.set(id, {
        lossLowUsd: n(row.lowUsd),
        lossHighUsd: n(row.highUsd),
        lossLowPct: n(row.lowPct),
        lossHighPct: n(row.highPct),
        firstShortDay: firstDay(row.fsd),
        firstStep: firstStepOf(n(row.o1), n(row.o2), n(row.o3)),
      });
    }
  }
  for (const x of list) {
    const row = info.get(x.id);
    if (row) {
      x.lossLowUsd = row.lossLowUsd;
      x.lossHighUsd = row.lossHighUsd;
      x.lossLowPct = row.lossLowPct;
      x.lossHighPct = row.lossHighPct;
      x.firstShortDay = row.firstShortDay;
      x.firstStep = row.firstStep;
    }
  }
}

/** One industry added for a focused country, with the chain that joins it to the shock. */
export interface FocusChain {
  /** The industry of the focused country. */
  id: string;
  /** From the industry up to the shock: each entry's via is the next one. Empty when no chain was found. */
  chain: ReachedIndustry[];
}

/**
 * Main-route chains for some industries, read from the scenario file with the
 * same rule as `completeRounds`: each step up follows the largest stored lost
 * link into the industry (at least USD 10k), until it reaches the shock. A
 * chain that loops or ends without a stored link is left out (empty chain).
 */
export async function focusChains(
  targets: string[],
  sourceId: string,
  read: RoundRead,
  names: IndustryNames,
  maxLinks = 30,
): Promise<FocusChain[]> {
  const upstream = new Map<string, UpstreamLink | null>();
  const walk = (id: string): { ids: string[]; done: boolean; missing: string | null } => {
    const ids: string[] = [id];
    let at = id;
    for (let k = 0; k < maxLinks; k++) {
      const link = upstream.get(at);
      if (link === undefined) return { ids, done: false, missing: at };
      if (link === null) return { ids: [], done: true, missing: null };
      const next = link.shock ? sourceId : link.via;
      if (next === sourceId) return { ids, done: true, missing: null };
      if (ids.includes(next)) return { ids: [], done: true, missing: null };
      ids.push(next);
      at = next;
    }
    return { ids: [], done: true, missing: null };
  };
  for (let pass = 0; pass <= maxLinks; pass++) {
    const need = new Set<string>();
    for (const id of targets) {
      const state = walk(id);
      if (!state.done && state.missing) need.add(state.missing);
    }
    if (need.size === 0) break;
    const rows = (await read(ROUND_UPSTREAM_QUERY, { ids: [...need] })).rows;
    for (const id of need) upstream.set(id, null);
    for (const row of rows) {
      const id = typeof row.id === "string" ? row.id : "";
      const via = typeof row.via === "string" ? row.via : "";
      if (id && via) upstream.set(id, { via, usd: n(row.usd), shock: row.shock === true });
    }
  }
  const out: FocusChain[] = targets.map((id) => {
    const state = walk(id);
    if (!state.done) return { id, chain: [] };
    const chain = state.ids.map((at): ReachedIndustry => {
      const link = upstream.get(at) as UpstreamLink;
      const info = names.get(at);
      return {
        id: at,
        name: info?.name ?? at,
        countryName: info?.countryName ?? "",
        usdLow: link.usd,
        usdHigh: 0,
        via: link.shock ? sourceId : link.via,
        added: true,
      };
    });
    return { id, chain };
  });
  await attachInfo(out.flatMap((entry) => entry.chain), read);
  return out;
}