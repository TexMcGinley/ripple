// The agent tools against a fake Ripple app: input checks, read-only Cypher,
// the busy and 3-fix messages, activity reporting and long runs.
import { describe, expect, it } from "vitest";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { AGENT_CLIENT_HEADER, AGENT_TEXT, AGENT_TOOL_NAMES, FIX_TEXT, agentBusyText } from "@ripple/shared";
import type { Meta, ScenarioMeta, ScenarioResults } from "@ripple/shared";
import { RippleHttp } from "./http.js";
import { RunTracker } from "./runs.js";
import { callTool, toolList } from "./server.js";
import { kindOf, checkFixInput, type ToolContext } from "./tools.js";
import { isWriteQuery } from "./cypher.js";
import { findIndustries, resolveCountry } from "./industries.js";

interface Seen {
  method: string;
  path: string;
  headers: Record<string, string>;
  body: unknown;
}

type Handler = (body: unknown, path: string) => { status?: number; body: unknown } | Promise<{ status?: number; body: unknown }>;

/** A fake app: routes keyed "METHOD /path" (query strings included), every request recorded. */
function fakeApp(routes: Record<string, Handler>) {
  const seen: Seen[] = [];
  const fetchImpl = async (url: string, init?: RequestInit): Promise<Response> => {
    const path = url.replace("http://ripple.test", "");
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? (JSON.parse(init.body) as unknown) : undefined;
    seen.push({ method, path, headers: init?.headers as Record<string, string>, body });
    const handler = routes[`${method} ${path}`] ?? (method === "POST" && path === "/api/agent/activity" ? () => ({ status: 201, body: {} }) : undefined);
    if (!handler) return new Response(JSON.stringify({ error: `No route for ${method} ${path}` }), { status: 404 });
    const out = await handler(body, path);
    return new Response(JSON.stringify(out.body), { status: out.status ?? 200, headers: { "content-type": "application/json" } });
  };
  const ctx: ToolContext = { http: new RippleHttp("http://ripple.test", fetchImpl), runs: new RunTracker(), waitMs: 200, pollMs: 10, cache: {} };
  return { ctx, seen, tool: (name: string, args: Record<string, unknown>) => callTool(ctx, name, args) };
}

const text = (result: CallToolResult, k = 0): string => (result.content[k] as { text: string }).text;
const data = (result: CallToolResult) => JSON.parse(text(result, 1)) as Record<string, unknown>;
const toolCalls = (seen: Seen[]) => seen.filter((s) => s.path !== "/api/agent/activity");

function meta(id: string, extra: Partial<ScenarioMeta> = {}): ScenarioMeta {
  return {
    id,
    name: id,
    file: `${id}.rl`,
    path: `scenarios/${id}.rl`,
    parentId: null,
    created: "",
    shock: { kind: "industry", source: "TWN_C26", cut: 0.4, destinations: "all", durationDays: 180 },
    assumptions: { critical: [], substitution: [], endUse: [] },
    fix: null,
    preset: false,
    sentence: "Taiwan cuts chip exports by 40% to all countries for 180 days.",
    ...extra,
  };
}

function results(scenario: ScenarioMeta): ScenarioResults {
  return {
    scenario,
    totals: {
      durationDays: 90,
      thresholdUsd: 1e6,
      untracedLowUsd: 0,
      untracedHighUsd: 0,
      directHitUsd: 5e9,
      knockOnLowUsd: 2e9,
      knockOnHighUsd: 4e9,
      worldOutputUsd: 1e14,
      worldPctLow: 0.0001,
      worldPctHigh: 0.0002,
      orderSplit: [1e9, 5e8, 3e8, 2e8],
      hitIndustries: 10,
      hitCountries: 3,
      industriesHitAny: 40,
    },
    hits: [],
    countries: [],
    ring: { nodes: [], edges: [], paths: [], shownShare: 0 },
    summary: "Summary.",
    caption: "",
    notes: [],
    engine: { kind: "cypher", ms: 1, roundsLow: 1, roundsHigh: 1, rounds: [] },
    firstHop: [],
  };
}

