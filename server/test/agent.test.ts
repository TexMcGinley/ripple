// Agent layer on the server (run B3): the activity log, its routes, scenarios
// made by agents, and one run at a time.
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AGENT_CLIENT_HEADER, AGENT_TEXT, API } from "@ripple/shared";
import type { AgentActivity, AgentConnect, ScenarioMeta } from "@ripple/shared";
import { createApp, type ServiceHolder } from "../src/app.js";
import { AgentLog, shorten } from "../src/agent/activity.js";
import { BusyError, type ScenarioService } from "../src/scenario/service.js";
import { FIXTURE_ASSUMPTIONS, fixtureShock, makeService } from "./helpers.js";

const MCP = { [AGENT_CLIENT_HEADER]: "mcp", "content-type": "application/json" };

async function withApp<T>(holder: ServiceHolder, work: (base: string) => Promise<T>, log = new AgentLog()): Promise<T> {
  const server = createApp({ holder, appDist: "missing-dist", agentLog: log, repoPath: "C:/repo with space", url: "http://localhost:4420" }).listen(0);
  try {
    return await work(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    server.close();
  }
}

describe("agent activity log", () => {
  it("keeps the newest entries first and at most the limit", () => {
    let t = 0;
    const log = new AgentLog(3, () => new Date(Date.UTC(2026, 11, 10, 12, 0, t++)));
    for (const tool of ["a", "b", "c", "d"]) log.record({ tool, input: `{"q":"${tool}"}`, result: `${tool} done` });
    const { entries } = log.snapshot();
    expect(entries.map((e) => e.tool)).toEqual(["d", "c", "b"]);
    expect(entries[0]).toMatchObject({ id: 4, input: '{"q":"d"}', result: "d done", ok: true, scenarioId: null, at: "2026-12-10T12:00:03.000Z" });
  });

  it("refuses an entry with no tool and shortens long text", () => {
    const log = new AgentLog();
    expect(log.record({ input: "x" })).toBeNull();
    const entry = log.record({ tool: "run_cypher", input: "x".repeat(500), result: "y".repeat(500), ok: false, scenarioId: "s-1" });
    expect(entry?.input.length).toBe(160);
    expect(entry?.input.endsWith("...")).toBe(true);
    expect(entry?.result.length).toBe(240);
    expect(entry).toMatchObject({ ok: false, scenarioId: "s-1" });
    expect(shorten("  a\n  b  ", 10)).toBe("a b");
  });

  it("records scenarios agents made", () => {
    const log = new AgentLog();
    log.createdScenario({ id: "s-1", name: "Germany pharmaceuticals, 90 days", file: "s-1.rl", fix: null } as ScenarioMeta);
    log.createdScenario({ id: "s-1-fix-1", name: "s-1-fix-1", file: "s-1-fix-1.rl", fix: { kind: "stock", days: 60 } } as ScenarioMeta);
    expect(log.snapshot().created.map((c) => [c.id, c.fix])).toEqual([
      ["s-1-fix-1", true],
      ["s-1", false],
    ]);
  });
});

describe("agent routes", () => {
  const holder: ServiceHolder = { current: {} as ScenarioService, error: null };

  it("takes activity only from the MCP server and lists it", async () => {
    await withApp(holder, async (base) => {
      const plain = await fetch(base + API.agentActivity, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tool: "get_summary" }) });
      expect(plain.status).toBe(400);
      const noTool = await fetch(base + API.agentActivity, { method: "POST", headers: MCP, body: JSON.stringify({ input: "x" }) });
      expect(noTool.status).toBe(400);
      const ok = await fetch(base + API.agentActivity, { method: "POST", headers: MCP, body: JSON.stringify({ tool: "get_summary", input: '{"scenarioId":"taiwan-chips-40"}', result: "Taiwan chips: ..." }) });
      expect(ok.status).toBe(201);
      const activity = (await (await fetch(base + API.agentActivity)).json()) as AgentActivity;
      expect(activity.entries).toHaveLength(1);
      expect(activity.entries[0]).toMatchObject({ tool: "get_summary", result: "Taiwan chips: ...", ok: true });
      expect(activity.created).toEqual([]);
    });
  });

  it("gives the Agent tab the repository path and the app's address", async () => {
    await withApp(holder, async (base) => {
      const connect = (await (await fetch(base + API.agentConnect)).json()) as AgentConnect;
      expect(connect).toEqual({
        repoPath: "C:/repo with space",
        platform: process.platform,
        url: "http://localhost:4420",
        nodePath: process.execPath,
        mcpEntry: join("C:/repo with space", "mcp", "dist", "index.js"),
        mcpBuilt: false,
      });
    });
  });
});

describe("one run at a time", () => {
  it("refuses a second run with the busy message and the time left, then runs again", async () => {
    const ctx = makeService();
    try {
      const first = ctx.service.create({ name: "Aland first", shock: fixtureShock(), assumptions: FIXTURE_ASSUMPTIONS, runId: "run-first" });
      expect(ctx.service.runGoing()).toBe(true);
      const second = ctx.service.create({ name: "Aland second", shock: fixtureShock(), assumptions: FIXTURE_ASSUMPTIONS });
      await expect(second).rejects.toBeInstanceOf(BusyError);
      await expect(second).rejects.toThrow(new RegExp(`^${AGENT_TEXT.busy.replace(/\./g, "\\.")} About \\d+ s left\\.$`));
      const made = await first;
      expect(ctx.service.runGoing()).toBe(false);
      // The finished progress names the scenario, so an agent can pick it up later.
      expect(ctx.service.progress("run-first")).toMatchObject({ stage: "done", scenarioId: made.scenario.id, scenarioName: "Aland first" });
      const again = await ctx.service.create({ name: "Aland again", shock: fixtureShock(), assumptions: FIXTURE_ASSUMPTIONS });
      expect(again.scenario.id).not.toBe(made.scenario.id);
    } finally {
      await ctx.cleanup();
    }
  }, 90_000);

  it("answers 409 to a second run and records scenarios made through the MCP server", async () => {
    const ctx = makeService();
    const log = new AgentLog();
    try {
      await withApp(
        { current: ctx.service, error: null },
        async (base) => {
          const body = (name: string) => JSON.stringify({ name, shock: fixtureShock(), assumptions: FIXTURE_ASSUMPTIONS });
          const first = fetch(base + API.scenarios, { method: "POST", headers: MCP, body: body("Aland by agent") });
          // Let the first request reach the service before the second one.
          for (let k = 0; k < 50 && !ctx.service.runGoing(); k++) await new Promise((r) => setTimeout(r, 20));
          const second = await fetch(base + API.scenarios, { method: "POST", headers: MCP, body: body("Aland too soon") });
          expect(second.status).toBe(409);
          expect(((await second.json()) as { error: string }).error.startsWith(AGENT_TEXT.busy)).toBe(true);
          expect((await first).status).toBe(201);
          const byApp = await fetch(base + API.scenarios, { method: "POST", headers: { "content-type": "application/json" }, body: body("Aland by app") });
          expect(byApp.status).toBe(201);
          const activity = (await (await fetch(base + API.agentActivity)).json()) as AgentActivity;
          expect(activity.created.map((c) => c.name)).toEqual(["Aland by agent"]);
        },
        log,
      );
    } finally {
      await ctx.cleanup();
    }
  }, 90_000);
});
