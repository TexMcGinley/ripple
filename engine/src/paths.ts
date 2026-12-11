// Supply paths, low end. A path's dollar contribution is the effective
// first-hop shortfall rate times the pass share (alloc_share * (1 - substitution))
// of each following link, times the days the end of the path is short: the
// first-hop window minus the stock days of every following link. Exact for one
// path; where paths with different windows meet the engine averages windows,
// so path values add up to the hit only approximately once stock is on.
import type { Model } from "./model.js";
import type { EngineResult } from "./run.js";

// 2 links after the first hop = third-order paths, matching the ring graph and the
// path Cypher (*0..2 runs in about 30 ms; *0..3 took 1.6 to 3.1 s, over the 2 s rule).
export const MAX_LINKS_AFTER_FIRST_HOP = 2;

export interface EnginePath {
  /** Industry indices: source, first-hop buyer, ..., end. */
  chain: number[];
  /** Model link positions after the first hop (one per step). */
  links: number[];
  usd: number;
}

/** Top paths ending at `target`, over every kept link except self-loops, plus the share all other paths carry. */
export function pathsTo(
  model: Model,
  res: EngineResult,
  target: number,
  limit = 5,
  maxLinks = MAX_LINKS_AFTER_FIRST_HOP,
): { paths: EnginePath[]; otherShare: number } {
  const found: EnginePath[] = [];
  const chain: number[] = [target];
  const links: number[] = [];
  const walk = (head: number, factor: number, stockDays: number, depth: number): void => {
    const rate = res.firstRate[head];
    const days = res.firstWindow[head] - stockDays;
    if (rate > 0 && days > 0) {
      found.push({ chain: [res.source, ...[...chain].reverse()], links: [...links].reverse(), usd: rate * factor * days });
    }
    if (depth === maxLinks) return;
    for (let q = model.inStart[head]; q < model.inStart[head + 1]; q++) {
      const pos = model.inLinks[q];
      const seller = model.linkSeller[pos];
      if (seller === res.source) continue;
      const pass = res.linkPass[pos];
      if (pass <= 0) continue;
      chain.push(seller);
      links.push(pos);
      walk(seller, factor * pass, stockDays + linkStock(model, res, pos), depth + 1);
      chain.pop();
      links.pop();
    }
  };
  walk(target, 1, 0, 0);
  found.sort((a, b) => b.usd - a.usd);
  const top = found.slice(0, limit);
  const total = res.lossLow[target];
  const shown = top.reduce((a, p) => a + p.usd, 0);
  return { paths: top, otherShare: total > 0 ? Math.max(0, 1 - shown / total) : 0 };
}

/**
 * The largest paths overall (each counted at its end industry), for the ring
 * graph. Branches stop as soon as they fall below the current k-th best,
 * since every further link can only shrink a path.
 */
export function topPaths(model: Model, res: EngineResult, k = 18, maxLinks = MAX_LINKS_AFTER_FIRST_HOP): EnginePath[] {
  const best: EnginePath[] = [];
  let floor = 0;
  const consider = (p: EnginePath): void => {
    if (best.length >= k && p.usd <= floor) return;
    best.push(p);
    best.sort((a, b) => b.usd - a.usd);
    if (best.length > k) best.pop();
    floor = best.length >= k ? (best[best.length - 1] as EnginePath).usd : 0;
  };
  const chain: number[] = [];
  const links: number[] = [];
  const walk = (head: number, rate: number, days: number, depth: number): void => {
    consider({ chain: [res.source, ...chain], links: [...links], usd: rate * days });
    if (depth === maxLinks) return;
    for (let pos = model.linkStart[head]; pos < model.linkStart[head + 1]; pos++) {
      const buyer = model.linkBuyer[pos];
      if (buyer === res.source || buyer === head) continue;
      const nextRate = rate * res.linkPass[pos];
      const nextDays = days - linkStock(model, res, pos);
      const next = nextRate * nextDays;
      if (nextRate <= 0 || nextDays <= 0 || (best.length >= k && next <= floor)) continue;
      chain.push(buyer);
      links.push(pos);
      walk(buyer, nextRate, nextDays, depth + 1);
      chain.pop();
      links.pop();
    }
  };
  for (let j = 0; j < model.n; j++) {
    const rate = res.firstRate[j];
    const days = res.firstWindow[j];
    const usd = rate * days;
    if (usd <= 0 || (best.length >= k && usd <= floor)) continue;
    chain.push(j);
    walk(j, rate, days, 0);
    chain.pop();
  }
  return best;
}

/** Days of stock the buyer of a link holds of the seller's sector. */
function linkStock(model: Model, res: EngineResult, pos: number): number {
  const S = model.sectorCodes.length;
  return res.stock.sector[model.sectorOf[model.linkSeller[pos]] * S + model.sectorOf[model.linkBuyer[pos]]];
}