const META = {
  baseFile: "stores/base.rl",
  countries: [
    { iso3: "DEU", name: "Germany", outputUsd: 9e12, isEconomy: true },
    { iso3: "TWN", name: "Taiwan", outputUsd: 1e12, isEconomy: true },
  ],
  sectors: [
    { code: "C29", name: "Manufacture of motor vehicles, trailers and semi-trailers", shortName: "motor vehicles", exportNoun: "vehicles" },
    { code: "G", name: "Wholesale and retail trade; repair of motor vehicles", shortName: "trade", exportNoun: "trade services" },
    { code: "C21", name: "Manufacture of pharmaceuticals", shortName: "pharmaceuticals", exportNoun: "medicines" },
    { code: "C26", name: "Manufacture of computer, electronic and optical products", shortName: "electronics", exportNoun: "chips" },
  ],
} as unknown as Meta;

describe("tool list", () => {
  it("offers every tool with its description and an input schema", () => {
    const tools = toolList();
    expect(tools.map((t) => t.name)).toEqual([...AGENT_TOOL_NAMES]);
    for (const tool of tools) {
      expect(tool.description.length).toBeGreaterThan(40);
      expect(tool.inputSchema).toMatchObject({ type: "object", additionalProperties: false });
    }
    expect(tools.find((t) => t.name === "explain_industry")?.description).toContain("Call find_industry first");
  });
});

describe("tool input checks", () => {
  const cases: [string, Record<string, unknown>, RegExp][] = [
    ["get_summary", {}, /scenarioId is required/],
    ["get_summary", { scenarioId: "a", extra: 1 }, /Unknown input: extra/],
    ["get_results", { scenarioId: "a", limit: 51 }, /limit must be a whole number from 1 to 50/],
    ["get_results", { scenarioId: "a", limit: 2.5 }, /limit must be a whole number/],
    ["get_results", { scenarioId: "a", sort: "loss" }, /sort must be one of "usd", "share"/],
    ["explain_industry", { scenarioId: "a" }, /industryId is required/],
    ["preview_settings", { scenarioId: "a", patch: [] }, /patch is required and must be an object/],
    ["create_scenario", { baseScenarioId: "a", patch: {} }, /The patch is empty/],
    ["test_fix", { scenarioId: "a", fix: { kind: "magic" } }, /fix.kind must be/],
    ["test_fix", { scenarioId: "a", fix: { kind: "stock", days: 400 } }, /days from 0 to 365/],
    ["test_fix", { scenarioId: "a", fix: { kind: "substitution", share: 25 } }, /share from 0 to 1/],
    ["test_fix", { scenarioId: "a", fix: { kind: "move", from: "A_X" } }, /A move fix needs/],
    ["run_cypher", { scenarioId: "a", query: "MATCH (n) RETURN n", params: "x" }, /params must be an object/],
    ["find_industry", { query: 3 }, /query is required/],
    ["list_scenarios", { x: 1 }, /takes no inputs/],
  ];
  it.each(cases)("%s %j is refused before any request", async (tool, args, message) => {
    const app = fakeApp({});
    const result = await app.tool(tool, args);
    expect(result.isError).toBe(true);
    expect(text(result)).toMatch(message);
    expect(toolCalls(app.seen)).toEqual([]);
  });

  it("refuses an unknown tool", async () => {
    const result = await fakeApp({}).tool("delete_everything", {});
    expect(result.isError).toBe(true);
    expect(text(result)).toBe("Unknown tool: delete_everything.");
  });

  it("normalizes a move fix's ids", () => {
    expect(checkFixInput({ kind: "move", from: "sgp_c26", to: "usa_c29", amountUsd: 1e8 })).toEqual({ kind: "move", from: "SGP_C26", to: "USA_C29", amountUsd: 1e8 });
  });
});

