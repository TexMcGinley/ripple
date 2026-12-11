// The amount cap for a "move supply" fix: you cannot move more than the
// receiving industry lost, and you cannot move more than the source still sends.

import type { FirstHopRow } from "@ripple/shared";

export interface FixCap {
  capUsd: number;
  /** Lost by the receiving industry; restoring this restores its full loss. */
  lostToUsd: number;
  /** The flow the source industry still receives after the cut. */
  remainingFromUsd: number;
}

export function fixCapFor(
  firstHop: FirstHopRow[],
  fromId: string | null,
  toId: string | null,
): FixCap {
  if (!fromId || !toId || fromId === toId) {
    return { capUsd: 0, lostToUsd: 0, remainingFromUsd: 0 };
  }
  const from = firstHop.find((row) => row.industryId === fromId);
  const to = firstHop.find((row) => row.industryId === toId);
  const lostToUsd = Math.max(0, to?.lostUsd ?? 0);
  const remainingFromUsd = Math.max(0, (from?.flowUsd ?? 0) - (from?.lostUsd ?? 0));
  return {
    capUsd: Math.max(0, Math.min(lostToUsd, remainingFromUsd)),
    lostToUsd,
    remainingFromUsd,
  };
}