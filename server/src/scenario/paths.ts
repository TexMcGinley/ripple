// The exact path query shown in "View Cypher", and the mapping of its rows
// onto HitDetail.
import type { Model } from "@ripple/engine";
import type { HitDetail, HitRow, PathNode, PathResult, ScenarioMeta } from "@ripple/shared";
import { directRouteLabel, hitSentence } from "@ripple/shared";
import type { BaseData } from "../data/types.js";
import type { ScenarioResults } from "@ripple/shared";

/** Path query for stores made before the time model (no rates or windows on SHOCK_LINK). */
export const PATH_QUERY =
  "MATCH p = (t:Industry {id: $target})<-[r:SUPPLIES*0..2]-(a:Industry)<-[f:SHOCK_LINK]-(s:Industry {id: $source}) " +
  "WHERE all(x IN r WHERE startNode(x) <> endNode(x)) WITH p, f.lost_low_usd * reduce(v = 1.0, x IN r | v * coalesce(x.pass_share, x.alloc_share)) AS usd " +
  "RETURN [n IN reverse(nodes(p)) | n.id] AS chain, usd ORDER BY usd DESC LIMIT 5";

export interface PathQueryRow {
  chain: string[];
  usd: number;
  /** Days left at the end of the route (time-aware query only). */
  days: number | null;
}

function nodeFor(id: string, base: BaseData): PathNode {
  const industry = base.industries.find((row) => row.id === id);
  return {
    id,
    name: industry?.name ?? id,
    country: industry?.country ?? "",
    countryName: industry?.countryName ?? "",
  };
}

function asNumber(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "string") return Number(value);
  if (typeof value === "bigint") return Number(value);
  return 0;
}

function asChain(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function linkInputShare(model: Model, sellerId: string, buyerId: string): number {
  const seller = model.indexOf.get(sellerId);
  const buyer = model.indexOf.get(buyerId);
  if (seller === undefined || buyer === undefined) return 0;
  const output = model.output[buyer] ?? 0;
  if (output <= 0) return 0;
  const start = model.linkStart[seller] ?? 0;
  const end = model.linkStart[seller + 1] ?? 0;
  for (let pos = start; pos < end; pos++) {
    if (model.linkBuyer[pos] === buyer) return (model.linkValue[pos] ?? 0) / output;
  }
  return 0;
}

export function parsePathRows(rows: Record<string, unknown>[]): PathQueryRow[] {
  const out: PathQueryRow[] = [];
  for (const row of rows) {
    const chain = asChain(row.chain);
    if (chain.length < 2) continue;
    out.push({ chain, usd: asNumber(row.usd), days: row.days === undefined || row.days === null ? null : asNumber(row.days) });
  }
  return out;
}

function topPathVia(path: PathResult | undefined, base: BaseData): string | null {
  if (!path) return null;
  const middle = path.chain.slice(1, -1).map((node) => `${node.countryName} ${node.name}`);
  if (middle.length > 0) return middle.join(" via ");
  // A direct route has no middle: name it by its source, never by the hit itself.
  const source = path.chain[0];
  if (source) return directRouteLabel(`${source.countryName} ${source.name}`);
  return null;
}

export interface DetailInput {
  row: HitRow;
  rank: number;
  results: ScenarioResults;
  meta: ScenarioMeta;
  model: Model;
  base: BaseData;
  query: { text: string; rows: Record<string, unknown>[]; ms: number };
  sourceId: string;
}

export function buildHitDetail(input: DetailInput): HitDetail {
  const parsed = parsePathRows(input.query.rows);
  const paths: PathResult[] = [];
  let shown = 0;
  for (const row of parsed) {
    const chain = row.chain.map((id) => nodeFor(id, input.base));
    const share = input.row.lossLowUsd > 0 ? row.usd / input.row.lossLowUsd : 0;
    shown += row.usd;
    const linkInputShares: number[] = [];
    for (let at = 0; at < row.chain.length - 1; at++) {
      linkInputShares.push(linkInputShare(input.model, row.chain[at] ?? "", row.chain[at + 1] ?? ""));
    }
    const duration = input.results.totals.durationDays;
    const startDay = row.days === null ? null : Math.max(0, duration - row.days);
    paths.push({ chain, usd: row.usd, share, linkInputShares, startDay });
  }
  const otherShare =
    input.row.lossLowUsd > 0 ? Math.max(0, Math.min(1, 1 - shown / input.row.lossLowUsd)) : 0;
  const first = paths[0];
  return {
    row: input.row,
    rank: input.rank,
    paths,
    otherShare,
    cypher: {
      query: input.query.text,
      params: { source: input.sourceId, target: input.row.industryId },
      file: input.meta.file,
      ms: input.query.ms,
      rows: input.query.rows.length,
    },
    sentence: hitSentence(input.row, input.rank, topPathVia(first, input.base), first?.share ?? null),
  };
}