describe("read-only Cypher", () => {
  it.each([
    "CREATE (n:X)",
    "MATCH (n) SET n.x = 1",
    "MATCH (n) DETACH DELETE n",
    "MATCH (n) REMOVE n.x",
    "MERGE (n:X {id: 1})",
    "DROP INDEX x",
    "LOAD CSV FROM 'file:///x' AS row RETURN row",
    "CALL db.createLabel('X')",
    "match (n) foreach (x in [1] | set n.y = x)",
  ])("refuses %s with the agreed message", async (query) => {
    expect(isWriteQuery(query)).toBe(true);
    const app = fakeApp({});
    const result = await app.tool("run_cypher", { scenarioId: "taiwan-chips-40", query });
    expect(result.isError).toBe(true);
    expect(text(result)).toBe(AGENT_TEXT.cypherReadOnly);
    expect(toolCalls(app.seen)).toEqual([]);
  });

  it("lets reads through, property names that contain a keyword included", () => {
    expect(isWriteQuery("MATCH (s:Scenario) RETURN s.created, s.threshold_usd // no SET here")).toBe(false);
    expect(isWriteQuery("MATCH (i:Industry {id: $target}) RETURN i.loss_low_usd")).toBe(false);
  });

  it("maps the server's own refusal to the agreed message and keeps at most 100 rows", async () => {
    const rows = Array.from({ length: 140 }, (_, k) => ({ k }));
    const app = fakeApp({
      "GET /api/scenarios": () => ({ body: [meta("taiwan-chips-40", { preset: true, path: "stores/presets/taiwan-chips-40.rl" })] }),
      "POST /api/scenarios/taiwan-chips-40/cypher": (body) =>
        (body as { query: string }).query.includes("tricky")
          ? { body: { columns: [], rows: [], ms: 0, file: "taiwan-chips-40.rl", error: "Only read queries are allowed." } }
          : { body: { columns: ["k"], rows, ms: 12.3, file: "taiwan-chips-40.rl" } },
    });
    const refused = await app.tool("run_cypher", { scenarioId: "taiwan-chips-40", query: "MATCH (n) RETURN 'tricky'" });
    expect(text(refused)).toBe(AGENT_TEXT.cypherReadOnly);
    const ok = await app.tool("run_cypher", { scenarioId: "taiwan-chips-40", query: "UNWIND range(1, 140) AS k RETURN k" });
    expect(ok.isError).toBeUndefined();
    expect(text(ok)).toBe("100 of 140 rows in 12 ms (the first 100 are returned).");
    expect(data(ok)).toMatchObject({ file: "stores/presets/taiwan-chips-40.rl", rowCount: 140, truncated: true });
    expect((data(ok).rows as unknown[]).length).toBe(100);
  });
});

