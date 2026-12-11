import { useEffect } from "react";
import type { AgentCreated } from "@ripple/shared";
import { AGENT_TEXT, agentCreatedText } from "@ripple/shared";

const TOAST_MS = 10_000;

/** "Agent created [name]." with Open, when an agent makes a scenario or fix (run B3, A3). */
export function AgentToast({ created, onOpen, onDismiss }: { created: AgentCreated; onOpen(): void; onDismiss(): void }) {
  useEffect(() => {
    const timer = window.setTimeout(onDismiss, TOAST_MS);
    return () => window.clearTimeout(timer);
    // A new scenario restarts the timer; the callback itself may change on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [created.id]);
  return (
    <div className="agent-toast" role="status" data-testid="agent-toast">
      <span>{agentCreatedText(created.name)}</span>
      <button type="button" className="agent-toast-open" onClick={onOpen}>
        {AGENT_TEXT.open}
      </button>
      <button type="button" onClick={onDismiss}>
        {AGENT_TEXT.dismiss}
      </button>
    </div>
  );
}
