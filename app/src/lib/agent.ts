// Agent activity in the app (run B3, A3): which scenarios are new since the
// last poll, how often to poll, and how a time reads.
import type { AgentCreated } from "@ripple/shared";

/** Poll every 2 s while the Agent tab is open, every 5 s otherwise. */
export const AGENT_POLL_FAST_MS = 2000;
export const AGENT_POLL_SLOW_MS = 5000;

/**
 * Scenarios made by agents that this page has not seen yet, oldest first.
 * The first poll only learns what exists (`seen` is null), so opening the
 * app does not toast old scenarios.
 */
export function newlyCreated(seen: ReadonlySet<string> | null, created: AgentCreated[]): AgentCreated[] {
  if (seen === null) return [];
  return created.filter((entry) => !seen.has(entry.id)).reverse();
}

/** "14:03:27": the local time of an activity entry. */
export function activityTime(at: string): string {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
}