describe("runs, busy and the 3-fix limit", () => {
  it("passes the busy message on with the time left", async () => {
    const busy = agentBusyText(42);
    const app = fakeApp({ "POST /api/scenarios/taiwan-chips-40/settings/run": () => ({ status: 409, body: { error: busy } }) });
    const result = await app.tool("create_scenario", { baseScenarioId: "taiwan-chips-40", patch: { "shock.cut": 1 } });
    expect(result.isError).toBe(true);
    expect(text(result)).toBe(`${AGENT_TEXT.busy} About 42 s left.`);
  });

  it("refuses a fourth fix with the app's message, before any run", async () => {
    const base = meta("pharma");
    const fixes = [1, 2, 3].map((n) => meta(`pharma-fix-${n}`, { parentId: "pharma", fix: { kind: "stock", days: 10 * n } }));
    const app = fakeApp({ "GET /api/scenarios": () => ({ body: [base, ...fixes] }) });
    const result = await app.tool("test_fix", { scenarioId: "pharma", fix: { kind: "stock", days: 60 } });
    expect(text(result)).toBe(FIX_TEXT.max);
    expect(app.seen.some((s) => s.path.endsWith("/fix"))).toBe(false);
  });

  it("refuses a fix on a fix", async () => {
    const app = fakeApp({ "GET /api/scenarios": () => ({ body: [meta("pharma"), meta("pharma-fix-1", { parentId: "pharma", fix: { kind: "stock", days: 30 } })] }) });
    const result = await app.tool("test_fix", { scenarioId: "pharma-fix-1", fix: { kind: "stock", days: 60 } });
    expect(text(result)).toBe("pharma-fix-1 is a fix. Run fixes on its baseline, pharma.");
  });

  it("names the fix after its baseline, hands back a runId when the run is slow, and get_run finishes it", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const base = meta("pharma");
    const app = fakeApp({
      "GET /api/scenarios": () => ({ body: [base, meta("pharma-fix-1", { parentId: "pharma", fix: { kind: "stock", days: 30 } })] }),
      "POST /api/scenarios/pharma/fix": async (body) => {
        await gate;
        const b = body as { name: string; fix: ScenarioMeta["fix"] };
        return { status: 201, body: results(meta(b.name, { parentId: "pharma", fix: b.fix })) };
      },
    });
    app.seen.length = 0;
    const started = await app.tool("test_fix", { scenarioId: "pharma", fix: { kind: "stock", days: 60 } });
    expect(started.isError).toBeUndefined();
    const running = data(started);
    expect(running).toMatchObject({ status: "running" });
    expect(typeof running.runId).toBe("string");
    expect(typeof running.expectedSeconds).toBe("number");
    expect(app.seen.find((s) => s.path === "/api/scenarios/pharma/fix")?.body).toMatchObject({ name: "pharma-fix-2", fix: { kind: "stock", days: 60 } });
    release();
    const done = await app.tool("get_run", { runId: running.runId });
    expect(data(done)).toMatchObject({ status: "done", scenarioId: "pharma-fix-2", parentId: "pharma" });
    expect(text(done)).toMatch(/^Created pharma-fix-2 \(scenarios\/pharma-fix-2\.rl\) in \d+ s\. pharma-fix-2: direct hit USD 5B/);
    // The activity names the created fix, so the app can offer "Open".
    const reports = app.seen.filter((s) => s.path === "/api/agent/activity").map((s) => s.body as { tool: string; scenarioId: string | null });
    expect(reports.map((r) => [r.tool, r.scenarioId])).toEqual([
      ["test_fix", null],
      ["get_run", "pharma-fix-2"],
    ]);
  });

  it("picks up a run it did not start from the app's progress", async () => {
    const app = fakeApp({
      "GET /api/runs/run-x/progress": () => ({ body: { runId: "run-x", stage: "done", round: 9, industriesHit: 5, lowSoFarUsd: 0, untracedLowUsd: 0, frontier: 0, rounds: [], elapsedMs: 12000, scenarioId: "s-1", scenarioName: "S one" } }),
      "GET /api/scenarios/s-1/results": () => ({ body: results(meta("s-1")) }),
      "GET /api/runs/nope/progress": () => ({ status: 404, body: { error: "No run with this id." } }),
    });
    expect(data(await app.tool("get_run", { runId: "run-x" }))).toMatchObject({ status: "done", scenarioId: "s-1", seconds: 12 });
    expect(text(await app.tool("get_run", { runId: "nope" }))).toBe(AGENT_TEXT.unknownRun);
  });
});

