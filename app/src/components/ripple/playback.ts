// What the ripple view shows during the replay: the chain of links back to
// the shock for a selected industry, the run's untraced total, and how long
// each ring frame holds. The replay grows ring by ring: frame 0 is the shock
// and the empty rings, frame k adds every drawn industry on ring k.
import type { RoundReach } from "@ripple/shared";
import type { RippleNode } from "./rippleLayout.js";

/** How long each frame holds on replay, the last one too. Frames 0 to 7 take 5.6 s. */
export const RING_FRAME_MS = 700;

/** Industries hit by the last round received and USD below the cut-off over every round (live runs and the last frame). */
export function runSoFar(rounds: RoundReach[]): { industriesHit: number; untracedUsd: number } {
  const last = rounds[rounds.length - 1];
  return {
    industriesHit: last?.industriesHit ?? 0,
    untracedUsd: rounds.reduce((sum, round) => sum + (round.untracedLowUsd ?? 0), 0),
  };
}

/** Ids from a node back to the shock along first-reach links (drawn nodes only, no loops). */
export function chainToSource(nodes: Map<string, RippleNode>, id: string | null): Set<string> {
  const chain = new Set<string>();
  let at = id ? nodes.get(id) : undefined;
  while (at && !chain.has(at.id)) {
    chain.add(at.id);
    at = nodes.get(at.via);
  }
  return chain;
}

/** Nodes on rings 1 to `frame` (the shock always), the industries one replay frame shows. */
export function nodesAtFrame<T extends { ring: number }>(nodes: readonly T[], frame: number): T[] {
  return nodes.filter((node) => node.ring <= frame);
}

/** The next replay frame, or null when the replay is over. */
export function nextFrame(frame: number, rings: number): number | null {
  return frame < rings ? frame + 1 : null;
}
