// The graph change view in Compare (run B2, F2): nodes keep their ring
// positions but are colored and sized by the change at one end (fix minus
// baseline). Better is blue, worse vermilion, about the same (under USD 1M)
// faded gray. Pure, so it can be tested.
import { SAME_CHANGE_USD } from "@ripple/shared";

export const CHANGE_COLORS = { better: "#1A33B8", worse: "#C23D14", same: "#B9B8C2" } as const;

export interface ChangeInfo {
  /** Baseline and fix value per industry at the chosen end (USD). */
  byId: ReadonlyMap<string, { base: number; fix: number }>;
  /** Card row labels: "Baseline", and "Fix 2" or "Thin stocks (2021)". */
  labels: { base: string; fix: string };
}

export type ChangeKind = keyof typeof CHANGE_COLORS;

export function deltaOf(info: ChangeInfo, id: string): number {
  const entry = info.byId.get(id);
  return entry ? entry.fix - entry.base : 0;
}

export function changeKind(delta: number): ChangeKind {
  if (delta <= -SAME_CHANGE_USD) return "better";
  if (delta >= SAME_CHANGE_USD) return "worse";
  return "same";
}

/** Square root of each node's change over the largest change drawn, 0 to 1 (the size rule of the loss view). */
export function changeRoots(ids: readonly string[], info: ChangeInfo): Map<string, number> {
  const largest = Math.max(0, ...ids.map((id) => Math.abs(deltaOf(info, id))));
  return new Map(ids.map((id) => [id, largest > 0 ? Math.sqrt(Math.abs(deltaOf(info, id)) / largest) : 0]));
}

/** The industries that get worse the most, largest first. */
export function worstIds(ids: readonly string[], info: ChangeInfo, count = 3): string[] {
  return ids
    .filter((id) => changeKind(deltaOf(info, id)) === "worse")
    .sort((a, b) => deltaOf(info, b) - deltaOf(info, a) || a.localeCompare(b))
    .slice(0, count);
}
