// npm run agent:demo against a started server (run B3, A6). Slow: it builds
// the server and the MCP server, starts the app on a free port with the real
// base store and presets, runs the scripted demo and deletes what it made.
// Run with RIPPLE_SLOW_TESTS=1 npm test. No other server may hold this
// working copy's preset stores while it runs.
import { execSync, spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import type { AgentActivity } from "@ripple/shared";

const slow = process.env.RIPPLE_SLOW_TESTS === "1";
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      probe.close(() => (typeof address === "object" && address ? resolve(address.port) : reject(new Error("No port"))));
    });
  });
}

async function waitForApp(url: string, ms: number): Promise<void> {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    try {
      const response = await fetch(`${url}/api/meta`);
      if (response.ok) return;
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`The app did not start at ${url}`);
}

describe.skipIf(!slow)("agent demo against a started server (slow)", () => {
  let server: ChildProcess | null = null;
  let url = "";

  afterAll(async () => {
    if (url) {
      // Delete what the demo made: fixes first, then their baselines.
      try {
        const activity = (await (await fetch(`${url}/api/agent/activity`)).json()) as AgentActivity;
        for (const made of activity.created) await fetch(`${url}/api/scenarios/${encodeURIComponent(made.id)}`, { method: "DELETE" });
      } catch {
        // The server is gone; scenarios/ is gitignored.
      }
    }
    server?.kill();
  });

  it("runs every step of npm run agent:demo and every number comes back", async () => {
    execSync("npm run build -w server -w mcp", { cwd: root, stdio: "pipe" });
    const port = await freePort();
    url = `http://localhost:${port}`;
    server = spawn(process.execPath, [join("server", "dist", "src", "index.js")], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: "ignore" });
    await waitForApp(url, 180_000);

    const started = Date.now();
    const demo = spawnSync(process.execPath, [join("mcp", "dist", "demo.js")], { cwd: root, env: { ...process.env, RIPPLE_URL: url }, encoding: "utf8", timeout: 480_000 });
    const transcript = demo.stdout ?? "";
    console.log(`agent demo: ${((Date.now() - started) / 1000).toFixed(1)} s\n${transcript}`);
    expect(demo.status).toBe(0);
    for (const step of ["list_scenarios", "get_summary", "find_industry", "explain_industry", "run_cypher", "create_scenario", "test_fix", "compare"]) {
      expect(transcript).toContain(`: ${step}\n`);
    }
    expect(transcript).toContain("Best match: China construction (CHN_F).");
    expect(transcript).toMatch(/Summary: Created Germany pharmaceuticals, 90 days/);
    expect(transcript).toMatch(/Summary: The fix (lowers|raises|leaves)/);
    expect(transcript).toMatch(/Done in \d+ s\./);
    expect(transcript).not.toContain("Ripple is not running");

    const activity = (await (await fetch(`${url}/api/agent/activity`)).json()) as AgentActivity;
    expect(activity.entries.length).toBeGreaterThanOrEqual(9);
    expect(activity.entries.every((entry) => entry.ok)).toBe(true);
    expect(activity.created.map((made) => made.fix)).toEqual([true, false]);
  }, 900_000);
});
