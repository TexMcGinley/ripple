// npm run agent:demo: a scripted MCP client (the SDK's own client, no
// language model). It starts npm run mcp over stdio, calls Ripple's tools in
// a fixed order and prints a readable transcript. The app must be running.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport, getDefaultEnvironment } from "@modelcontextprotocol/sdk/client/stdio.js";
import { AGENT_DEMO_TEXT, AGENT_TEXT, API, DEFAULT_RIPPLE_URL } from "@ripple/shared";

const url = (process.env.RIPPLE_URL?.trim() || DEFAULT_RIPPLE_URL).replace(/\/+$/, "");
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MAX_LINES = 28;
const MAX_INPUT = 240;

interface Call {
  summary: string;
  data: Record<string, unknown>;
  isError: boolean;
}

function print(text = ""): void {
  process.stdout.write(`${text}\n`);
}

async function appRunning(): Promise<boolean> {
  try {
    const response = await fetch(url + API.meta);
    return response.ok;
  } catch {
    return false;
  }
}

/** The JSON, cut to MAX_LINES lines so the transcript stays readable. */
function shortJson(data: unknown): string {
  const lines = JSON.stringify(data, null, 2).split("\n");
  if (lines.length <= MAX_LINES) return lines.join("\n");
  return [...lines.slice(0, MAX_LINES), `  ... (${lines.length - MAX_LINES} more lines)`].join("\n");
}

async function main(): Promise<void> {
  print(AGENT_DEMO_TEXT.title);
  if (!(await appRunning())) {
    print(AGENT_TEXT.notRunning);
    process.exitCode = 1;
    return;
  }
  print(AGENT_DEMO_TEXT.starting);
  const env: Record<string, string> = { ...getDefaultEnvironment(), RIPPLE_URL: url };
  const transport = new StdioClientTransport({ command: "npm", args: ["run", "mcp", "--silent"], cwd: root, env, stderr: "pipe" });
  const client = new Client({ name: "ripple-agent-demo", version: "0.1.0" });
  await client.connect(transport);
  const { tools } = await client.listTools();
  print(AGENT_DEMO_TEXT.connected(tools.length));
  const started = Date.now();
  let step = 0;

  const call = async (tool: string, args: Record<string, unknown>): Promise<Call> => {
    step += 1;
    const t0 = Date.now();
    print();
    print(`${AGENT_DEMO_TEXT.call(step, tool)}`);
    const input = JSON.stringify(args);
    print(`${AGENT_DEMO_TEXT.input}: ${input.length > MAX_INPUT ? `${input.slice(0, MAX_INPUT - 3)}...` : input}`);
    const result = await client.callTool({ name: tool, arguments: args }, undefined, { timeout: 120_000 });
    const content = (result.content ?? []) as { type: string; text?: string }[];
    const summary = content[0]?.text ?? "";
    let data: Record<string, unknown> = {};
    try {
      data = content[1]?.text ? (JSON.parse(content[1].text) as Record<string, unknown>) : {};
    } catch {
      data = {};
    }
    print(`${AGENT_DEMO_TEXT.summary}: ${summary}`);
    if (content[1]?.text) {
      print(`${AGENT_DEMO_TEXT.data}:`);
      print(shortJson(data));
    }
    print(AGENT_DEMO_TEXT.took((Date.now() - t0) / 1000));
    return { summary, data, isError: result.isError === true };
  };

  /** A run tool, then get_run until the run is done. */
  const run = async (tool: string, args: Record<string, unknown>): Promise<Call> => {
    let out = await call(tool, args);
    while (!out.isError && out.data.status === "running") {
      print(AGENT_DEMO_TEXT.waiting);
      out = await call("get_run", { runId: out.data.runId });
    }
    return out;
  };

  try {
    await call("list_scenarios", {});
    await call("get_summary", { scenarioId: "taiwan-chips-40" });
    const builders = await call("find_industry", { query: "construction", country: "China" });
    const buildersId = String((builders.data.industries as { id: string }[] | undefined)?.[0]?.id ?? "CHN_F");
    const explained = await call("explain_industry", { scenarioId: "taiwan-chips-40", industryId: buildersId });
    // The route query: the exact Cypher the app ran for this industry's routes.
    const cypher = explained.data.cypher as { query: string; params: Record<string, unknown> } | undefined;
    if (cypher) await call("run_cypher", { scenarioId: "taiwan-chips-40", query: cypher.query, params: cypher.params });
    const pharma = await call("find_industry", { query: "pharmaceuticals", country: "Germany" });
    const pharmaId = String((pharma.data.industries as { id: string }[] | undefined)?.[0]?.id ?? "DEU_C21");
    const created = await run("create_scenario", {
      baseScenarioId: "taiwan-chips-40",
      patch: { "shock.source": pharmaId, "shock.cut": 1, "shock.durationDays": 90 },
    });
    const newId = typeof created.data.scenarioId === "string" ? created.data.scenarioId : null;
    if (newId) {
      const fixed = await run("test_fix", { scenarioId: newId, fix: { kind: "stock", days: 60 } });
      const fixId = typeof fixed.data.scenarioId === "string" ? fixed.data.scenarioId : null;
      if (fixId) await call("compare", { baselineId: newId, fixId });
    }
    print();
    print(AGENT_DEMO_TEXT.done((Date.now() - started) / 1000));
  } finally {
    await client.close();
  }
}

main().catch((error: unknown) => {
  print(`${AGENT_DEMO_TEXT.stopped} ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
