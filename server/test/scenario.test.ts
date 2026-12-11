import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FIXTURE_ASSUMPTIONS, REPO_ROOT, fixtureShock, makeService, scenarioFile } from "./helpers.js";

describe("scenario creation", () => {
  it("writes a store file a fresh Relate process can open read-only", async () => {
    const ctx = makeService();
    try {
      const results = await ctx.service.create({
        name: "Aland parts shock",
        shock: fixtureShock(),
        assumptions: FIXTURE_ASSUMPTIONS,
      });

      expect(results.scenario.file).toMatch(/\.rl$/);
      expect(existsSync(scenarioFile(ctx, results.scenario.file))).toBe(true);
      expect(results.hits.length).toBeGreaterThan(0);
      expect(results.totals.directHitUsd).toBeCloseTo(0.4 * 6e9, 0);

      await ctx.service.closeAll();

      const file = scenarioFile(ctx, results.scenario.file);
      const script =
        "import { Database } from '@relate/relate';" +
        `const db = Database.open(${JSON.stringify(file)}, { readOnly: true });` +
        "const row = db.connect().query('MATCH (n:Industry) RETURN count(n) AS n').rows[0];" +
        "console.log(JSON.stringify({ count: Number(row.n) }));";
      const output = execFileSync(process.execPath, ["--input-type=module", "-e", script], {
        cwd: REPO_ROOT,
        encoding: "utf8",
      });
      const parsed = JSON.parse(output) as { count: number };
      expect(parsed.count).toBe(6);
    } finally {
      await ctx.cleanup();
    }
  }, 60_000);

  it("returns shared hits, totals, countries and first hops", async () => {
    const ctx = makeService();
    try {
      const results = await ctx.service.create({
        name: "Aland parts totals",
        shock: fixtureShock(),
        assumptions: FIXTURE_ASSUMPTIONS,
      });
      expect(results.scenario.sentence).toContain("Aland cuts parts exports by 40%");
      expect(results.hits[0]?.industryId).toBe("BBB_Y");
      expect(results.hits[0]?.lossLowUsd).toBeGreaterThan(0);
      expect(results.hits[0]?.highReason).toContain("critical input");
      expect(results.countries.some((row) => row.iso3 === "BBB" && row.lossLowUsd > 0)).toBe(true);
      expect(results.firstHop.map((row) => row.industryId).sort()).toEqual(["BBB_X", "BBB_Y"]);
      expect(results.ring.nodes.some((node) => node.ring === 0 && node.id === "AAA_X")).toBe(true);
      expect(results.ring.shownShare).toBeGreaterThan(0);
      expect(results.caption).toContain("supply path");
    } finally {
      await ctx.cleanup();
    }
  }, 60_000);
});