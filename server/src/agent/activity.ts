// What agents did in this session (run B3, A3): one entry per tool call, as
// Ripple's MCP server reports it, and every scenario made through a request
// from the MCP server. Kept in memory only; a restart starts empty.
import type { AgentActivity, AgentActivityBody, AgentActivityEntry, AgentCreated, ScenarioMeta } from "@ripple/shared";

export const ACTIVITY_KEEP = 200;
const INPUT_MAX = 160;
const RESULT_MAX = 240;

/** Cuts a string to `max` characters, ending in "..." when it was longer. */
export function shorten(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 3)}...`;
}

export class AgentLog {
  private entries: AgentActivityEntry[] = [];
  private created: AgentCreated[] = [];
  private nextId = 1;

  constructor(
    private readonly keep = ACTIVITY_KEEP,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Records one tool call. Returns null when the body has no tool name. */
  record(body: Partial<AgentActivityBody>): AgentActivityEntry | null {
    const tool = typeof body.tool === "string" ? shorten(body.tool, 40) : "";
    if (!tool) return null;
    const entry: AgentActivityEntry = {
      id: this.nextId++,
      at: this.now().toISOString(),
      tool,
      input: typeof body.input === "string" ? shorten(body.input, INPUT_MAX) : "",
      result: typeof body.result === "string" ? shorten(body.result, RESULT_MAX) : "",
      ok: body.ok !== false,
      scenarioId: typeof body.scenarioId === "string" && body.scenarioId ? body.scenarioId : null,
    };
    this.entries.unshift(entry);
    if (this.entries.length > this.keep) this.entries.length = this.keep;
    return entry;
  }

  /** Records a scenario or fix an agent made, so the app can show it without a reload. */
  createdScenario(meta: ScenarioMeta): void {
    this.created.unshift({ id: meta.id, name: meta.name, file: meta.file, fix: meta.fix !== null, at: this.now().toISOString() });
    if (this.created.length > this.keep) this.created.length = this.keep;
  }

  snapshot(): AgentActivity {
    return { entries: [...this.entries], created: [...this.created] };
  }
}
