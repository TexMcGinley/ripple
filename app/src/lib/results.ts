import { hiddenUsd } from "@ripple/shared";
import type { HitRow, OrderSplit } from "@ripple/shared";

/** How the results list is ordered. */
export type SortMode = "loss" | "share" | "high" | "hidden";

export interface HitFilters {
  /** Country code, or "all". */
  country: string;
  /** Free-text search across name, country, sector and code. */
  query: string;
  /** When set, keep only these industry ids. */
  changed?: ReadonlySet<string>;
}

/**
 * New array, sorted descending by: low-end loss ("loss"), low-end share of own
 * output ("share"), high-end loss ("high"), or low-end USD arriving at step 2
 * or later ("hidden"). Ties keep the input order.
 */
export function sortHits(hits: HitRow[], mode: SortMode): HitRow[] {
  const copy = [...hits];
  copy.sort((a, b) => {
    if (mode === "high") return b.lossHighUsd - a.lossHighUsd;
    if (mode === "hidden") return hiddenUsd(b) - hiddenUsd(a);
    return mode === "loss" ? b.lossLowUsd - a.lossLowUsd : b.lossLowPct - a.lossLowPct;
  });
  return copy;
}

/** Filter by country code and a case-insensitive search string. */
export function filterHits(hits: HitRow[], filters: HitFilters): HitRow[] {
  const query = filters.query.trim().toLowerCase();
  return hits.filter((hit) => {
    if (filters.changed && !filters.changed.has(hit.industryId)) return false;
    if (filters.country !== "all" && hit.country !== filters.country) return false;
    if (query === "") return true;
    const haystack = `${hit.countryName} ${hit.name} ${hit.industryId} ${hit.sector}`.toLowerCase();
    return haystack.includes(query);
  });
}

/**
 * Largest high-end percentage among the rows, used to scale every range bar on
 * the same axis. Falls back to 1 so callers never divide by zero.
 */
export function rangeMax(hits: HitRow[]): number {
  let max = 0;
  for (const hit of hits) max = Math.max(max, hit.lossHighPct);
  return max > 0 ? max : 1;
}

/** Country options present in the rows, sorted by display name. */
export function countryOptions(
  hits: HitRow[],
  regions: ReadonlySet<string> = new Set(),
): { code: string; name: string; isEconomy: boolean }[] {
  const byCode = new Map<string, string>();
  for (const hit of hits) byCode.set(hit.country, hit.countryName);
  return [...byCode.entries()]
    .map(([code, name]) => ({ code, name, isEconomy: !regions.has(code) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Share (0 to 1) of the order split carried by "further rounds" (4+). */
export function furtherShare(split: OrderSplit): number {
  const total = split[0] + split[1] + split[2] + split[3];
  return total > 0 ? split[3] / total : 0;
}

export interface ChangedHigh {
  oldHighUsd: number;
  oldHighPct: number;
}

/**
 * Industries whose high end moved between a parent scenario and the scenario
 * built from edited assumptions. Used by the "changed by your edit" filter and
 * by the old-high marker on the range bar.
 */
export function changedByEdit(
  current: HitRow[],
  parent: HitRow[],
  minDeltaUsd = 0.5e6,
): Map<string, ChangedHigh> {
  const parentById = new Map(parent.map((hit) => [hit.industryId, hit]));
  const changed = new Map<string, ChangedHigh>();
  for (const hit of current) {
    const old = parentById.get(hit.industryId);
    if (!old) continue;
    if (Math.abs(hit.lossHighUsd - old.lossHighUsd) < minDeltaUsd) continue;
    changed.set(hit.industryId, { oldHighUsd: old.lossHighUsd, oldHighPct: old.lossHighPct });
  }
  return changed;
}