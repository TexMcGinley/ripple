// API paths shared by server and client.
export const API = {
  meta: "/api/meta",
  scenarios: "/api/scenarios",
  scenario: (id: string) => `/api/scenarios/${encodeURIComponent(id)}`,
  scenarioFile: (id: string) => `/api/scenarios/${encodeURIComponent(id)}/file`,
  results: (id: string) => `/api/scenarios/${encodeURIComponent(id)}/results`,
  hit: (id: string, industryId: string) =>
    `/api/scenarios/${encodeURIComponent(id)}/hits/${encodeURIComponent(industryId)}`,
  cypher: (id: string) => `/api/scenarios/${encodeURIComponent(id)}/cypher`,
  fix: (id: string) => `/api/scenarios/${encodeURIComponent(id)}/fix`,
  compare: (a: string, b: string) => `/api/compare?a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`,
  exporters: (product: string) => `/api/exporters?product=${encodeURIComponent(product)}`,
  indicators: (product: string) => `/api/indicators?product=${encodeURIComponent(product)}`,
  progress: (runId: string) => `/api/runs/${encodeURIComponent(runId)}/progress`,
  rounds: (id: string) => `/api/scenarios/${encodeURIComponent(id)}/rounds`,
  focus: (id: string, country: string) =>
    `/api/scenarios/${encodeURIComponent(id)}/focus/${encodeURIComponent(country)}`,
  route: (id: string, industryId: string) =>
    `/api/scenarios/${encodeURIComponent(id)}/route/${encodeURIComponent(industryId)}`,
  upstream: (id: string, industryId: string) =>
    `/api/scenarios/${encodeURIComponent(id)}/upstream/${encodeURIComponent(industryId)}`,
  exposure: (country: string) => `/api/exposure?country=${encodeURIComponent(country)}`,
  settingsSchema: "/api/settings/schema",
  scenarioSettings: (id: string) => `/api/scenarios/${encodeURIComponent(id)}/settings`,
  settingsPreview: (id: string) => `/api/scenarios/${encodeURIComponent(id)}/settings/preview`,
  settingsRun: (id: string) => `/api/scenarios/${encodeURIComponent(id)}/settings/run`,
  agentActivity: "/api/agent/activity",
  agentConnect: "/api/agent/connect",
} as const;

/** Header every request from Ripple's MCP server carries (run B3, A1). */
export const AGENT_CLIENT_HEADER = "x-ripple-client";
export const AGENT_CLIENT_MCP = "mcp";
/** The tool a request from the MCP server belongs to. */
export const AGENT_TOOL_HEADER = "x-ripple-tool";
/** Port and address the server uses when PORT is not set. */
export const DEFAULT_PORT = 4400;
export const DEFAULT_RIPPLE_URL = `http://localhost:${DEFAULT_PORT}`;

export interface CreateScenarioBody {
  name: string;
  shock: import("./types.js").Shock;
  assumptions: import("./types.js").Assumptions;
  parentId?: string | null;
  /** Client-chosen id to poll progress while the run is open. */
  runId?: string;
  /** Advanced caps; missing means the defaults (USD 1M cut-off, no step cap). */
  caps?: import("./types.js").RunCaps;
}

export interface FixBody {
  name: string;
  fix: import("./types.js").Fix;
  runId?: string;
}
