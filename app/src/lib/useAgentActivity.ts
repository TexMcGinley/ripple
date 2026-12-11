// Polls the server's agent activity (run B3, A3): every 2 s while the Agent
// tab is open, every 5 s otherwise. New scenarios made by an agent are handed
// to `onCreated` once, so the app can refresh the left rail and toast.
import { useEffect, useRef, useState } from "react";
import type { AgentActivity, AgentCreated } from "@ripple/shared";
import type { RippleClient } from "../api/client";
import { AGENT_POLL_FAST_MS, AGENT_POLL_SLOW_MS, newlyCreated } from "./agent";

function sameActivity(a: AgentActivity | null, b: AgentActivity): boolean {
  return a !== null && a.entries.length === b.entries.length && a.entries[0]?.id === b.entries[0]?.id && a.created.length === b.created.length;
}

export function useAgentActivity(client: RippleClient | null, fast: boolean, onCreated: (fresh: AgentCreated[]) => void): AgentActivity | null {
  const [activity, setActivity] = useState<AgentActivity | null>(null);
  const seen = useRef<Set<string> | null>(null);
  const onCreatedRef = useRef(onCreated);
  onCreatedRef.current = onCreated;

  useEffect(() => {
    if (!client) return undefined;
    let alive = true;
    let timer: number | undefined;
    const tick = async (): Promise<void> => {
      try {
        const next = await client.getAgentActivity();
        if (!alive) return;
        const fresh = newlyCreated(seen.current, next.created);
        seen.current = new Set(next.created.map((entry) => entry.id));
        setActivity((prev) => (sameActivity(prev, next) ? prev : next));
        if (fresh.length > 0) onCreatedRef.current(fresh);
      } catch {
        // The server is away for a moment: try again at the next tick.
      }
      if (alive) timer = window.setTimeout(() => void tick(), fast ? AGENT_POLL_FAST_MS : AGENT_POLL_SLOW_MS);
    };
    void tick();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [client, fast]);

  return activity;
}
