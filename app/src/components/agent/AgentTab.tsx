// The drawer's Agent tab (run B3, A4): how to connect your own agent, what
// it can call, prompts to try, and what agents did in this session.
import { useEffect, useState } from "react";
import type { AgentActivity, AgentConnect } from "@ripple/shared";
import {
  AGENT_TEXT,
  AGENT_TOOLS,
  AGENT_TOOL_NAMES,
  DEFAULT_RIPPLE_URL,
  agentAnyClientCommand,
  agentClaudeCodeCommand,
  agentDesktopConfig,
  agentDesktopNote,
  agentToolCount,
} from "@ripple/shared";
import type { RippleClient } from "../../api/client";
import { activityTime } from "../../lib/agent";

/** Copies text to the clipboard; the button says "Copied" for a moment. */
function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return undefined;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Older browsers or no clipboard permission: copy through a hidden text area.
      const area = document.createElement("textarea");
      area.value = text;
      document.body.appendChild(area);
      area.select();
      document.execCommand("copy");
      area.remove();
    }
    setCopied(true);
  };
  return (
    <button type="button" className="agent-copy" onClick={() => void copy()} aria-label={`${AGENT_TEXT.copy}: ${label}`}>
      {copied ? AGENT_TEXT.copied : AGENT_TEXT.copy}
    </button>
  );
}

function CodeBlock({ title, note, text }: { title: string; note?: string; text: string }) {
  return (
    <div className="agent-connect-block">
      <div className="agent-block-head">
        <span>{title}</span>
        <CopyButton text={text} label={title} />
      </div>
      <pre className="agent-code">{text}</pre>
      {note ? <p className="agent-note">{note}</p> : null}
    </div>
  );
}

export interface AgentTabProps {
  client: RippleClient;
  activity: AgentActivity | null;
  /** True when the scenario still exists, so "Open" can show it. */
  canOpen(id: string): boolean;
  onOpen(id: string): void;
}

type ConnectKind = "code" | "desktop" | "other";

export function AgentTab({ client, activity, canOpen, onOpen }: AgentTabProps) {
  const [connect, setConnect] = useState<AgentConnect | null>(null);
  const [kind, setKind] = useState<ConnectKind>("code");
  const [toolsOpen, setToolsOpen] = useState(false);
  useEffect(() => {
    let alive = true;
    client
      .getAgentConnect()
      .then((info) => alive && setConnect(info))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [client]);

  const entries = activity?.entries ?? [];
  // Connect as tabs, one code block at a time (run B4, A2). Claude Desktop starts
  // the built script with the app's own Node binary (A1).
  const blocks: { id: ConnectKind; title: string; text: string; note?: string }[] = connect
    ? [
        { id: "code", title: AGENT_TEXT.claudeCode, text: agentClaudeCodeCommand(connect.repoPath, connect.url, DEFAULT_RIPPLE_URL) },
        {
          id: "desktop",
          title: AGENT_TEXT.claudeDesktop,
          text: agentDesktopConfig(connect.nodePath, connect.mcpEntry, connect.url, DEFAULT_RIPPLE_URL),
          note: connect.mcpBuilt ? agentDesktopNote(connect.platform) : `${AGENT_TEXT.buildFirst} ${agentDesktopNote(connect.platform)}`,
        },
        { id: "other", title: AGENT_TEXT.anyClient, text: agentAnyClientCommand(connect.repoPath, connect.url, DEFAULT_RIPPLE_URL), note: AGENT_TEXT.anyClientNote },
      ]
    : [];
  const block = blocks.find((entry) => entry.id === kind);
  return (
    <div className="agent-tab" data-testid="agent-tab">
      <div className="agent-main">
        <p className="agent-intro">{AGENT_TEXT.intro}</p>

        <section className="agent-section">
          <h3 className="agent-heading">{AGENT_TEXT.connect}</h3>
          {connect ? (
            <>
              <div className="agent-connect-tabs" role="tablist" aria-label={AGENT_TEXT.connect}>
                {blocks.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    role="tab"
                    aria-selected={entry.id === kind}
                    className={entry.id === kind ? "agent-connect-tab active" : "agent-connect-tab"}
                    onClick={() => setKind(entry.id)}
                  >
                    {entry.title}
                  </button>
                ))}
              </div>
              {block ? <CodeBlock title={block.title} note={block.note} text={block.text} /> : null}
            </>
          ) : null}
        </section>

        <section className="agent-section">
          <h3 className="agent-heading">{AGENT_TEXT.tryAsking}</h3>
          <ul className="agent-prompts">
            {AGENT_TEXT.prompts.map((prompt) => (
              <li key={prompt}>
                <span>{prompt}</span>
                <CopyButton text={prompt} label={prompt} />
              </li>
            ))}
          </ul>
        </section>

        <section className="agent-section">
          <button type="button" className="agent-tools-toggle" aria-expanded={toolsOpen} onClick={() => setToolsOpen((open) => !open)} data-testid="agent-tools-toggle">
            <span aria-hidden="true">{toolsOpen ? "\u25BE" : "\u25B8"}</span> {agentToolCount(AGENT_TOOL_NAMES.length)}
          </button>
          {toolsOpen ? (
            <dl className="agent-tools">
              {AGENT_TOOL_NAMES.map((name) => (
                <div key={name} className="agent-tool">
                  <dt className="mono">{name}</dt>
                  <dd>{AGENT_TOOLS[name].line}</dd>
                </div>
              ))}
            </dl>
          ) : null}
        </section>
      </div>

      <section className="agent-side" data-testid="agent-activity">
        <h3 className="agent-heading">{AGENT_TEXT.activity}</h3>
        <div className="agent-activity-scroll">
          {entries.length === 0 ? (
            <p className="agent-empty">{AGENT_TEXT.empty}</p>
          ) : (
            <ol className="agent-activity">
              {entries.map((entry) => {
                const created = entry.scenarioId && canOpen(entry.scenarioId) ? entry.scenarioId : null;
                return (
                  <li key={entry.id} className={entry.ok ? "agent-row" : "agent-row failed"}>
                    <span className="agent-row-time mono">{activityTime(entry.at)}</span>
                    <span className="agent-row-tool mono">{entry.tool}</span>
                    <span className="agent-row-result" title={entry.input ? `${entry.tool} ${entry.input}` : entry.tool}>
                      {entry.ok ? null : <strong>{AGENT_TEXT.failed}: </strong>}
                      {entry.result}
                    </span>
                    {created ? (
                      <button type="button" className="link-button agent-row-open" onClick={() => onOpen(created)}>
                        {AGENT_TEXT.open}
                      </button>
                    ) : (
                      <span />
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </section>
    </div>
  );
}