describe("requests and activity", () => {
  it("says the app is not running when nothing answers, and reports nothing then", async () => {
    const seen: string[] = [];
    const ctx: ToolContext = {
      http: new RippleHttp("http://ripple.test", async (url) => {
        seen.push(url);
        throw new TypeError("fetch failed");
      }),
      runs: new RunTracker(),
      waitMs: 10,
      pollMs: 10,
      cache: {},
    };
    for (const name of ["list_scenarios", "get_summary"]) {
      const result = await callTool(ctx, name, name === "list_scenarios" ? {} : { scenarioId: "a" });
      expect(text(result)).toBe(AGENT_TEXT.notRunning);
    }
    expect(seen.every((url) => !url.endsWith("/api/agent/activity"))).toBe(true);
  });

  it("marks every request as from the MCP server and reports each call once", async () => {
    const app = fakeApp({ "GET /api/scenarios/taiwan-chips-40/results": () => ({ body: results(meta("taiwan-chips-40", { name: "Taiwan chips" })) }) });
    const result = await app.tool("get_summary", { scenarioId: "taiwan-chips-40" });
    expect(text(result)).toBe("Taiwan chips: direct hit USD 5B, knock-on loss USD 2B to 4B, world output \u22120.01% to \u22120.02% during the shock.");
    expect(data(result)).toMatchObject({ file: "scenarios/taiwan-chips-40.rl", knockOnLossUsd: { low: 2e9, high: 4e9, text: "USD 2B to 4B" }, industriesHit: 40 });
    expect(app.seen.every((s) => s.headers[AGENT_CLIENT_HEADER] === "mcp")).toBe(true);
    const reports = app.seen.filter((s) => s.path === "/api/agent/activity");
    expect(reports).toHaveLength(1);
    expect(reports[0]?.body).toEqual({ tool: "get_summary", input: '{"scenarioId":"taiwan-chips-40"}', result: text(result), ok: true, scenarioId: null });
  });

  it("reports a failed call as not ok", async () => {
    const app = fakeApp({ "GET /api/scenarios/nope/results": () => ({ status: 404, body: { error: "Unknown scenario nope" } }) });
    const result = await app.tool("get_summary", { scenarioId: "nope" });
    expect(text(result)).toBe("Unknown scenario nope");
    expect(app.seen.find((s) => s.path === "/api/agent/activity")?.body).toMatchObject({ ok: false, result: "Unknown scenario nope" });
  });
});

describe("finding industries and kinds of scenario", () => {
  it("finds German motor vehicles first, not motor vehicle trade", () => {
    const germany = resolveCountry(META.countries, "germany");
    expect(germany?.iso3).toBe("DEU");
    expect(resolveCountry(META.countries, "TWN")?.name).toBe("Taiwan");
    expect(resolveCountry(META.countries, "Atlantis")).toBeNull();
    expect(findIndustries(META, "motor vehicles", germany).map((m) => m.id)).toEqual(["DEU_C29", "DEU_G"]);
    expect(findIndustries(META, "germany pharmaceutical")[0]).toMatchObject({ id: "DEU_C21", name: "Germany pharmaceuticals" });
    expect(findIndustries(META, "chips taiwan")[0]?.id).toBe("TWN_C26");
    expect(findIndustries(META, "the of")).toEqual([]);
  });

  it("returns ids with names through the tool, and refuses an unknown country", async () => {
    const app = fakeApp({ "GET /api/meta": () => ({ body: META }) });
    const found = await app.tool("find_industry", { query: "motor vehicles", country: "Germany" });
    expect(text(found)).toBe("Found 2 industries. Best match: Germany motor vehicles (DEU_C29).");
    const unknown = await app.tool("find_industry", { query: "cars", country: "Atlantis" });
    expect(text(unknown)).toMatch(/^Unknown country: Atlantis\./);
  });

  it("calls a preset with the same shock as an earlier one a comparison preset", () => {
    const normal = meta("taiwan-chips-40", { preset: true });
    const thin = meta("taiwan-chips-40-thin", { preset: true });
    const user = meta("mine");
    const fix = meta("mine-fix-1", { parentId: "mine", fix: { kind: "stock", days: 60 } });
    const all = [normal, thin, user, fix];
    expect(all.map((s) => kindOf(s, all))).toEqual(["preset", "comparison preset", "user", "fix"]);
  });
});
